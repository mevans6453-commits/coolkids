/**
 * Hard caps for the optional Claude Haiku fallback.
 *
 * Defaults keep expected spend well under $1/month, with a $2 ceiling.
 */

export type LlmUsageSnapshot = {
  callsThisRun: number;
  callsThisMonth: number;
  spendThisMonthUsd: number;
};

export type LlmBudgetLimits = {
  maxCallsPerRun: number;
  maxCallsPerMonth: number;
  maxSpendPerMonthUsd: number;
};

export type LlmCallDecision =
  | { allowed: true }
  | { allowed: false; reason: string };

/** Haiku 5.5 list prices for prompts under 100k tokens. */
export const HAIKU_INPUT_USD_PER_MTOK = 0.1;
export const HAIKU_OUTPUT_USD_PER_MTOK = 0.5;

export function defaultLlmBudgetLimits(env: NodeJS.ProcessEnv = process.env): LlmBudgetLimits {
  return {
    maxCallsPerRun: readPositiveInt(env.LLM_MAX_CALLS_PER_RUN, 30),
    maxCallsPerMonth: readPositiveInt(env.LLM_MAX_CALLS_PER_MONTH, 500),
    maxSpendPerMonthUsd: readPositiveFloat(env.LLM_MONTHLY_USD_CAP, 2),
  };
}

export function estimateLlmCostUsd(inputTokens: number, outputTokens: number): number {
  const input = Math.max(0, inputTokens) / 1_000_000 * HAIKU_INPUT_USD_PER_MTOK;
  const output = Math.max(0, outputTokens) / 1_000_000 * HAIKU_OUTPUT_USD_PER_MTOK;
  return Number((input + output).toFixed(6));
}

export function canMakeLlmCall(
  usage: LlmUsageSnapshot,
  limits: LlmBudgetLimits = defaultLlmBudgetLimits()
): LlmCallDecision {
  if (usage.callsThisRun >= limits.maxCallsPerRun) {
    return {
      allowed: false,
      reason: `Per-run LLM cap reached (${limits.maxCallsPerRun} calls)`,
    };
  }
  if (usage.callsThisMonth >= limits.maxCallsPerMonth) {
    return {
      allowed: false,
      reason: `Monthly LLM call cap reached (${limits.maxCallsPerMonth} calls)`,
    };
  }
  if (usage.spendThisMonthUsd >= limits.maxSpendPerMonthUsd) {
    return {
      allowed: false,
      reason: `Monthly LLM spend cap reached ($${limits.maxSpendPerMonthUsd.toFixed(2)})`,
    };
  }
  return { allowed: true };
}

export class LlmRunBudget {
  callsThisRun = 0;
  estimatedSpendThisRunUsd = 0;
  inputTokensThisRun = 0;
  outputTokensThisRun = 0;

  constructor(
    private monthly: { callsThisMonth: number; spendThisMonthUsd: number },
    private limits: LlmBudgetLimits = defaultLlmBudgetLimits()
  ) {}

  snapshot(): LlmUsageSnapshot {
    return {
      callsThisRun: this.callsThisRun,
      callsThisMonth: this.monthly.callsThisMonth + this.callsThisRun,
      spendThisMonthUsd: this.monthly.spendThisMonthUsd + this.estimatedSpendThisRunUsd,
    };
  }

  check(): LlmCallDecision {
    return canMakeLlmCall(this.snapshot(), this.limits);
  }

  record(inputTokens: number, outputTokens: number, costUsd?: number): number {
    const cost = costUsd ?? estimateLlmCostUsd(inputTokens, outputTokens);
    this.callsThisRun += 1;
    this.inputTokensThisRun += inputTokens;
    this.outputTokensThisRun += outputTokens;
    this.estimatedSpendThisRunUsd = Number((this.estimatedSpendThisRunUsd + cost).toFixed(6));
    return cost;
  }
}

function readPositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function readPositiveFloat(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
