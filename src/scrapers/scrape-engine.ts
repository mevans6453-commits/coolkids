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
import { createServiceClient } from "@/lib/supabase/service";
import { createVenueFetchContext, type VenueFetchContext } from "./fetch-context";
import { mergeVenueConfigs, venueMatchesQuery, type DbVenueRow } from "./venue-configs";
import { closePlaywrightBrowser } from "./strategies/playwright-strategy";
import { getLlmRunSummary, resetLlmRunBudget } from "./strategies/llm-fallback-strategy";
import { venueTimeoutMs } from "./runtime-env";

// High sanity cap so libraries/festivals can publish many events on one day,
// while still blocking runaway parser noise.
const MAX_EVENTS_PER_VENUE_PER_DAY = 50;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _supabase: any = null;
function getSupabase() {
  if (!_supabase) {
    // Service role is required for scraper writes after RLS is tightened.
    // Set SUPABASE_SERVICE_ROLE_KEY in Vercel (server-only).
    _supabase = createServiceClient();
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
  results: VenueScrapeResult[];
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
  const configs = await buildVenueConfigs({
    venueIds: options.venueIds ?? venueIds,
    county: options.county,
    excludeCounty: options.excludeCounty,
    venueQuery: options.venueQuery,
  });
  const dryRun = Boolean(options.dryRun);
  const detect = options.forceDetect ?? forceDetect;
  if (dryRun) process.env.COOLKIDS_SCRAPE_DRY_RUN = "1";
  resetLlmRunBudget();

  console.log(`\n=== Starting multi-strategy scrape: ${configs.length} venues ===\n`);

  const results: VenueScrapeResult[] = [];
  let totalEventsFound = 0;
  let totalEventsSaved = 0;
  let successful = 0;
  let failed = 0;

  try {
    for (const config of configs) {
      const result = await scrapeVenue(config, detect, dryRun);
      results.push(result);

      if (result.events_found > 0) {
        successful++;
        totalEventsFound += result.events_found;
        totalEventsSaved += result.events_saved;
      } else {
        failed++;
      }

      // Polite delay between venues
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  } finally {
    await closePlaywrightBrowser();
    if (dryRun) delete process.env.COOLKIDS_SCRAPE_DRY_RUN;
  }

  const finishedAt = new Date().toISOString();
  const llmSummary = getLlmRunSummary();

  console.log(`\n=== Multi-strategy scrape complete ===`);
  console.log(`  Venues: ${successful} with events, ${failed} empty/failed`);
  console.log(`  Events: ${totalEventsFound} found, ${totalEventsSaved} saved`);
  if (llmSummary.calls > 0) {
    console.log(`  LLM fallback: ${llmSummary.calls} calls, estimated $${llmSummary.estimatedSpendUsd.toFixed(4)}`);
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
    results,
  };
}

// -----------------------------------------------
// Per-venue scraping with multi-strategy fallback
// -----------------------------------------------

async function scrapeVenue(
  config: VenueConfig,
  forceDetect: boolean,
  dryRun: boolean
): Promise<VenueScrapeResult> {
  const context = createVenueFetchContext(config.scrape_url);
  const timeoutMs = venueTimeoutMs();

  try {
    return await withTimeout(
      scrapeVenueInner(config, forceDetect, dryRun, context),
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
      error: message,
      attempts: [],
    };
  }
}

async function scrapeVenueInner(
  config: VenueConfig,
  forceDetect: boolean,
  dryRun: boolean,
  context: VenueFetchContext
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
          () => withTimeout(preferred.scrape(config, context), 30000, `${preferred.name} strategy`),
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
        strategy.name === "llm-fallback" ? 45000 :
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
          winningStrategy = strategy.name;
          winningEvents = result.events;
          break; // Found a winner with events that will survive validation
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

    // Delete individual-day entries for consolidated attractions
    // (prevents both "hours" and per-day "event" entries existing for same name)
    if (!dryRun && validation.consolidated.length > 0) {
      for (const c of validation.consolidated) {
        const { error } = await getSupabase()
          .from("events")
          .delete()
          .eq("venue_id", config.venue_id)
          .eq("name", c.name)
          .neq("event_type", "hours");

        if (!error) {
          console.log(`[Engine]   Cleaned up individual entries for consolidated: "${c.name}"`);
        }
      }
    }

    eventsFound = validation.valid.length;
    if (validation.valid.length > 0) {
      eventsSaved = dryRun ? 0 : await saveEvents(config.venue_id, validation.valid);
      if (dryRun) {
        console.log(`[Engine]   Dry run: ${validation.valid.length} valid events would be saved`);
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

  console.log(`[Engine]   Result: ${winningEvents.length} raw → ${eventsFound} valid → ${eventsSaved} saved (strategy: ${winningStrategy || "none"})`);

  return {
    venue_id: config.venue_id,
    venue_name: config.venue_name,
    strategy_used: winningStrategy,
    events_found: eventsFound,
    events_saved: eventsSaved,
    events_raw: winningEvents.length,
    error: eventsFound === 0
      ? (attempts.find((a) => a.error_message)?.error_message || "No events found with any strategy")
      : null,
    attempts,
  };
}

// -----------------------------------------------
// Timeout utility
// -----------------------------------------------

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
  );
  return Promise.race([promise, timeout]);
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

async function saveEvents(venueId: string, events: ScrapedEvent[]): Promise<number> {
  let saved = 0;

  for (const event of events) {
    // Estimate attendance for new events
    const estimatedAttendance = estimateAttendance(event);

    // Check if event should be auto-flagged as not for kids
    const notForKidsCheck = isNotForKids(event);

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
      let preservedEventType = current?.event_type === "not_for_kids" 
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

// -----------------------------------------------
// Not-For-Kids Keyword Blocklist
// -----------------------------------------------

const ADULT_KEYWORDS: [string, string][] = [
  // Alcohol
  ["bar crawl", "bar crawl"], ["pub crawl", "pub crawl"],
  ["brewery tour", "brewery"], ["beer tasting", "beer tasting"],
  ["wine tasting", "wine tasting"], ["wine dinner", "wine dinner"],
  ["cocktail", "cocktail event"], ["bourbon", "bourbon/whiskey event"],
  ["whiskey", "bourbon/whiskey event"], ["happy hour", "happy hour"],
  // 21+
  ["21+", "21+ event"], ["21 and over", "21+ event"],
  ["adults only", "adults only"], ["adult night", "adult night"],
  ["adult league", "adult league"],
  // Adult programs
  ["garden club", "garden club (adult)"], ["book club", "book club (adult)"],
  ["quilting", "quilting group"], ["knitting group", "knitting group"],
  ["aarp", "AARP/senior program"], ["for adults/seniors", "adult/senior program"],
  ["for seniors", "senior program"], ["retirement", "retirement event"],
  ["medicare", "medicare event"], ["estate planning", "estate planning"],
  ["ask the social worker", "adult social services"],
  // Entertainment
  ["comedy night", "adult comedy"], ["stand-up comedy", "adult comedy"],
  ["trivia night", "trivia night"], ["karaoke night", "karaoke"],
  ["drag show", "drag show"], ["open mic night", "open mic"],
  // Business
  ["networking event", "networking"], ["business mixer", "business event"],
  ["chamber of commerce", "chamber of commerce"],
  ["career fair", "career fair"], ["job fair", "job fair"],
  // Dining
  ["brunch", "adult dining"], ["dinner series", "adult dining"],
  // Fitness (adult)
  ["run club", "adult run club"], ["boot camp", "boot camp"],
  // Blood/medical
  ["blood drive", "blood drive"],
  // Financial
  ["tax prep", "tax preparation"], ["financial planning", "financial event"],
];

const KID_OVERRIDES = [
  "family", "kids", "children", "toddler", "youth",
  "all ages", "baby", "infant", "kid-friendly",
  "storytime", "story time", "puppet",
];

/**
 * Check if an event should be auto-flagged as not for kids.
 * Returns { flagged: true, reason } or { flagged: false }.
 */
function isNotForKids(event: ScrapedEvent): { flagged: boolean; reason?: string } {
  const text = `${event.name} ${event.description || ""}`.toLowerCase();

  // Check kid-friendly overrides first
  if (KID_OVERRIDES.some(k => text.includes(k))) {
    return { flagged: false };
  }

  for (const [keyword, reason] of ADULT_KEYWORDS) {
    if (text.includes(keyword)) {
      console.log(`  [FILTER] Auto-flagged "${event.name}" as not for kids (${reason})`);
      return { flagged: true, reason };
    }
  }

  return { flagged: false };
}
