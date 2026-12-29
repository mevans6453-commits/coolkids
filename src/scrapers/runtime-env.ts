/**
 * Runtime guards for scraper features that must never run on Vercel.
 *
 * Playwright needs a real Chromium binary. The optional LLM fallback is also
 * limited to CLI / GitHub Actions so the 60-second Vercel cron stays fast.
 */

export function isVercelRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.VERCEL || env.VERCEL_ENV || env.NEXT_RUNTIME);
}

/** True for local CLI scrapes and GitHub Actions. False on Vercel serverless. */
export function isCliScrapeRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isVercelRuntime(env)) return false;
  if (env.COOLKIDS_DISABLE_PLAYWRIGHT === "1") return false;
  return true;
}

export function canUsePlaywright(env: NodeJS.ProcessEnv = process.env): boolean {
  return isCliScrapeRuntime(env);
}

export function canUseLlmFallback(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isCliScrapeRuntime(env)) return false;
  if (env.COOLKIDS_DISABLE_LLM === "1") return false;
  const override = (env.LLM_BACKEND || "").trim().toLowerCase();
  const hasCliToken = Boolean(env.CLAUDE_CODE_OAUTH_TOKEN && env.CLAUDE_CODE_OAUTH_TOKEN.trim());
  const hasApiKey = Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());
  if (override === "cli") return hasCliToken;
  if (override === "api") return hasApiKey;
  return hasCliToken || hasApiKey;
}

/**
 * Per-venue wall-clock cap for CLI / GitHub Actions.
 * 90s is enough for the free fetch strategies. Playwright can take up to 60s
 * and the optional LLM fallback up to 45s, so CLI venues get 180s.
 */
export function venueTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const override = Number(env.SCRAPE_VENUE_TIMEOUT_MS);
  if (Number.isFinite(override) && override > 0) return Math.floor(override);
  // CLI Haiku calls can take up to 90s, so leave room after Playwright.
  return canUsePlaywright(env) ? 240_000 : 90_000;
}
