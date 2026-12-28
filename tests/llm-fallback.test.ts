import { afterEach, describe, expect, it } from "vitest";
import { contentHashUnchanged, hashVenueContent, normalizeVenueText } from "@/scrapers/content-hash";
import { canMakeLlmCall, estimateLlmCostUsd, LlmRunBudget } from "@/scrapers/llm-budget";
import { extractJsonPayload, parseLlmEvents } from "@/scrapers/llm-parse";
import { canUseLlmFallback } from "@/scrapers/runtime-env";
import { llmFallbackStrategy } from "@/scrapers/strategies/llm-fallback-strategy";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("LLM fallback parsing", () => {
  it("parses a JSON event list from a fenced model response", () => {
    const payload = extractJsonPayload(`
      Here you go:
      \`\`\`json
      {"events":[{"name":"Toddler Storytime","start_date":"2026-07-08","start_time":"10:00","cost":"Free"}]}
      \`\`\`
    `);
    const events = parseLlmEvents(payload, ["education"], "https://library.example/events");
    expect(events).toHaveLength(1);
    expect(events[0].name).toBe("Toddler Storytime");
    expect(events[0].start_date).toBe("2026-07-08");
    expect(events[0].is_free).toBe(true);
  });

  it("drops rows without a usable name or date", () => {
    const events = parseLlmEvents(
      { events: [{ name: "Hi" }, { name: "Summer Concert", description: "fun" }] },
      ["arts"]
    );
    expect(events).toEqual([]);
  });
});

describe("LLM content-hash cache", () => {
  it("strips scripts and hashes equivalent page text the same way", () => {
    const first = hashVenueContent(`
      <html><script>track()</script><style>.x{}</style>
      <h1>Spring Festival</h1><p>May 2, 2026</p></html>
    `);
    const second = hashVenueContent(`
      <html><h1>Spring Festival</h1> <p>May 2, 2026</p></html>
    `);
    expect(normalizeVenueText("<script>x</script><p>Hello there friends</p>")).toContain("Hello there friends");
    expect(first).toBe(second);
    expect(contentHashUnchanged(first, second)).toBe(true);
    expect(contentHashUnchanged(first, "different")).toBe(false);
  });
});

describe("LLM hard caps", () => {
  it("blocks calls after the per-run limit", () => {
    const decision = canMakeLlmCall(
      { callsThisRun: 12, callsThisMonth: 12, spendThisMonthUsd: 0.01 },
      { maxCallsPerRun: 12, maxCallsPerMonth: 250, maxSpendPerMonthUsd: 2 }
    );
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.reason).toMatch(/Per-run/);
  });

  it("blocks calls after the monthly spend ceiling", () => {
    const budget = new LlmRunBudget(
      { callsThisMonth: 10, spendThisMonthUsd: 2 },
      { maxCallsPerRun: 12, maxCallsPerMonth: 250, maxSpendPerMonthUsd: 2 }
    );
    expect(budget.check().allowed).toBe(false);
  });

  it("estimates Haiku cost from token usage", () => {
    expect(estimateLlmCostUsd(1_000_000, 1_000_000)).toBe(0.6);
  });
});

describe("LLM graceful no-op", () => {
  it("does not attempt the strategy when the API key is missing", () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.VERCEL;
    delete process.env.NEXT_RUNTIME;
    expect(canUseLlmFallback()).toBe(false);
    expect(llmFallbackStrategy.canAttempt("https://venue.example/events")).toBe(false);
  });

  it("does not attempt the strategy on Vercel even if a key is present", () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.VERCEL = "1";
    expect(llmFallbackStrategy.canAttempt("https://venue.example/events")).toBe(false);
  });
});
