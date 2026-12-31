/**
 * Optional Claude Haiku fallback.
 *
 * Runs only after Tribe, JSON-LD, RSS/iCal, HTML, and Playwright all return
 * 0 valid events. Prefers the Claude Code CLI when CLAUDE_CODE_OAUTH_TOKEN
 * is set, otherwise the Anthropic API. Skips silently when neither is set.
 */

import type { VenueConfig } from "../base-scraper";
import { createServiceClient } from "@/lib/supabase/service";
import { contentHashUnchanged, hashVenueContent, normalizeVenueText } from "../content-hash";
import { createVenueFetchContext } from "../fetch-context";
import { callClaudeCli, selectLlmBackend, type LlmBackend } from "../llm-backend";
import { LlmRunBudget, defaultLlmBudgetLimits, estimateLlmCostUsd } from "../llm-budget";
import { extractJsonPayload, parseLlmEvents } from "../llm-parse";
import { canUseLlmFallback } from "../runtime-env";
import type { ScrapeStrategy, StrategyResult } from "./types";

const DEFAULT_MODEL = "claude-haiku-5-5";
const MAX_OUTPUT_TOKENS = 1200;

let runBudget: LlmRunBudget | null = null;
let monthlyLoaded = false;
let runStats = emptyRunStats();
let llmQueue: Promise<void> = Promise.resolve();

export const llmFallbackStrategy: ScrapeStrategy = {
  name: "llm-fallback",

  canAttempt: () => canUseLlmFallback(),

  async scrape(config, context): Promise<StrategyResult> {
    const run = llmQueue.then(() => scrapeWithLlm(config, context));
    llmQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  },
};

async function scrapeWithLlm(
  config: VenueConfig,
  context?: Parameters<ScrapeStrategy["scrape"]>[1]
): Promise<StrategyResult> {
    const backend = selectLlmBackend();
    if (!backend || !canUseLlmFallback()) {
      return { events: [], error: null };
    }
    runStats.backend = backend;

    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      const page = await ctx.getPage();
      if (!page.ok || !page.text) {
        return skip(config.venue_name, backend, page.error || "no content");
      }

      const normalized = normalizeVenueText(page.text);
      if (normalized.length < 40) {
        return skip(config.venue_name, backend, "no content");
      }

      const contentHash = hashVenueContent(page.text);
      const previousHash = await readPreviousHash(config.venue_id);
      if (contentHashUnchanged(contentHash, previousHash)) {
        return skip(config.venue_name, backend, "content hash unchanged");
      }

      const budget = await getRunBudget();
      const decision = budget.check();
      if (!decision.allowed) {
        return skip(config.venue_name, backend, decision.reason);
      }

      const model = backend === "cli" ? "haiku" : process.env.LLM_MODEL?.trim() || DEFAULT_MODEL;
      const prompt = buildPrompt(config.venue_name, page.url || config.scrape_url, normalized);
      let completion;
      try {
        completion =
          backend === "cli"
            ? await callClaudeCli({ prompt })
            : await callAnthropic({
                model,
                venueName: config.venue_name,
                pageUrl: page.url || config.scrape_url,
                text: normalized,
              });
      } catch (callErr) {
        budget.record(0, 0, 0);
        runStats.calls += 1;
        throw callErr;
      }

      const cost = budget.record(
        completion.inputTokens,
        completion.outputTokens,
        backend === "cli" ? 0 : undefined
      );
      runStats.calls += 1;
      console.log(
        `[LLM] ${config.venue_name}: backend=${backend} model=${model} input=${completion.inputTokens} output=${completion.outputTokens} est=$${cost.toFixed(4)} runCalls=${budget.callsThisRun} runSpend=$${budget.estimatedSpendThisRunUsd.toFixed(4)}`
      );

      let events: ReturnType<typeof parseLlmEvents> = [];
      try {
        const payload = extractJsonPayload(completion.text);
        events = parseLlmEvents(payload, config.default_categories, page.url || config.scrape_url);
      } catch (parseErr) {
        runStats.failures += 1;
        console.log(
          `[LLM] ${config.venue_name}: error ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`
        );
      }

      if (events.length === 0) {
        console.log(`[LLM] ${config.venue_name}: 0 events parsed`);
      } else {
        runStats.successes += 1;
        runStats.events += events.length;
      }

      await persistLlmAttempt({
        venueId: config.venue_id,
        contentHash,
        model: `${backend}:${model}`,
        inputTokens: completion.inputTokens,
        outputTokens: completion.outputTokens,
        estimatedCostUsd: cost,
        eventsFound: events.length,
      });

      return { events, error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      runStats.failures += 1;
      console.log(`[LLM] ${config.venue_name}: error ${message}`);
      return { events: [], error: message };
    }
}

export function resetLlmRunBudget(): void {
  runBudget = null;
  monthlyLoaded = false;
  runStats = emptyRunStats();
}

export function getLlmRunSummary(): {
  calls: number;
  estimatedSpendUsd: number;
  backend: LlmBackend | null;
  successes: number;
  failures: number;
  skips: number;
  events: number;
} {
  return {
    calls: runBudget?.callsThisRun || runStats.calls,
    estimatedSpendUsd: runBudget?.estimatedSpendThisRunUsd || 0,
    backend: runStats.backend,
    successes: runStats.successes,
    failures: runStats.failures,
    skips: runStats.skips,
    events: runStats.events,
  };
}

function emptyRunStats() {
  return {
    backend: null as LlmBackend | null,
    calls: 0,
    successes: 0,
    failures: 0,
    skips: 0,
    events: 0,
  };
}

function skip(venueName: string, backend: LlmBackend, reason: string): StrategyResult {
  runStats.skips += 1;
  console.log(`[LLM] ${venueName}: skipped (${reason})`);
  return { events: [], error: null };
}

function buildPrompt(venueName: string, pageUrl: string, text: string): string {
  return [
    "Extract family or community events from venue page text, including events from the last 60 days and upcoming events. Return JSON only: {\"events\":[{\"name\":\"\",\"start_date\":\"YYYY-MM-DD\",\"end_date\":null,\"start_time\":null,\"end_time\":null,\"cost\":null,\"description\":null,\"source_url\":null}]}. Use America/New_York calendar dates. If a date has no year, use the year printed on the page. Skip hours, closures, and navigation labels. If there are no events, return {\"events\":[]}.",
    "",
    `Venue: ${venueName}`,
    `URL: ${pageUrl}`,
    "",
    "Page text:",
    text,
  ].join("\n");
}

async function getRunBudget(): Promise<LlmRunBudget> {
  if (runBudget && monthlyLoaded) return runBudget;
  const monthly = await readMonthlyUsage();
  runBudget = new LlmRunBudget(monthly, defaultLlmBudgetLimits());
  monthlyLoaded = true;
  return runBudget;
}

async function callAnthropic(input: {
  model: string;
  venueName: string;
  pageUrl: string;
  text: string;
}): Promise<{ text: string; inputTokens: number; outputTokens: number; backend: "api" }> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY || "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: input.model,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: "disabled" },
      system:
        "Extract family or community events from venue page text, including events from the last 60 days and upcoming events. Return JSON only: {\"events\":[{\"name\":\"\",\"start_date\":\"YYYY-MM-DD\",\"end_date\":null,\"start_time\":null,\"end_time\":null,\"cost\":null,\"description\":null,\"source_url\":null}]}. Use America/New_York calendar dates. If a date has no year, use the year printed on the page. Skip hours, closures, and navigation labels. If there are no events, return {\"events\":[]}.",
      messages: [
        {
          role: "user",
          content: `Venue: ${input.venueName}\nURL: ${input.pageUrl}\n\nPage text:\n${input.text}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Anthropic HTTP ${response.status}: ${body.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const text = (data.content || [])
    .filter((block) => block.type === "text" && block.text)
    .map((block) => block.text)
    .join("\n");

  return {
    text,
    inputTokens: data.usage?.input_tokens || 0,
    outputTokens: data.usage?.output_tokens || 0,
    backend: "api" as const,
  };
}

async function readPreviousHash(venueId: string): Promise<string | null> {
  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("venues")
      .select("last_content_hash")
      .eq("id", venueId)
      .maybeSingle();
    if (error) {
      console.log(`[LLM] Hash cache unavailable (${error.message}) — continuing without it`);
      return null;
    }
    return data?.last_content_hash || null;
  } catch (err) {
    console.log(`[LLM] Hash cache unavailable (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
}

async function readMonthlyUsage(): Promise<{ callsThisMonth: number; spendThisMonthUsd: number }> {
  try {
    const supabase = createServiceClient();
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const { data, error } = await supabase
      .from("llm_scrape_usage")
      .select("estimated_cost_usd")
      .gte("called_at", monthStart.toISOString());
    if (error) {
      console.log(`[LLM] Monthly usage table unavailable (${error.message}) — enforcing per-run cap only`);
      return { callsThisMonth: 0, spendThisMonthUsd: 0 };
    }
    const rows = data || [];
    const spend = rows.reduce((sum: number, row: { estimated_cost_usd?: number | string | null }) => {
      return sum + Number(row.estimated_cost_usd || 0);
    }, 0);
    return { callsThisMonth: rows.length, spendThisMonthUsd: spend };
  } catch (err) {
    console.log(`[LLM] Monthly usage lookup failed (${err instanceof Error ? err.message : String(err)})`);
    return { callsThisMonth: 0, spendThisMonthUsd: 0 };
  }
}

async function persistLlmAttempt(input: {
  venueId: string;
  contentHash: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  eventsFound: number;
}): Promise<void> {
  if (process.env.COOLKIDS_SCRAPE_DRY_RUN === "1") {
    console.log("[LLM] Dry run — not saving content hash or usage");
    return;
  }

  try {
    const supabase = createServiceClient();
    const { error: venueError } = await supabase
      .from("venues")
      .update({
        last_content_hash: input.contentHash,
        last_llm_scrape_at: new Date().toISOString(),
      })
      .eq("id", input.venueId);
    if (venueError) {
      console.log(`[LLM] Could not save content hash (${venueError.message})`);
    }

    const { error: usageError } = await supabase.from("llm_scrape_usage").insert({
      venue_id: input.venueId,
      model: input.model,
      input_tokens: input.inputTokens,
      output_tokens: input.outputTokens,
      estimated_cost_usd: input.estimatedCostUsd,
      content_hash: input.contentHash,
      events_found: input.eventsFound,
    });
    if (usageError) {
      console.log(`[LLM] Could not log usage (${usageError.message})`);
    }
  } catch (err) {
    console.log(`[LLM] Persist skipped (${err instanceof Error ? err.message : String(err)})`);
  }
}

export { estimateLlmCostUsd };
export type { VenueConfig };
