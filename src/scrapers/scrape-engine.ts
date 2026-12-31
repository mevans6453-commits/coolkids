/**
 * Multi-Strategy Scrape Engine
 *
 * Orchestrates scraping across all venues using multiple strategies.
 * For each venue:
 * 1. Try preferred_strategy first (if set and free)
 * 2. If 0 valid events survive validation, auto-detect remaining free strategies
 * 3. First strategy that returns valid events wins
 * 4. Logs every attempt to scrape_runs table, then records events_saved after write
 * 5. Updates venue.preferred_strategy with the winner
 */

import type { ScrapedEvent, VenueConfig } from "./base-scraper";
import { ALL_STRATEGIES, getStrategy, isPaidStrategy, LAST_RESORT_STRATEGY_NAMES, STRUCTURED_STRATEGY_NAMES } from "./strategies";
import { validateScrapedEvents } from "./parse-utils";
import {
  isJunkSaveTitle,
  notForKidsReason,
  prepareEventForSave,
} from "@/lib/event-quality";
import { createReadClient, createServiceClient } from "@/lib/supabase/service";
import { createVenueFetchContext, type VenueFetchContext } from "./fetch-context";
import { mergeVenueConfigs, venueMatchesQuery, type DbVenueRow } from "./venue-configs";
import { closePlaywrightBrowser, renderVenuePageHtml } from "./strategies/playwright-strategy";
import { getLlmRunSummary, resetLlmRunBudget } from "./strategies/llm-fallback-strategy";
import { canUsePlaywright, venueTimeoutMs } from "./runtime-env";
import { EventDedupeIndex, formatSampleEvent, type DedupeEvent } from "./event-dedupe";

// High sanity cap so libraries/festivals can publish many events on one day,
// while still blocking runaway parser noise.
const MAX_EVENTS_PER_VENUE_PER_DAY = 50;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _supabase: any = null;
function getSupabase() {
  if (!_supabase) {
    // Service role is required for scraper writes after RLS is tightened.
    // Dry runs can fall back to the public read key.
    _supabase =
      process.env.COOLKIDS_SCRAPE_DRY_RUN === "1" && !process.env.SUPABASE_SERVICE_ROLE_KEY
        ? createReadClient()
        : createServiceClient();
  }
  return _supabase;
}

// -----------------------------------------------
// Types
// -----------------------------------------------

export type StrategyAttempt = {
  strategy: string;
  events_found: number;
  events_saved: number;
  duration_ms: number;
  status: "success" | "empty" | "error";
  error_message: string | null;
};

export type VenueScrapeResult = {
  venue_id: string;
  venue_name: string;
  strategy_used: string | null;
  events_found: number;
  events_saved: number;
  events_raw: number;
  dup_skipped: number;
  error: string | null;
  attempts: StrategyAttempt[];
};

export type ScrapeRunSummary = {
  started_at: string;
  finished_at: string;
  total_venues: number;
  successful: number;
  failed: number;
  events_found: number;
  events_saved: number;
  dup_skipped: number;
  results: VenueScrapeResult[];
  needs_review: { venue_id: string; venue_name: string; consecutive_empty_runs: number }[];
};

export type ScrapeAllOptions = {
  venueIds?: string[];
  forceDetect?: boolean;
  dryRun?: boolean;
  county?: string | null;
  excludeCounty?: string | null;
  venueQuery?: string | null;
};

// -----------------------------------------------
// Main entry point
// -----------------------------------------------

/**
 * Run scrapers for all configured venues (or a specific list).
 * @param venueIds Optional list of venue IDs to scrape (defaults to all)
 * @param forceDetect If true, skip preferred_strategy and try all strategies
 */
export async function runScrapeAll(
  venueIds?: string[],
  forceDetect = false,
  options: ScrapeAllOptions = {}
): Promise<ScrapeRunSummary> {
  const startedAt = new Date().toISOString();
  const dryRun = Boolean(options.dryRun);
  const detect = options.forceDetect ?? forceDetect;
  if (dryRun) process.env.COOLKIDS_SCRAPE_DRY_RUN = "1";
  const configs = await buildVenueConfigs({
    venueIds: options.venueIds ?? venueIds,
    county: options.county,
    excludeCounty: options.excludeCounty,
    venueQuery: options.venueQuery,
  });
  resetLlmRunBudget();

  console.log(`\n=== Starting multi-strategy scrape: ${configs.length} venues ===\n`);

  const results: VenueScrapeResult[] = [];
  let totalEventsFound = 0;
  let totalEventsSaved = 0;
  let totalDupSkipped = 0;
  let successful = 0;
  let failed = 0;
  const dedupeIndex = await loadExistingEventIndex();
  const concurrency = scrapeConcurrency();
  const needsReview: { venue_id: string; venue_name: string; consecutive_empty_runs: number }[] = [];

  try {
    await mapPool(configs, concurrency, async (config) => {
      const result = await scrapeVenue(config, detect, dryRun, dedupeIndex);
      results.push(result);

      if (result.events_found > 0) {
        successful++;
        totalEventsFound += result.events_found;
        totalEventsSaved += result.events_saved;
      } else {
        failed++;
      }
      totalDupSkipped += result.dup_skipped;

      if (!dryRun) {
        const health = await updateVenueScrapeHealth(result);
        if (health?.needs_review) {
          needsReview.push({
            venue_id: result.venue_id,
            venue_name: result.venue_name,
            consecutive_empty_runs: health.consecutive_empty_runs,
          });
        }
      }
    });
  } finally {
    await closePlaywrightBrowser();
    if (dryRun) delete process.env.COOLKIDS_SCRAPE_DRY_RUN;
  }

  const finishedAt = new Date().toISOString();
  const llmSummary = getLlmRunSummary();

  console.log(`\n=== Multi-strategy scrape complete ===`);
  console.log(`  Venues: ${successful} with events, ${failed} empty/failed`);
  console.log(`  Events: ${totalEventsFound} found, ${totalEventsSaved} saved, ${totalDupSkipped} dup_skipped`);
  if (needsReview.length > 0) {
    console.log(`  Needs review (${needsReview.length} venues with 3+ empty runs):`);
    for (const venue of needsReview) {
      console.log(`    - ${venue.venue_name} (${venue.consecutive_empty_runs} empty runs)`);
    }
  }
  if (llmSummary.calls > 0 || llmSummary.failures > 0 || llmSummary.skips > 0) {
    console.log(
      `  LLM fallback: backend=${llmSummary.backend || "none"} calls=${llmSummary.calls} successes=${llmSummary.successes} failures=${llmSummary.failures} skips=${llmSummary.skips} events=${llmSummary.events} estimated $${llmSummary.estimatedSpendUsd.toFixed(4)}`
    );
  }
  console.log("");

  return {
    started_at: startedAt,
    finished_at: finishedAt,
    total_venues: configs.length,
    successful,
    failed,
    events_found: totalEventsFound,
    events_saved: totalEventsSaved,
    dup_skipped: totalDupSkipped,
    results,
    needs_review: needsReview,
  };
}

// -----------------------------------------------
// Per-venue scraping with multi-strategy fallback
// -----------------------------------------------

async function scrapeVenue(
  config: VenueConfig,
  forceDetect: boolean,
  dryRun: boolean,
  dedupeIndex: EventDedupeIndex
): Promise<VenueScrapeResult> {
  const context = createVenueFetchContext(config.scrape_url);
  const timeoutMs = venueTimeoutMs();

  try {
    await ensureVenuePage(context);
    return await withTimeout(
      scrapeVenueInner(config, forceDetect, dryRun, context, dedupeIndex),
      timeoutMs,
      `${config.venue_name} venue scrape`
    );
  } catch (err) {
    context.abort();
    const message = err instanceof Error ? err.message : String(err);
    console.log(`[Engine]   ${config.venue_name} failed: ${message} — moving on`);
    return {
      venue_id: config.venue_id,
      venue_name: config.venue_name,
      strategy_used: null,
      events_found: 0,
      events_saved: 0,
      events_raw: 0,
      dup_skipped: 0,
      error: message,
      attempts: [],
    };
  }
}

async function scrapeVenueInner(
  config: VenueConfig,
  forceDetect: boolean,
  dryRun: boolean,
  context: VenueFetchContext,
  dedupeIndex: EventDedupeIndex
): Promise<VenueScrapeResult> {
  const attempts: StrategyAttempt[] = [];
  const attemptRunIds = new Map<string, string>();
  let winningStrategy: string | null = null;
  let winningEvents: ScrapedEvent[] = [];

  console.log(`[Engine] Scraping: ${config.venue_name}`);

  // If the last winner was HTML, Playwright, or the LLM fallback, still try
  // structured feeds first. Those last-resort strategies stay available later.
  const preferredIsLastResort = LAST_RESORT_STRATEGY_NAMES.includes(config.preferred_strategy || "");

  // Step 1: Try preferred strategy (unless force-detecting).
  // Paid preferred strategies are skipped so we never call Firecrawl/Apify.
  if (!forceDetect && !preferredIsLastResort && config.preferred_strategy && !isPaidStrategy(config.preferred_strategy)) {
    const preferred = getStrategy(config.preferred_strategy);
    if (preferred && preferred.canAttempt(config.scrape_url)) {
      console.log(`[Engine]   Trying preferred: ${preferred.name}`);

      const startMs = Date.now();
      try {
        const result = await withRetry(
          () => withTimeout(
            preferred.scrape(config, context),
            preferred.name === "html" || preferred.name === "playwright" ? 60000 : 30000,
            `${preferred.name} strategy`
          ),
          preferred.name
        );
        const durationMs = Date.now() - startMs;
        const eventsFound = result.events.length;
        const validCount = eventsFound > 0
          ? validateScrapedEvents(result.events, config.venue_name).valid.length
          : 0;

        const attempt: StrategyAttempt = {
          strategy: preferred.name,
          events_found: eventsFound,
          events_saved: 0,
          duration_ms: durationMs,
          status: result.error ? "error" : validCount > 0 ? "success" : "empty",
          error_message: result.error,
        };
        attempts.push(attempt);
        const runId = dryRun ? null : await logScrapeRun(config.venue_id, attempt);
        if (runId) attemptRunIds.set(preferred.name, runId);

        if (validCount > 0) {
          winningStrategy = preferred.name;
          winningEvents = result.events;
        } else if (eventsFound > 0) {
          console.log(`[Engine]   ${preferred.name} found ${eventsFound} raw but 0 survived validation — falling back...`);
        }
      } catch (err) {
        const attempt: StrategyAttempt = {
          strategy: preferred.name,
          events_found: 0,
          events_saved: 0,
          duration_ms: Date.now() - startMs,
          status: "error",
          error_message: err instanceof Error ? err.message : String(err),
        };
        attempts.push(attempt);
        const runId = dryRun ? null : await logScrapeRun(config.venue_id, attempt);
        if (runId) attemptRunIds.set(preferred.name, runId);
      }
    }
  } else if (!forceDetect && isPaidStrategy(config.preferred_strategy)) {
    console.log(`[Engine]   Skipping disabled paid preferred strategy: ${config.preferred_strategy}`);
  }

  // Step 2: Auto-detect if no winner yet
  if (winningEvents.length === 0) {
    console.log(`[Engine]   Auto-detecting best strategy...`);

    for (const strategy of ALL_STRATEGIES) {
      // Skip if we already tried this one as preferred
      if (attempts.some((a) => a.strategy === strategy.name)) continue;

      if (!strategy.canAttempt(config.scrape_url)) {
        console.log(`[Engine]   Skipping ${strategy.name} (not applicable)`);
        continue;
      }

      console.log(`[Engine]   Trying: ${strategy.name}`);
      const startMs = Date.now();
      // Chromium needs more time (JS rendering)
      const timeout =
        strategy.name === "playwright" ? 60000 :
        strategy.name === "html" ? 60000 :
        strategy.name === "llm-fallback" ? 100000 :
        strategy.name === "apify-chromium" ? 120000 :
        30000;

      try {
        const result = await withRetry(
          () => withTimeout(strategy.scrape(config, context), timeout, `${strategy.name} strategy`),
          strategy.name
        );
        const durationMs = Date.now() - startMs;
        const eventsFound = result.events.length;

        // Pre-validate: only count events that will survive validation (not past, not junk)
        let validCount = eventsFound;
        if (eventsFound > 0) {
          const preValidation = validateScrapedEvents(result.events, config.venue_name);
          validCount = preValidation.valid.length;
        }

        const attempt: StrategyAttempt = {
          strategy: strategy.name,
          events_found: eventsFound,
          events_saved: 0,
          duration_ms: durationMs,
          status: result.error ? "error" : eventsFound > 0 ? "success" : "empty",
          error_message: result.error,
        };
        attempts.push(attempt);
        const runId = dryRun ? null : await logScrapeRun(config.venue_id, attempt);
        if (runId) attemptRunIds.set(strategy.name, runId);

        if (validCount > 0) {
          const currentValid = winningEvents.length
            ? validateScrapedEvents(winningEvents, config.venue_name).valid.length
            : 0;
          if (validCount >= currentValid) {
            winningStrategy = strategy.name;
            winningEvents = result.events;
          }
          // RSS often returns a thin sitewide feed. Keep going so HTML can
          // replace it when the venue page lists more real events.
          if (strategy.name !== "rss") break;
          console.log(`[Engine]   RSS found ${validCount} valid events — still checking later strategies for a fuller list`);
        } else if (eventsFound > 0) {
          console.log(`[Engine]   ${strategy.name} found ${eventsFound} raw but 0 survived validation — continuing...`);
        }
      } catch (err) {
        const attempt: StrategyAttempt = {
          strategy: strategy.name,
          events_found: 0,
          events_saved: 0,
          duration_ms: Date.now() - startMs,
          status: "error",
          error_message: err instanceof Error ? err.message : String(err),
        };
        attempts.push(attempt);
        const runId = dryRun ? null : await logScrapeRun(config.venue_id, attempt);
        if (runId) attemptRunIds.set(strategy.name, runId);
      }
    }
  }

  // Step 3: Validate, filter, then save
  let eventsSaved = 0;
  let eventsFound = winningEvents.length;
  let dupSkipped = 0;
  if (winningEvents.length > 0) {
    // Smart validation: reject junk, past, closures; consolidate daily attractions
    const validation = validateScrapedEvents(winningEvents, config.venue_name);

    console.log(`[Engine]   Validation: ${winningEvents.length} raw → ${validation.valid.length} valid, ${validation.rejected.length} rejected`);
    if (validation.consolidated.length > 0) {
      console.log(`[Engine]   Consolidated ${validation.consolidated.length} daily attractions into hours entries`);
    }
    for (const r of validation.rejected.slice(0, 5)) {
      console.log(`[Engine]     Rejected: ${r.reason}`);
    }
    if (validation.rejected.length > 5) {
      console.log(`[Engine]     ... and ${validation.rejected.length - 5} more`);
    }

    // Past events are kept. Do not delete individual-day rows when a daily
    // attraction is consolidated into an hours entry.
    if (!dryRun && validation.consolidated.length > 0) {
      console.log("[Engine]   Skipping deletion of individual entries for consolidated attractions");
    }

    eventsFound = validation.valid.length;
    if (validation.valid.length > 0) {
      const prepared = prepareEventsForSave(config.venue_id, validation.valid, dedupeIndex);
      dupSkipped = prepared.dupSkipped;
      if (dupSkipped > 0) {
        console.log(`[Engine]   Cross-venue dedupe: skipped ${dupSkipped} duplicate event(s)`);
      }
      if (dryRun) {
        eventsSaved = 0;
        console.log(`[Engine]   Dry run: ${prepared.toSave.length} valid events would be saved, ${dupSkipped} dup_skipped`);
        for (const sample of prepared.toSave.slice(0, 5)) {
          console.log(`[Engine]     would save: ${formatSampleEvent(sample)}`);
        }
      } else {
        eventsSaved = await saveEvents(config.venue_id, prepared.toSave, dedupeIndex);
      }
      for (const event of prepared.toSave) {
        dedupeIndex.add({
          name: event.name,
          start_date: event.start_date,
          end_date: event.end_date,
          start_time: event.start_time,
          source_url: event.source_url,
          venue_id: config.venue_id,
        });
      }
    }

    // Record the real saved count after the write, not before.
    if (winningStrategy) {
      const winningAttempt = attempts.find((a) => a.strategy === winningStrategy);
      if (winningAttempt) winningAttempt.events_saved = eventsSaved;
      const runId = attemptRunIds.get(winningStrategy);
      if (runId) await updateScrapeRunSaved(runId, eventsSaved);
    }

    // Update preferred_strategy if it changed (never persist a paid strategy)
    if (!dryRun && winningStrategy && winningStrategy !== config.preferred_strategy && !isPaidStrategy(winningStrategy)) {
      await updatePreferredStrategy(config.venue_id, winningStrategy);
      console.log(`[Engine]   Updated preferred_strategy to: ${winningStrategy}`);
    }
  }

  console.log(`[Engine]   Result: ${winningEvents.length} raw → ${eventsFound} valid → ${eventsSaved} saved, ${dupSkipped} dup_skipped (strategy: ${winningStrategy || "none"})`);

  return {
    venue_id: config.venue_id,
    venue_name: config.venue_name,
    strategy_used: winningStrategy,
    events_found: eventsFound,
    events_saved: eventsSaved,
    events_raw: winningEvents.length,
    dup_skipped: dupSkipped,
    error: eventsFound === 0
      ? (attempts.find((a) => a.error_message)?.error_message || "No events found with any strategy")
      : null,
    attempts,
  };
}

// -----------------------------------------------
// Timeout utility
// -----------------------------------------------

async function ensureVenuePage(context: VenueFetchContext): Promise<void> {
  const page = await context.getPage();
  if (page.ok && page.text && !looksBlocked(page.text, page.status)) return;

  const fallbackUrl = blockedVenueFallbackUrl(context.scrapeUrl);
  if (fallbackUrl) {
    const fallback = await context.fetchUrl(fallbackUrl);
    if (fallback.ok && fallback.text && !looksBlocked(fallback.text, fallback.status)) {
      console.log(`[Engine]   Using alternate events page ${fallbackUrl}`);
      context.setRenderedPage(fallback.text, fallback.url || fallbackUrl);
      return;
    }
  }

  if (!canUsePlaywright()) return;

  try {
    const renderUrl = fallbackUrl || context.scrapeUrl;
    console.log(`[Engine]   Fetch blocked or failed (${page.error || page.status}); rendering ${renderUrl} with Playwright`);
    const rendered = await renderVenuePageHtml(renderUrl);
    if (rendered.html && !looksBlocked(rendered.html, 200)) {
      context.setRenderedPage(rendered.html, rendered.url);
    }
  } catch (err) {
    console.log(`[Engine]   Playwright fallback failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function blockedVenueFallbackUrl(scrapeUrl: string): string | null {
  try {
    const host = new URL(scrapeUrl).hostname.replace(/^www\./, "");
    const fallbacks: Record<string, string> = {
      "amerisbankampatl.com": "https://www.livenation.com/venue/KovZpZAFFdlA/ameris-bank-amphitheatre-events",
    };
    return fallbacks[host] || null;
  } catch {
    return null;
  }
}

function looksBlocked(html: string, status: number): boolean {
  if (status === 403 || status === 429) return true;
  return /just a moment|security checkpoint|access denied|cf-browser-verification/i.test(html);
}

function scrapeConcurrency(): number {
  const parsed = Number(process.env.SCRAPE_CONCURRENCY || "3");
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(4, Math.floor(parsed)) : 3;
}

async function mapPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      await worker(items[index]);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  });
  await Promise.all(runners);
}

async function updateVenueScrapeHealth(
  result: VenueScrapeResult
): Promise<{ consecutive_empty_runs: number; needs_review: boolean } | null> {
  try {
    const { data } = await getSupabase()
      .from("venue_scrape_health")
      .select("consecutive_empty_runs")
      .eq("venue_id", result.venue_id)
      .maybeSingle();

    const previous = Number(data?.consecutive_empty_runs || 0);
    const consecutive = result.events_found > 0 ? 0 : previous + 1;
    const needsReview = consecutive >= 3;
    const { error } = await getSupabase().from("venue_scrape_health").upsert({
      venue_id: result.venue_id,
      consecutive_empty_runs: consecutive,
      needs_review: needsReview,
      last_events_found: result.events_found,
      last_run_at: new Date().toISOString(),
      last_error: result.error,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      console.log(`[Engine] Could not update scrape health (${error.message})`);
      return null;
    }
    return { consecutive_empty_runs: consecutive, needs_review: needsReview };
  } catch (err) {
    console.log(`[Engine] Scrape health unavailable (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Retry a strategy scrape once on transient failure (network errors, timeouts).
 * Waits 3 seconds before retrying.
 */
async function withRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTransient =
      msg.includes("timed out") ||
      msg.includes("ECONNRESET") ||
      msg.includes("ENOTFOUND") ||
      msg.includes("fetch failed") ||
      msg.includes("502") ||
      msg.includes("503");

    if (isTransient) {
      console.log(`[Engine]   Retrying ${label} after transient error: ${msg}`);
      await new Promise((r) => setTimeout(r, 3000));
      return await fn();
    }
    throw err;
  }
}

// -----------------------------------------------
// Build venue configs from public.venues, with optional code hints
// -----------------------------------------------

async function buildVenueConfigs(filters: {
  venueIds?: string[];
  county?: string | null;
  excludeCounty?: string | null;
  venueQuery?: string | null;
} = {}): Promise<VenueConfig[]> {
  // public.venues is the source of truth. Hardcoded configs only overlay hints.
  const { data: dbVenues } = await getSupabase()
    .from("venues")
    .select("id, name, scrape_url, scrape_method, preferred_strategy, categories, county, website")
    .not("scrape_url", "is", null)
    .eq("is_active", true);

  let configs = mergeVenueConfigs((dbVenues || []) as DbVenueRow[]);

  if (filters.county) {
    const county = filters.county.toLowerCase();
    configs = configs.filter((c) => (c.county || "").toLowerCase() === county);
  }
  if (filters.excludeCounty) {
    const county = filters.excludeCounty.toLowerCase();
    configs = configs.filter((c) => (c.county || "").toLowerCase() !== county);
  }
  if (filters.venueIds) {
    configs = configs.filter((c) => filters.venueIds!.includes(c.venue_id));
  }
  if (filters.venueQuery) {
    configs = configs.filter((c) =>
      venueMatchesQuery({ id: c.venue_id, name: c.venue_name }, filters.venueQuery!)
    );
  }

  return configs;
}

export { mergeVenueConfigs, STRUCTURED_STRATEGY_NAMES };
export type { VenueFetchContext };

// -----------------------------------------------
// Database operations
// -----------------------------------------------

async function logScrapeRun(venueId: string, attempt: StrategyAttempt): Promise<string | null> {
  const { data, error } = await getSupabase().from("scrape_runs").insert({
    venue_id: venueId,
    strategy: attempt.strategy,
    events_found: attempt.events_found,
    events_saved: attempt.events_saved,
    status: attempt.status,
    error_message: attempt.error_message,
    duration_ms: attempt.duration_ms,
  }).select("id").single();

  if (error) {
    console.error(`[Engine] Failed to log scrape run: ${error.message}`);
    return null;
  }
  return data?.id ?? null;
}

async function updateScrapeRunSaved(runId: string, eventsSaved: number): Promise<void> {
  const { error } = await getSupabase()
    .from("scrape_runs")
    .update({ events_saved: eventsSaved })
    .eq("id", runId);

  if (error) {
    console.error(`[Engine] Failed to update scrape run saved count: ${error.message}`);
  }
}

async function updatePreferredStrategy(venueId: string, strategy: string): Promise<void> {
  const { error } = await getSupabase()
    .from("venues")
    .update({ preferred_strategy: strategy })
    .eq("id", venueId);

  if (error) {
    console.error(`[Engine] Failed to update preferred_strategy: ${error.message}`);
  }
}

async function loadExistingEventIndex(): Promise<EventDedupeIndex> {
  const index = new EventDedupeIndex();
  try {
    const pageSize = 1000;
    let from = 0;
    while (true) {
      const { data, error } = await getSupabase()
        .from("events")
        .select("venue_id, name, start_date, end_date, start_time, source_url")
        .range(from, from + pageSize - 1);
      if (error) {
        console.log(`[Engine] Could not load existing events for dedupe (${error.message})`);
        break;
      }
      const rows = (data || []) as DedupeEvent[];
      index.addAll(rows);
      if (rows.length < pageSize) break;
      from += pageSize;
    }
  } catch (err) {
    console.log(`[Engine] Dedupe index unavailable (${err instanceof Error ? err.message : String(err)})`);
  }
  return index;
}

function prepareEventsForSave(
  venueId: string,
  events: ScrapedEvent[],
  dedupeIndex: EventDedupeIndex
): { toSave: ScrapedEvent[]; dupSkipped: number } {
  const toSave: ScrapedEvent[] = [];
  let dupSkipped = 0;

  for (const event of events) {
    const decision = dedupeIndex.findDuplicate(
      {
        name: event.name,
        start_date: event.start_date,
        end_date: event.end_date,
        start_time: event.start_time,
        source_url: event.source_url,
        venue_id: venueId,
      },
      venueId
    );
    if (decision.duplicate) {
      dupSkipped += 1;
      console.log(`  [DEDUP] Skipped "${event.name}" (${event.start_date}) — ${decision.reason}`);
      continue;
    }
    toSave.push(event);
  }

  return { toSave, dupSkipped };
}

async function saveEvents(
  venueId: string,
  events: ScrapedEvent[],
  dedupeIndex: EventDedupeIndex
): Promise<number> {
  let saved = 0;

  for (const rawEvent of events) {
    const event = prepareEventForSave(rawEvent);
    if (isJunkSaveTitle(event.name)) {
      console.log(`  [JUNK] Skipped "${event.name}" (${event.start_date})`);
      continue;
    }
    const duplicate = dedupeIndex.findDuplicate(
      {
        name: event.name,
        start_date: event.start_date,
        end_date: event.end_date,
        start_time: event.start_time,
        source_url: event.source_url,
        venue_id: venueId,
      },
      venueId
    );
    if (duplicate.duplicate) {
      console.log(`  [DEDUP] Skipped "${event.name}" (${event.start_date}) — ${duplicate.reason}`);
      continue;
    }
    // Estimate attendance for new events
    const estimatedAttendance = estimateAttendance(event);

    // Check if event should be auto-flagged as not for kids
    const notForKidsReasonText = notForKidsReason(event.name, event.description, event.age_range_min);
    const notForKidsCheck = notForKidsReasonText
      ? { flagged: true as const, reason: notForKidsReasonText }
      : { flagged: false as const };

    // Default pricing fallback
    if (!event.cost && !event.is_free && event.cost_min === null && event.cost_max === null && !event.pricing_notes) {
      event.pricing_notes = "Check venue website for pricing";
    }
    // Check 1: Exact name + date match (update existing event)
    const { data: existing } = await getSupabase()
      .from("events")
      .select("id")
      .eq("venue_id", venueId)
      .eq("name", event.name)
      .eq("start_date", event.start_date)
      .limit(1);

    // Check 2: Same venue + same date but different name.
    // Allow many events per venue per day (libraries, festivals) and only
    // skip inserts that would exceed a high sanity cap.
    if (!existing || existing.length === 0) {
      const { data: dateMatch } = await getSupabase()
        .from("events")
        .select("id, name")
        .eq("venue_id", venueId)
        .eq("start_date", event.start_date)
        .eq("status", "published");

      if (dateMatch && dateMatch.length >= MAX_EVENTS_PER_VENUE_PER_DAY) {
        console.log(`  [DB] Skipped: "${event.name}" — venue already has ${dateMatch.length} events on ${event.start_date} (sanity cap ${MAX_EVENTS_PER_VENUE_PER_DAY})`);
        continue;
      }
    }

    if (existing && existing.length > 0) {
      // Check if event_type was manually set to something the scraper wouldn't produce
      const { data: current } = await getSupabase()
        .from("events")
        .select("event_type, expected_attendance")
        .eq("id", existing[0].id)
        .single();
      
      // Preserve manual edits: if admin set it to 'not_for_kids', don't overwrite
      // Also auto-flag if keyword blocklist matches
      const preservedEventType = current?.event_type === "not_for_kids" 
        ? "not_for_kids" 
        : notForKidsCheck.flagged ? "not_for_kids" : event.event_type;
      const notForKidsReason = current?.event_type === "not_for_kids"
        ? undefined // Don't overwrite existing reason
        : notForKidsCheck.flagged ? notForKidsCheck.reason : undefined;

      const { error } = await getSupabase()
        .from("events")
        .update({
          description: event.description,
          end_date: event.end_date,
          start_time: event.start_time,
          end_time: event.end_time,
          cost: event.cost,
          cost_min: event.cost_min,
          cost_max: event.cost_max,
          is_free: event.is_free,
          pricing_notes: event.pricing_notes,
          age_range_min: event.age_range_min,
          age_range_max: event.age_range_max,
          event_type: preservedEventType,
          categories: event.categories,
          source_url: event.source_url,
          image_url: event.image_url,
          // Only update attendance if admin hasn't manually set it
          ...(current?.expected_attendance ? {} : { expected_attendance: estimatedAttendance }),
          // Set reason if auto-flagged
          ...(notForKidsReason ? { not_for_kids_reason: notForKidsReason } : {}),
        })
        .eq("id", existing[0].id);

      if (!error) {
        console.log(`  [DB] Updated: "${event.name}" (${event.start_date})`);
        saved++;
      } else {
        console.error(`  [DB] Update failed for "${event.name}": ${error.message}`);
      }
    } else {
      const { error } = await getSupabase().from("events").insert({
        venue_id: venueId,
        name: event.name,
        description: event.description,
        start_date: event.start_date,
        end_date: event.end_date,
        start_time: event.start_time,
        end_time: event.end_time,
        cost: event.cost,
        cost_min: event.cost_min,
        cost_max: event.cost_max,
        is_free: event.is_free,
        pricing_notes: event.pricing_notes,
        age_range_min: event.age_range_min,
        age_range_max: event.age_range_max,
        event_type: notForKidsCheck.flagged ? "not_for_kids" : event.event_type,
        not_for_kids_reason: notForKidsCheck.flagged ? notForKidsCheck.reason : null,
        categories: event.categories,
        source_url: event.source_url,
        image_url: event.image_url,
        expected_attendance: estimatedAttendance,
        status: "published",
      });

      if (!error) {
        console.log(`  [DB] Saved: "${event.name}" (${event.start_date})`);
        saved++;
      } else {
        console.error(`  [DB] Insert failed for "${event.name}": ${error.message}`);
      }
    }
  }

  return saved;
}

// -----------------------------------------------
// Attendance Estimation
// -----------------------------------------------

/**
 * Estimate expected attendance from event properties.
 * Uses keywords, categories, duration, and cost as signals.
 */
function estimateAttendance(event: ScrapedEvent): number {
  const name = (event.name || "").toLowerCase();
  const desc = (event.description || "").toLowerCase();
  const text = `${name} ${desc}`;
  const cats = (event.categories || []).map(c => c.toLowerCase());

  // Calculate multi-day span
  let daySpan = 1;
  if (event.end_date && event.end_date !== event.start_date) {
    const start = new Date(event.start_date);
    const end = new Date(event.end_date);
    daySpan = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  }

  let score = 100; // baseline: small local event

  // Major event keywords (10,000+)
  const majorKeywords = ["air show", "airshow", "festival", "fair ", " fair", "expo", "marathon", "fireworks"];
  if (majorKeywords.some(k => text.includes(k))) score = Math.max(score, 10000);

  // Medium event keywords (5,000+)
  const mediumKeywords = ["concert", "parade", "5k", "10k", "run ", "race", "holiday lights", "light show", "tree lighting"];
  if (mediumKeywords.some(k => text.includes(k))) score = Math.max(score, 5000);

  // Moderate event keywords (1,000+)
  const moderateKeywords = ["market", "farmers market", "craft fair", "car show", "wine", "beer fest", "food truck"];
  if (moderateKeywords.some(k => text.includes(k))) score = Math.max(score, 1000);

  // Category signals
  if (cats.includes("festival")) score = Math.max(score, 5000);
  if (cats.includes("seasonal")) score = Math.max(score, 2000);

  // Multi-day events (3+ days) suggest a bigger deal
  if (daySpan >= 3) score = Math.max(score, 2000);
  if (daySpan >= 7) score = Math.max(score, 5000);

  // High-cost events suggest larger productions
  if (event.cost_max && event.cost_max >= 50) score = Math.max(score, 3000);
  if (event.cost_max && event.cost_max >= 25) score = Math.max(score, 1000);

  // Small / local keywords (stay at baseline or reduce)
  const smallKeywords = ["storytime", "story time", "craft", "class", "workshop", "playdate", "play date", "toddler"];
  if (smallKeywords.some(k => text.includes(k)) && score <= 100) score = 50;

  return score;
}

