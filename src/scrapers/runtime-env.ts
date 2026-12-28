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
  return Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());
}
