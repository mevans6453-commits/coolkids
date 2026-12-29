/**
 * Optional Claude Haiku fallback.
 *
 * Runs only after Tribe, JSON-LD, RSS/iCal, HTML, and Playwright all return
 * 0 valid events. Skips silently when ANTHROPIC_API_KEY is missing.
 */

import type { VenueConfig } from "../base-scraper";
import { createServiceClient } from "@/lib/supabase/service";
import { contentHashUnchanged, hashVenueContent, normalizeVenueText } from "../content-hash";
import { createVenueFetchContext } from "../fetch-context";
import { LlmRunBudget, defaultLlmBudgetLimits, estimateLlmCostUsd } from "../llm-budget";
import { extractJsonPayload, parseLlmEvents } from "../llm-parse";
import { canUseLlmFallback } from "../runtime-env";
import type { ScrapeStrategy, StrategyResult } from "./types";

const DEFAULT_MODEL = "claude-haiku-5-5";
const MAX_OUTPUT_TOKENS = 1200;

let runBudget: LlmRunBudget | null = null;
let monthlyLoaded = false;

export const llmFallbackStrategy: ScrapeStrategy = {
  name: "llm-fallback",

  canAttempt: () => canUseLlmFallback(),

  async scrape(config, context): Promise<StrategyResult> {
    if (!process.env.ANTHROPIC_API_KEY) {
      return { events: [], error: null };
    }
    if (!canUseLlmFallback()) {
      return { events: [], error: null };
    }

    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      const page = await ctx.getPage();
      if (!page.ok || !page.text) {
        return { events: [], error: page.error || "No venue page content for LLM fallback" };
      }

      const normalized = normalizeVenueText(page.text);
      if (normalized.length < 40) {
        console.log(`[LLM] ${config.venue_name}: page text too short after cleanup — skipping`);
        return { events: [], error: null };
      }

      const contentHash = hashVenueContent(page.text);
      const previousHash = await readPreviousHash(config.venue_id);
      if (contentHashUnchanged(contentHash, previousHash)) {
        console.log(`[LLM] ${config.venue_name}: content hash unchanged — skipping paid call`);
        return { events: [], error: null };
      }

      const budget = await getRunBudget();
      const decision = budget.check();
      if (!decision.allowed) {
        console.log(`[LLM] ${config.venue_name}: ${decision.reason}`);
        return { events: [], error: null };
      }

      const model = process.env.LLM_MODEL?.trim() || DEFAULT_MODEL;
      const completion = await callAnthropic({
        model,
        venueName: config.venue_name,
        pageUrl: page.url || config.scrape_url,
        text: normalized,
      });

      const cost = budget.record(completion.inputTokens, completion.outputTokens);
      console.log(
        `[LLM] ${config.venue_name}: model=${model} input=${completion.inputTokens} output=${completion.outputTokens} est=$${cost.toFixed(4)} runCalls=${budget.callsThisRun} runSpend=$${budget.estimatedSpendThisRunUsd.toFixed(4)}`
      );

      let events: ReturnType<typeof parseLlmEvents> = [];
      try {
        const payload = extractJsonPayload(completion.text);
        events = parseLlmEvents(payload, config.default_categories, page.url || config.scrape_url);
      } catch (parseErr) {
        console.log(
          `[LLM] ${config.venue_name}: could not parse model JSON (${parseErr instanceof Error ? parseErr.message : String(parseErr)})`
        );
      }

      await persistLlmAttempt({
        venueId: config.venue_id,
        contentHash,
        model,
        inputTokens: completion.inputTokens,
        outputTokens: completion.outputTokens,
        estimatedCostUsd: cost,
        eventsFound: events.length,
      });

      return { events, error: null };
    } catch (err) {
      return { events: [], error: err instanceof Error ? err.message : String(err) };
    }
  },
};

export function resetLlmRunBudget(): void {
  runBudget = null;
  monthlyLoaded = false;
}

export function getLlmRunSummary(): { calls: number; estimatedSpendUsd: number } {
  return {
    calls: runBudget?.callsThisRun || 0,
    estimatedSpendUsd: runBudget?.estimatedSpendThisRunUsd || 0,
  };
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
}): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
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
        "Extract upcoming family or community events from venue page text. Return JSON only: {\"events\":[{\"name\":\"\",\"start_date\":\"YYYY-MM-DD\",\"end_date\":null,\"start_time\":null,\"end_time\":null,\"cost\":null,\"description\":null,\"source_url\":null}]}. Use America/New_York calendar dates. Skip hours, closures, and navigation labels. If there are no events, return {\"events\":[]}.",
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
