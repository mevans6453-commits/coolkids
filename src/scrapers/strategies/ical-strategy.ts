/**
 * iCal Strategy — parses .ics feeds, including feeds discovered from the venue page.
 */

import type { ScrapedEvent } from "../base-scraper";
import type { VenueFetchContext } from "../fetch-context";
import { createVenueFetchContext } from "../fetch-context";
import { discoverFeedsFromHtml, knownFeedCandidates, looksLikeIcal } from "../feed-discovery";
import { parseIcal } from "../ical-parse";
import { addDaysYmd, todayInNewYork } from "../timezone";
import type { ScrapeStrategy, StrategyResult } from "./types";

const WINDOW_DAYS = 60;
const MAX_FEED_FETCHES = 4;

export const icalStrategy: ScrapeStrategy = {
  name: "ical",

  canAttempt: () => true,

  async scrape(config, context): Promise<StrategyResult> {
    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      const window = scrapeWindow();
      const candidates = await collectIcalCandidates(config.scrape_url, ctx);

      for (const url of candidates.slice(0, MAX_FEED_FETCHES)) {
        const response = await ctx.fetchUrl(url, "text/calendar, text/plain, */*");
        if (!response.ok) continue;
        if (!response.text.includes("BEGIN:VCALENDAR") && !response.text.includes("BEGIN:VEVENT")) continue;
        const events = parseIcal(response.text, config.default_categories, window);
        if (events.length > 0) return { events, error: null };
      }

      return { events: [], error: null };
    } catch (err) {
      return { events: [], error: err instanceof Error ? err.message : String(err) };
    }
  },
};

async function collectIcalCandidates(scrapeUrl: string, ctx: VenueFetchContext): Promise<string[]> {
  const candidates: string[] = [];
  if (looksLikeIcal(scrapeUrl)) candidates.push(scrapeUrl);
  for (const url of knownFeedCandidates(scrapeUrl).filter(looksLikeIcal)) {
    if (!candidates.includes(url)) candidates.push(url);
  }

  const page = await ctx.getPage();
  if (page.ok && page.text.includes("BEGIN:VCALENDAR")) {
    candidates.unshift(scrapeUrl);
  }
  if (page.ok) {
    const discovered = discoverFeedsFromHtml(page.text, page.url || scrapeUrl);
    for (const url of discovered.ical) {
      if (!candidates.includes(url)) candidates.push(url);
    }
  }
  return candidates;
}

function scrapeWindow(): { start: string; end: string } {
  const start = todayInNewYork();
  return { start, end: addDaysYmd(start, WINDOW_DAYS) };
}

export { parseIcal };
export type { ScrapedEvent };
