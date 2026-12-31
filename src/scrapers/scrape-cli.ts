/**
 * CLI argument parsing for scheduled / manual scrapes.
 */

export type ScrapeCliOptions = {
  tier: "cherokee" | "other" | "all";
  venue: string | null;
  dryRun: boolean;
  detect: boolean;
  help: boolean;
};

export function parseScrapeArgs(argv: string[]): ScrapeCliOptions {
  const options: ScrapeCliOptions = {
    tier: "all",
    venue: null,
    dryRun: false,
    detect: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (arg === "--detect") {
      options.detect = true;
      continue;
    }

    const [flag, inline] = splitFlag(arg);
    const value = inline ?? argv[i + 1];

    if (flag === "--tier" || flag === "--county") {
      options.tier = normalizeTier(value);
      if (inline === undefined) i += 1;
      continue;
    }
    if (flag === "--venue") {
      options.venue = (value || "").trim() || null;
      if (inline === undefined) i += 1;
    }
  }

  return options;
}

export function scrapeCliHelp(): string {
  return [
    "Cool Kids scraper",
    "",
    "Usage:",
    "  npm run scrape -- [--tier=cherokee|other|all] [--venue=<slug-or-id>] [--dry-run] [--detect]",
    "",
    "Tiers:",
    "  cherokee  Active Cherokee County venues",
    "  other     Active venues outside Cherokee County",
    "  all       Every active venue with a scrape URL (default)",
    "",
    "Required environment:",
    "  NEXT_PUBLIC_SUPABASE_URL",
    "  SUPABASE_SERVICE_ROLE_KEY  Required for live writes; dry-run can use the public anon key",
    "",
    "Optional environment:",
    "  CLAUDE_CODE_OAUTH_TOKEN  Enables the Claude Code CLI Haiku fallback",
    "  ANTHROPIC_API_KEY   Fallback API backend if the CLI token is not set",
    "  LLM_BACKEND         Optional override: cli or api",
    "  LLM_MODEL           Defaults to claude-haiku-5-5 for the API backend",
    "  SCRAPE_VENUE_TIMEOUT_MS  Per-venue cap (default 240000 with Playwright, 90000 otherwise)",
  ].join("\n");
}

function splitFlag(arg: string): [string, string | undefined] {
  const eq = arg.indexOf("=");
  if (eq === -1) return [arg, undefined];
  return [arg.slice(0, eq), arg.slice(eq + 1)];
}

function normalizeTier(value: string | undefined): ScrapeCliOptions["tier"] {
  const tier = (value || "all").trim().toLowerCase();
  if (tier === "cherokee" || tier === "other" || tier === "all") return tier;
  throw new Error(`Unknown tier "${value}". Use cherokee, other, or all.`);
}
