/**
 * Strategy Registry — free scraping strategies in priority order.
 *
 * Paid strategies (Firecrawl, Apify) stay in this folder for a later
 * replacement, but they are disabled in the active pipeline because
 * Firecrawl currently returns 410 ENDPOINT_REMOVED and Apify returns 401.
 */

import { tribeStrategy } from "./tribe-strategy";
import { jsonldStrategy } from "./jsonld-strategy";
import { icalStrategy } from "./ical-strategy";
import { rssStrategy } from "./rss-strategy";
import { widgetStrategy } from "./widget-strategy";
import { htmlStrategy } from "./html-strategy";
import { playwrightStrategy } from "./playwright-strategy";
import { llmFallbackStrategy } from "./llm-fallback-strategy";
import { firecrawlStrategy } from "./firecrawl-strategy";
import { apifyStrategy } from "./apify-strategy";
import { apifyChromiumStrategy } from "./apify-chromium-strategy";
import { firecrawlJsonStrategy } from "./firecrawl-json-strategy";
import type { ScrapeStrategy } from "./types";

/** Paid strategies kept on disk but excluded from the live scrape cascade. */
export const DISABLED_PAID_STRATEGIES: ScrapeStrategy[] = [
  firecrawlStrategy,
  apifyStrategy,
  apifyChromiumStrategy,
  firecrawlJsonStrategy,
];

export const PAID_STRATEGY_NAMES = DISABLED_PAID_STRATEGIES.map((s) => s.name);

// Order matters: try free/reliable strategies first. Paid fallbacks are off.
export const ALL_STRATEGIES: ScrapeStrategy[] = [
  tribeStrategy,            // #1 WordPress Events Calendar REST API
  jsonldStrategy,           // #2 Schema.org JSON-LD
  icalStrategy,             // #3 iCal feeds, including discovered .ics
  rssStrategy,              // #4 RSS/Atom feeds, including LibCal
  widgetStrategy,           // #5 NPS / EventCalendarApp public JSON widgets
  htmlStrategy,             // #6 HTML fallback
  playwrightStrategy,       // #7 Headless Chromium for JS calendars (CLI / GitHub Actions only)
  llmFallbackStrategy,      // #8 Optional Claude Haiku fallback after every free strategy
];

export const STRUCTURED_STRATEGY_NAMES = ["tribe", "jsonld", "ical", "rss", "widget"];
export const LAST_RESORT_STRATEGY_NAMES = ["rss", "html", "playwright", "llm-fallback"];

export function isPaidStrategy(name: string | null | undefined): boolean {
  return !!name && PAID_STRATEGY_NAMES.includes(name);
}

export function getStrategy(name: string): ScrapeStrategy | undefined {
  return ALL_STRATEGIES.find((s) => s.name === name);
}

export type { ScrapeStrategy, StrategyResult } from "./types";
