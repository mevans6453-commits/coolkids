import { EventEmitter } from "events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contentHashUnchanged, hashVenueContent, normalizeVenueText } from "@/scrapers/content-hash";
import { callClaudeCli, cliChildEnv, parseClaudeCliJson, selectLlmBackend } from "@/scrapers/llm-backend";
import { canMakeLlmCall, defaultLlmBudgetLimits, estimateLlmCostUsd, LlmRunBudget } from "@/scrapers/llm-budget";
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
  it("defaults to 30 calls per run and 500 calls per month", () => {
    const limits = defaultLlmBudgetLimits({ NODE_ENV: "test" });
    expect(limits.maxCallsPerRun).toBe(30);
    expect(limits.maxCallsPerMonth).toBe(500);
    expect(limits.maxSpendPerMonthUsd).toBe(2);
  });

  it("reads call caps from the environment", () => {
    const limits = defaultLlmBudgetLimits({
      NODE_ENV: "test",
      LLM_MAX_CALLS_PER_RUN: "40",
      LLM_MAX_CALLS_PER_MONTH: "600",
    });
    expect(limits.maxCallsPerRun).toBe(40);
    expect(limits.maxCallsPerMonth).toBe(600);
  });

  it("blocks calls after the per-run limit", () => {
    const decision = canMakeLlmCall(
      { callsThisRun: 30, callsThisMonth: 30, spendThisMonthUsd: 0.01 },
      { maxCallsPerRun: 30, maxCallsPerMonth: 500, maxSpendPerMonthUsd: 2 }
    );
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.reason).toMatch(/Per-run/);
  });

  it("blocks calls after the monthly call cap", () => {
    const decision = canMakeLlmCall(
      { callsThisRun: 1, callsThisMonth: 500, spendThisMonthUsd: 0.5 },
      { maxCallsPerRun: 30, maxCallsPerMonth: 500, maxSpendPerMonthUsd: 2 }
    );
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) expect(decision.reason).toMatch(/Monthly LLM call cap/);
  });

  it("blocks calls after the monthly spend ceiling", () => {
    const budget = new LlmRunBudget(
      { callsThisMonth: 10, spendThisMonthUsd: 2 },
      { maxCallsPerRun: 30, maxCallsPerMonth: 500, maxSpendPerMonthUsd: 2 }
    );
    expect(budget.check().allowed).toBe(false);
  });

  it("estimates Haiku cost from token usage", () => {
    expect(estimateLlmCostUsd(1_000_000, 1_000_000)).toBe(0.6);
  });

  it("keeps 500 typical Haiku calls under the $2 monthly estimate cap", () => {
    // Page text is capped at 12,000 characters, so a full prompt stays well
    // under 8,000 input tokens. Output is capped at 1,200 tokens on the API.
    const typicalCallUsd = estimateLlmCostUsd(8_000, 1_200);
    expect(typicalCallUsd * 500).toBeLessThan(2);
  });
});

describe("LLM graceful no-op", () => {
  it("does not attempt the strategy when neither CLI token nor API key is set", () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    delete process.env.LLM_BACKEND;
    delete process.env.VERCEL;
    delete process.env.NEXT_RUNTIME;
    expect(canUseLlmFallback()).toBe(false);
    expect(llmFallbackStrategy.canAttempt("https://venue.example/events")).toBe(false);
  });

  it("attempts the strategy when only the Claude Code OAuth token is set", () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.VERCEL;
    delete process.env.NEXT_RUNTIME;
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "sk-ant-oat-test";
    expect(canUseLlmFallback()).toBe(true);
    expect(llmFallbackStrategy.canAttempt("https://venue.example/events")).toBe(true);
  });

  it("does not attempt the strategy on Vercel even if a key is present", () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.VERCEL = "1";
    expect(llmFallbackStrategy.canAttempt("https://venue.example/events")).toBe(false);
  });
});

describe("LLM backend selection", () => {
  it("prefers the CLI when the OAuth token is set", () => {
    expect(
      selectLlmBackend({
        CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-test",
        ANTHROPIC_API_KEY: "sk-ant-api-test",
      })
    ).toBe("cli");
  });

  it("uses the API when only the API key is set", () => {
    expect(selectLlmBackend({ ANTHROPIC_API_KEY: "sk-ant-api-test" })).toBe("api");
  });

  it("honors LLM_BACKEND overrides", () => {
    expect(
      selectLlmBackend({
        LLM_BACKEND: "api",
        CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-test",
        ANTHROPIC_API_KEY: "sk-ant-api-test",
      })
    ).toBe("api");
    expect(
      selectLlmBackend({
        LLM_BACKEND: "cli",
        ANTHROPIC_API_KEY: "sk-ant-api-test",
      })
    ).toBeNull();
  });

  it("returns null when neither credential is set", () => {
    expect(selectLlmBackend({})).toBeNull();
  });
});

describe("Claude CLI JSON parsing", () => {
  it("reads the result field from Claude Code JSON output", () => {
    const parsed = parseClaudeCliJson(
      JSON.stringify({
        type: "result",
        result: '{"events":[{"name":"Night Hike","start_date":"2026-06-12"}]}',
        usage: { input_tokens: 12, output_tokens: 8 },
      })
    );
    expect(parsed.result).toContain("Night Hike");
    expect(parsed.inputTokens).toBe(12);
    const events = parseLlmEvents(extractJsonPayload(parsed.result), ["outdoor"]);
    expect(events[0]?.name).toBe("Night Hike");
  });

  it("strips ANTHROPIC_API_KEY from the CLI child environment", () => {
    const env = cliChildEnv({
      ANTHROPIC_API_KEY: "sk-ant-api-test",
      CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-test",
    });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe("sk-ant-oat-test");
  });
});

describe("Claude CLI child process", () => {
  it("sends the prompt on stdin and parses JSON stdout", async () => {
    const child = new EventEmitter() as EventEmitter & {
      stdin: { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
      stdout: EventEmitter;
      stderr: EventEmitter;
      kill: ReturnType<typeof vi.fn>;
    };
    child.stdin = { write: vi.fn(), end: vi.fn() };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = vi.fn();

    const spawnImpl = vi.fn(() => {
      queueMicrotask(() => {
        child.stdout.emit(
          "data",
          JSON.stringify({
            result: '{"events":[{"name":"Farm Day","start_date":"2026-09-01"}]}',
          })
        );
        child.emit("close", 0);
      });
      return child;
    });

    const completion = await callClaudeCli({
      prompt: "Venue page text",
      spawnImpl: spawnImpl as unknown as typeof import("child_process").spawn,
      env: {
        CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-test",
        ANTHROPIC_API_KEY: "sk-ant-api-should-be-removed",
      },
    });

    expect(spawnImpl).toHaveBeenCalledWith(
      "claude",
      ["-p", "--model", "haiku", "--max-turns", "1", "--output-format", "json"],
      expect.objectContaining({
        env: expect.not.objectContaining({ ANTHROPIC_API_KEY: "sk-ant-api-should-be-removed" }),
      })
    );
    expect(child.stdin.write).toHaveBeenCalledWith("Venue page text");
    expect(completion.backend).toBe("cli");
    expect(completion.text).toContain("Farm Day");
  });
});
