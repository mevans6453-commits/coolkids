/**
 * CLI entrypoint for GitHub Actions and local scrapes.
 *
 * Usage:
 *   npm run scrape -- --tier=cherokee
 *   npm run scrape -- --tier=other --dry-run
 *   npm run scrape -- --venue=sequoyah-regional-library-system
 */

import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { parseScrapeArgs, scrapeCliHelp } from "../src/scrapers/scrape-cli";

loadEnvFile(".env.local");
loadEnvFile(".env");

async function main() {
  const options = parseScrapeArgs(process.argv.slice(2));
  if (options.help) {
    console.log(scrapeCliHelp());
    return;
  }

  const hasReadKey = Boolean(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || (!process.env.SUPABASE_SERVICE_ROLE_KEY && !(options.dryRun && hasReadKey))) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Add them as GitHub repository secrets before running the workflow."
    );
  }

  const { runScrapeAll } = await import("../src/scrapers/scrape-engine");

  const county = options.tier === "cherokee" ? "Cherokee" : null;
  const excludeCounty = options.tier === "other" ? "Cherokee" : null;

  console.log(
    `[CLI] tier=${options.tier} venue=${options.venue || "(all)"} dryRun=${options.dryRun} detect=${options.detect}`
  );

  const summary = await runScrapeAll(undefined, options.detect, {
    forceDetect: options.detect,
    dryRun: options.dryRun,
    county,
    excludeCounty,
    venueQuery: options.venue,
  });

  console.log(
    JSON.stringify(
      {
        dry_run: options.dryRun,
        tier: options.tier,
        venues_scraped: summary.total_venues,
        successful: summary.successful,
        failed: summary.failed,
        events_found: summary.events_found,
        events_saved: summary.events_saved,
        dup_skipped: summary.dup_skipped,
        needs_review: summary.needs_review,
        results: summary.results.map((result) => ({
          venue: result.venue_name,
          strategy: result.strategy_used,
          events_found: result.events_found,
          events_saved: result.events_saved,
          dup_skipped: result.dup_skipped,
          error: result.error,
        })),
      },
      null,
      2
    )
  );

  if (summary.total_venues === 0) {
    throw new Error("No matching active venues with scrape URLs were found.");
  }
}

async function shutdown(exitCode: number): Promise<never> {
  try {
    const { closePlaywrightBrowser } = await import("../src/scrapers/strategies/playwright-strategy");
    await closePlaywrightBrowser();
  } catch {
    // Browser may already be closed.
  }
  process.exit(exitCode);
}

function loadEnvFile(filename: string) {
  const path = resolve(process.cwd(), filename);
  if (!existsSync(path)) return;
  const content = readFileSync(path, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

main()
  .then(() => shutdown(0))
  .catch((err) => {
    console.error("[CLI] Scrape failed:", err instanceof Error ? err.message : err);
    return shutdown(1);
  });
