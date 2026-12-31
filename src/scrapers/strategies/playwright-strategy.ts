/**
 * Playwright strategy — renders JavaScript calendars in headless Chromium.
 *
 * Only runs in CLI / GitHub Actions. Vercel serverless skips this cleanly
 * because Chromium is not available there.
 *
 * After rendering, the DOM is reused for JSON-LD, feed discovery, and HTML
 * extraction before any later fallback.
 */

import type { ScrapedEvent, VenueConfig } from "../base-scraper";
import type { VenueFetchContext } from "../fetch-context";
import { createVenueFetchContext, SCRAPE_USER_AGENT } from "../fetch-context";
import { discoverFeedsFromHtml } from "../feed-discovery";
import { parseIcal } from "../ical-parse";
import { canUsePlaywright } from "../runtime-env";
import { looksLikeFeedXml, parseRssFeed } from "../rss-parse";
import { scrapeDateWindow } from "../scrape-window";
import { parseHtmlForEvents } from "./html-strategy";
import { parseJsonLdEvents } from "./jsonld-strategy";
import type { ScrapeStrategy, StrategyResult } from "./types";

const MAX_FEED_FETCHES = 3;

type PlaywrightBrowser = {
  newPage: (options?: { userAgent?: string }) => Promise<PlaywrightPage>;
  close: () => Promise<void>;
};

type PlaywrightPage = {
  goto: (url: string, options?: { waitUntil?: string; timeout?: number }) => Promise<unknown>;
  content: () => Promise<string>;
  url: () => string;
  close: () => Promise<void>;
};

let sharedBrowser: PlaywrightBrowser | null = null;
let browserLaunch: Promise<PlaywrightBrowser> | null = null;

export const playwrightStrategy: ScrapeStrategy = {
  name: "playwright",

  canAttempt: (url: string) => canUsePlaywright() && /^https?:\/\//i.test(url),

  async scrape(config, context): Promise<StrategyResult> {
    if (!canUsePlaywright()) {
      console.log("[Playwright] Skipped — headless Chromium is only used in CLI / GitHub Actions");
      return { events: [], error: null };
    }

    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      const rendered = await renderVenuePage(config.scrape_url);
      ctx.setRenderedPage(rendered.html, rendered.url);

      const events = await extractEventsFromRenderedDom(rendered.html, rendered.url, config, ctx);
      return { events, error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isPlaywrightUnavailable(message)) {
        console.log(`[Playwright] Skipped — Chromium is not available (${message})`);
        return { events: [], error: null };
      }
      return { events: [], error: message };
    }
  },
};

export async function extractEventsFromRenderedDom(
  html: string,
  pageUrl: string,
  config: VenueConfig,
  context: VenueFetchContext
): Promise<ScrapedEvent[]> {
  const jsonldEvents = parseJsonLdEvents(html, config.default_categories, pageUrl);
  if (jsonldEvents.length > 0) {
    console.log(`[Playwright] Rendered JSON-LD found ${jsonldEvents.length} events`);
    return jsonldEvents;
  }

  const feedEvents = await extractDiscoveredFeeds(html, pageUrl, config, context);
  if (feedEvents.length > 0) {
    console.log(`[Playwright] Rendered feed links found ${feedEvents.length} events`);
    return feedEvents;
  }

  const htmlEvents = await parseHtmlForEvents(html, config.default_categories, pageUrl, context);
  if (htmlEvents.length > 0) {
    console.log(`[Playwright] Rendered HTML found ${htmlEvents.length} events`);
  }
  return htmlEvents;
}

export async function closePlaywrightBrowser(): Promise<void> {
  if (!sharedBrowser) return;
  const browser = sharedBrowser;
  sharedBrowser = null;
  browserLaunch = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      browser.close(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Playwright close timed out")), 5000);
      }),
    ]);
  } catch {
    // Ignore close errors at the end of a scrape run.
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function renderVenuePageHtml(url: string): Promise<{ html: string; url: string }> {
  return renderVenuePage(url);
}

async function renderVenuePage(url: string): Promise<{ html: string; url: string }> {
  const browser = await getBrowser();
  const page = await browser.newPage({ userAgent: SCRAPE_USER_AGENT });
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const html = await page.content();
    return { html, url: page.url() || url };
  } finally {
    await page.close();
  }
}

async function getBrowser(): Promise<PlaywrightBrowser> {
  if (sharedBrowser) return sharedBrowser;
  if (!browserLaunch) {
    browserLaunch = (async () => {
      const playwright = await import("playwright-core");
      sharedBrowser = (await playwright.chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      })) as unknown as PlaywrightBrowser;
      return sharedBrowser;
    })();
  }
  return browserLaunch;
}

async function extractDiscoveredFeeds(
  html: string,
  pageUrl: string,
  config: VenueConfig,
  context: VenueFetchContext
): Promise<ScrapedEvent[]> {
  const discovered = discoverFeedsFromHtml(html, pageUrl);
  const window = scrapeWindow();
  const candidates = [...discovered.ical, ...discovered.rss].slice(0, MAX_FEED_FETCHES);

  for (const feedUrl of candidates) {
    const response = await context.fetchUrl(feedUrl, "application/rss+xml, application/atom+xml, text/calendar, */*");
    if (!response.ok) continue;

    if (response.text.includes("BEGIN:VCALENDAR") || response.text.includes("BEGIN:VEVENT")) {
      const events = parseIcal(response.text, config.default_categories, window);
      if (events.length > 0) return events;
    }
    if (looksLikeFeedXml(response.text)) {
      const events = parseRssFeed(response.text, config.default_categories, window);
      if (events.length > 0) return events;
    }
  }
  return [];
}

function scrapeWindow(): { start: string; end: string } {
  return scrapeDateWindow();
}

function isPlaywrightUnavailable(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("cannot find module") ||
    lower.includes("executable doesn't exist") ||
    lower.includes("browserType.launch") ||
    lower.includes("failed to launch")
  );
}
