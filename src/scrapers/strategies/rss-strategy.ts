/**
 * RSS Strategy — parses RSS/Atom feeds, including feeds discovered from the venue page.
 */

import type { VenueFetchContext } from "../fetch-context";
import { createVenueFetchContext } from "../fetch-context";
import { discoverFeedsFromHtml, knownFeedCandidates, looksLikeRss } from "../feed-discovery";
import { looksLikeFeedXml, parseRssFeed } from "../rss-parse";
import { addDaysYmd, todayInNewYork } from "../timezone";
import type { ScrapeStrategy, StrategyResult } from "./types";

const WINDOW_DAYS = 60;
const MAX_FEED_FETCHES = 4;

export const rssStrategy: ScrapeStrategy = {
  name: "rss",

  canAttempt: () => true,

  async scrape(config, context): Promise<StrategyResult> {
    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      const window = scrapeWindow();
      const candidates = await collectRssCandidates(config.scrape_url, ctx);

      for (const url of candidates.slice(0, MAX_FEED_FETCHES)) {
        const response = await ctx.fetchUrl(
          url,
          "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"
        );
        if (!response.ok) continue;
        if (!looksLikeFeedXml(response.text)) continue;
        const events = parseRssFeed(response.text, config.default_categories, window);
        if (events.length > 0) return { events, error: null };
      }

      return { events: [], error: null };
    } catch (err) {
      return { events: [], error: err instanceof Error ? err.message : String(err) };
    }
  },
};

async function collectRssCandidates(scrapeUrl: string, ctx: VenueFetchContext): Promise<string[]> {
  const candidates: string[] = [];
  if (looksLikeRss(scrapeUrl)) candidates.push(scrapeUrl);
  for (const url of knownFeedCandidates(scrapeUrl).filter(looksLikeRss)) {
    if (!candidates.includes(url)) candidates.push(url);
  }

  const page = await ctx.getPage();
  if (page.ok && looksLikeFeedXml(page.text)) {
    candidates.unshift(scrapeUrl);
  }
  if (page.ok) {
    const discovered = discoverFeedsFromHtml(page.text, page.url || scrapeUrl);
    for (const url of discovered.rss) {
      if (!candidates.includes(url)) candidates.push(url);
    }
  }
  return candidates;
}

function scrapeWindow(): { start: string; end: string } {
  const start = todayInNewYork();
  return { start, end: addDaysYmd(start, WINDOW_DAYS) };
}

export { parseRssFeed };
