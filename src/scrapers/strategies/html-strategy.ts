/**
 * HTML Strategy — fetches raw HTML with plain fetch(), strips tags,
 * and applies regex-based event extraction. No API key needed.
 *
 * Two-pass approach:
 * 1. Extract structured hints from HTML (<time>, <h1-h4>, links)
 * 2. Fall back to plain text regex parsing
 */

import type { ScrapedEvent } from "../base-scraper";
import type { ScrapeStrategy, StrategyResult } from "./types";
import {
  extractDate,
  extractTime,
  extractCost,
  extractAge,
  classifyEventType,
  isNonEventHeading,
  stripHtml,
  inferPageYear,
  parseDateTitleList,
  parseSeasonDateLists,
} from "../parse-utils";
import {
  createVenueFetchContext,
  HTML_FETCH_BUDGET,
  HTML_SUBPAGE_LIMIT,
  normalizeCrawlUrl,
  type VenueFetchContext,
} from "../fetch-context";
import { parseJsonLdEvents } from "./jsonld-strategy";
import { currentYearInNewYork, parseIsoEventDateTime } from "../timezone";
import { resolveUrl as resolveAgainstBase } from "../feed-discovery";

export const htmlStrategy: ScrapeStrategy = {
  name: "html",

  canAttempt: () => true, // Any URL serves HTML

  async scrape(config, context): Promise<StrategyResult> {
    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      if (ctx.aborted) {
        return { events: [], error: "Venue scrape aborted" };
      }
      const page = await ctx.getPage();

      if (!page.ok) {
        return { events: [], error: page.error || `HTTP ${page.status}` };
      }

      const html = page.text;

      // Use custom parser if venue config provides one
      if (config.parseEvents) {
        const events = config.parseEvents(html);
        return { events, error: null };
      }

      ctx.markVisited(config.scrape_url);
      ctx.noteHtmlFetch();
      const events = await parseHtmlForEvents(html, config.default_categories, config.scrape_url, ctx, {
        followSubpages: true,
      });
      return { events, error: null };
    } catch (err) {
      return { events: [], error: err instanceof Error ? err.message : String(err) };
    }
  },
};

/** Parse HTML for events using a two-pass approach */
export async function parseHtmlForEvents(
  html: string,
  defaultCategories: string[],
  scrapeUrl?: string,
  context?: VenueFetchContext,
  options: { followSubpages?: boolean } = {}
): Promise<ScrapedEvent[]> {
  const currentYear = currentYearInNewYork();
  const events: ScrapedEvent[] = [];

  // Pass 1: Extract structured date elements from <time datetime="...">
  const timeElements = extractTimeElements(html);

  // Pass 2: Extract headings and their surrounding content
  const sections = extractHtmlSections(html);

  for (const section of sections) {
    // Check if the heading IS a date (e.g. "April 1st" on WordPress event pages)
    const headingIsDate = /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?$/i.test(section.heading.trim());
    if (!headingIsDate && isNonEventHeading(section.heading)) continue;

    // Try to find a date from <time> elements near this section,
    // or fall back to regex parsing the plain text
    let dateInfo = findNearbyDate(section, timeElements, currentYear);
    if (!dateInfo) {
      // If heading is a date, extract from the heading itself
      dateInfo = headingIsDate
        ? extractDate(section.heading, currentYear)
        : extractDate(section.text, currentYear);
    }
    if (!dateInfo) continue; // No date found — skip

    // If the heading was a date, extract the real event name from bold/strong text
    let eventName = section.heading;
    if (/^date\s*(?:&|and)\s*time$/i.test(eventName)) {
      const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      if (h1) eventName = stripHtml(h1[1]).trim() || eventName;
    }
    if (headingIsDate) {
      const boldMatch = section.html.match(/<(?:strong|b)>([^<]{4,120})<\/(?:strong|b)>/i);
      if (boldMatch) {
        eventName = stripHtml(boldMatch[1]).trim();
      } else {
        const nextLine = section.text
          .split("\n")
          .map((line) => line.trim())
          .find((line) => line.length >= 5 && line !== section.heading && !/^\d{1,2}(:\d{2})?\s*(am|pm)/i.test(line));
        if (nextLine) eventName = nextLine.slice(0, 200);
        else continue; // Date heading but no event name — skip
      }
    }

    const timeInfo = extractTime(section.text);
    const costInfo = extractCost(section.text);

    // Look for a link in the original HTML near this heading
    const linkMatch = section.html.match(/<a[^>]*href=["']([^"']+)["'][^>]*>/i);
    const sourceUrl = linkMatch ? resolveUrl(linkMatch[1], scrapeUrl) : null;

    // Look for an image
    const imgMatch = section.html.match(/<img[^>]*src=["']([^"']+)["']/i);
    const imageUrl = imgMatch ? resolveUrl(imgMatch[1], scrapeUrl) : null;

    events.push({
      name: eventName.slice(0, 200),
      description: section.text.slice(0, 300) || null,
      start_date: dateInfo.start_date,
      end_date: dateInfo.end_date,
      start_time: timeInfo?.start_time || null,
      end_time: timeInfo?.end_time || null,
      cost: costInfo?.cost || null,
      cost_min: costInfo?.cost_min ?? null,
      cost_max: costInfo?.cost_max ?? null,
      is_free: costInfo?.is_free || false,
      pricing_notes: costInfo?.pricing_notes ?? null,
      ...extractAge(`${eventName} ${section.text}`),
      event_type: classifyEventType(eventName, section.text.slice(0, 300), dateInfo.start_date, dateInfo.end_date),
      categories: [...defaultCategories],
      source_url: sourceUrl,
      image_url: imageUrl,
    });
  }

  const pageText = stripHtml(html);
  const pageYear = inferPageYear(pageText, currentYear);
  events.push(...parseDateTitleList(pageText, defaultCategories, pageYear));
  events.push(...parseSeasonDateLists(pageText, defaultCategories, pageYear));

  // Follow event sub-pages when the index has no dates, or when listings
  // are titles only (Johns Creek, Cobb PARKS). Sub-pages never crawl further.
  const eventLinkCount = countEventLinks(html, scrapeUrl);
  const shouldFollowSubpages =
    events.length === 0 || (eventLinkCount >= 3 && eventLinkCount > events.length);
  if (shouldFollowSubpages && scrapeUrl && options.followSubpages !== false) {
    const subPageEvents = await followEventLinks(html, scrapeUrl, defaultCategories, context);
    events.push(...subPageEvents);
  }

  if (scrapeUrl && options.followSubpages !== false) {
    const paged = await followPagination(html, scrapeUrl, defaultCategories, context);
    events.push(...paged);
  }

  return dedupeListedEvents(events);
}

/** Discover event sub-page links and scrape each one */
async function followEventLinks(
  indexHtml: string,
  scrapeUrl: string,
  defaultCategories: string[],
  context?: VenueFetchContext
): Promise<ScrapedEvent[]> {
  const events: ScrapedEvent[] = [];
  const ctx = context || createVenueFetchContext(scrapeUrl);
  ctx.markVisited(scrapeUrl);

  try {
    const baseUrl = new URL(scrapeUrl);
    const baseDomain = baseUrl.origin;

    // Find all internal links that look like event pages
    const linkRegex = /<a[^>]*href=["']([^"']+)["'][^>]*>/gi;
    const eventUrlPatterns = [
      /\/events?\//i,      // /event/something or /events/something
      /\/calendar\//i,     // /calendar/event-name
      /\/program\//i,      // /program/something
      /\/activity\//i,     // /activity/something
      /\/show\//i,         // /show/something
      /\/featured-events\//i,
      /\/special-events\//i,
      /\/recreation-parks\//i,
    ];

    const eventUrls: string[] = [];

    let linkMatch;
    while ((linkMatch = linkRegex.exec(indexHtml)) !== null) {
      let href = linkMatch[1];

      // Skip anchors, javascript, mailto, tel
      if (href.startsWith("#") || href.startsWith("javascript:") ||
          href.startsWith("mailto:") || href.startsWith("tel:")) continue;

      // Resolve relative URLs
      if (href.startsWith("/")) href = baseDomain + href;
      else if (!href.startsWith("http")) continue;

      // Must be same domain
      try {
        const url = new URL(href);
        if (url.origin !== baseDomain) continue;

        // Must match event URL pattern
        if (!eventUrlPatterns.some(p => p.test(url.pathname))) continue;

        const normalized = normalizeCrawlUrl(url.toString());
        // Skip the venue page itself and any URL already fetched this venue.
        if (normalized === normalizeCrawlUrl(scrapeUrl) || ctx.hasVisited(normalized)) continue;

        ctx.markVisited(normalized);
        eventUrls.push(normalized);
      } catch { continue; }
    }

    eventUrls.sort((a, b) => eventLinkPriority(b) - eventLinkPriority(a));

    if (eventUrls.length === 0) return events;

    const remainingBudget = Math.max(0, HTML_FETCH_BUDGET - ctx.htmlFetchCount);
    const fetchLimit = Math.min(HTML_SUBPAGE_LIMIT, remainingBudget, eventUrls.length);
    console.log(`  [HTML] Found ${eventUrls.length} event sub-page links, fetching up to ${fetchLimit}...`);

    const toFetch = eventUrls.slice(0, fetchLimit);
    for (const url of toFetch) {
      if (ctx.aborted || !ctx.canFetchHtmlPage()) {
        console.log(`  [HTML] Stopping sub-page crawl (budget ${ctx.htmlFetchCount}/${HTML_FETCH_BUDGET})`);
        break;
      }

      try {
        ctx.noteHtmlFetch();
        const resp = await ctx.fetchUrl(url);
        if (!resp.ok) continue;

        const subHtml = resp.text;
        const currentYear = currentYearInNewYork();

        // Extract event data from the sub-page
        // Try JSON-LD first (many CMS embed structured data on event pages)
        const jsonLdEvents = parseJsonLdEvents(subHtml, defaultCategories, url);
        if (jsonLdEvents.length > 0) {
          events.push(...jsonLdEvents);
          console.log(`  [HTML] Sub-page JSON-LD: "${jsonLdEvents[0].name}" (${url})`);
          continue;
        }

        // Fall back to heading-based extraction. Do not follow more sub-pages.
        const subEvents = await parseHtmlForEvents(subHtml, defaultCategories, url, ctx, {
          followSubpages: false,
        });
        if (subEvents.length > 0) {
          for (const e of subEvents) {
            e.source_url = url;
          }
          events.push(...subEvents);
          console.log(`  [HTML] Sub-page headings: found ${subEvents.length} events (${url})`);
          continue;
        }

        // Last resort: try OG/meta tags for event info
        const metaEvent = extractFromMetaTags(subHtml, url, currentYear, defaultCategories);
        if (metaEvent) {
          events.push(metaEvent);
          console.log(`  [HTML] Sub-page meta: "${metaEvent.name}" (${url})`);
        }

        // Polite delay
        await new Promise(r => setTimeout(r, 500));
      } catch { continue; }
    }

    console.log(`  [HTML] Link-following found ${events.length} total events from ${toFetch.length} sub-pages`);
  } catch { /* URL parsing error */ }

  return events;
}

async function followPagination(
  html: string,
  scrapeUrl: string,
  defaultCategories: string[],
  context?: VenueFetchContext
): Promise<ScrapedEvent[]> {
  const ctx = context || createVenueFetchContext(scrapeUrl);
  const events: ScrapedEvent[] = [];
  const nextUrls = findPaginationUrls(html, scrapeUrl).slice(0, 8);

  for (const url of nextUrls) {
    if (ctx.aborted || !ctx.canFetchHtmlPage() || ctx.hasVisited(url)) continue;
    ctx.noteHtmlFetch();
    const resp = await ctx.fetchUrl(url);
    if (!resp.ok) continue;
    const pageEvents = await parseHtmlForEvents(resp.text, defaultCategories, url, ctx, {
      followSubpages: false,
    });
    events.push(...pageEvents);
  }

  return events;
}

function findPaginationUrls(html: string, scrapeUrl: string): string[] {
  const urls: string[] = [];
  const linkRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const href = match[1];
    if (!/(?:[?&]page=\d+|\/page\/\d+|paged=\d+)/i.test(href) && !/rel=["']next["']/i.test(match[0])) {
      continue;
    }
    const resolved = resolveUrl(href, scrapeUrl);
    if (resolved && !urls.includes(resolved)) urls.push(resolved);
  }
  const nextRel = html.match(/<link[^>]*rel=["']next["'][^>]*href=["']([^"']+)["']/i);
  if (nextRel) {
    const resolved = resolveUrl(nextRel[1], scrapeUrl);
    if (resolved && !urls.includes(resolved)) urls.push(resolved);
  }
  return urls;
}

function eventLinkPriority(url: string): number {
  if (/\/featured-events\//i.test(url) || /\/special-events\//i.test(url)) return 3;
  if (/\/events?\//i.test(url)) return 2;
  return 1;
}

function countEventLinks(html: string, scrapeUrl?: string): number {
  if (!scrapeUrl) return 0;
  try {
    const origin = new URL(scrapeUrl).origin;
    const linkRegex = /<a[^>]*href=["']([^"']+)["'][^>]*>/gi;
    let count = 0;
    let match: RegExpExecArray | null;
    while ((match = linkRegex.exec(html)) !== null) {
      const resolved = resolveUrl(match[1], scrapeUrl);
      if (!resolved || !resolved.startsWith(origin)) continue;
      if (/\/(events?|featured-events|special-events|calendar|program|activity|show)\//i.test(resolved)) {
        count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

function dedupeListedEvents(events: ScrapedEvent[]): ScrapedEvent[] {
  const seen = new Set<string>();
  const unique: ScrapedEvent[] = [];
  for (const event of events) {
    const key = `${event.name.toLowerCase()}::${event.start_date}::${event.start_time || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(event);
  }
  return unique;
}

/** Extract event info from OG/meta tags as last resort */
function extractFromMetaTags(
  html: string, url: string, currentYear: number, defaultCategories: string[]
): ScrapedEvent | null {
  const ogTitle = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const ogDesc = html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const ogImage = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];

  if (!ogTitle || ogTitle.length < 5) return null;

  // Try to extract a date from the description
  const dateInfo = extractDate(ogDesc || "", currentYear);
  if (!dateInfo) return null;

  const costInfo = extractCost(ogDesc || "");

  return {
    name: ogTitle.slice(0, 200),
    description: ogDesc?.slice(0, 500) || null,
    start_date: dateInfo.start_date,
    end_date: dateInfo.end_date,
    start_time: null,
    end_time: null,
    cost: costInfo?.cost || null,
    cost_min: costInfo?.cost_min ?? null,
    cost_max: costInfo?.cost_max ?? null,
    is_free: costInfo?.is_free || false,
    pricing_notes: costInfo?.pricing_notes ?? null,
    age_range_min: null,
    age_range_max: null,
    event_type: classifyEventType(ogTitle, ogDesc || "", dateInfo.start_date, dateInfo.end_date),
    categories: [...defaultCategories],
    source_url: url,
    image_url: ogImage || null,
  };
}

type TimeElement = { datetime: string; date: string | null; time: string | null };

/** Extract all <time datetime="..."> elements from HTML */
function extractTimeElements(html: string): TimeElement[] {
  const results: TimeElement[] = [];
  const regex = /<time[^>]*datetime=["']([^"']+)["']/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const dt = match[1];
    const parsed = parseIsoEventDateTime(dt);

    results.push({
      datetime: dt,
      date: parsed?.date || null,
      time: parsed?.time || null,
    });
  }
  return results;
}

type HtmlSection = { heading: string; html: string; text: string; position: number };

/** Split HTML into sections by heading tags (h1-h3 only — h4 is absorbed into sections) */
function extractHtmlSections(html: string): HtmlSection[] {
  const sections: HtmlSection[] = [];
  const headingRegex = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  const headings: { text: string; index: number }[] = [];

  let match;
  while ((match = headingRegex.exec(html)) !== null) {
    headings.push({ text: stripHtml(match[1]).trim(), index: match.index });
  }

  for (let i = 0; i < headings.length; i++) {
    const start = headings[i].index;
    const end = i + 1 < headings.length ? headings[i + 1].index : html.length;
    const sectionHtml = html.slice(start, Math.min(end, start + 3000)); // Cap at 3000 chars
    const sectionText = stripHtml(sectionHtml);

    if (headings[i].text.length > 3 && headings[i].text.length < 200) {
      sections.push({
        heading: headings[i].text,
        html: sectionHtml,
        text: sectionText,
        position: start,
      });
    }
  }

  return sections;
}

/** Find a <time> element date near a section heading */
function findNearbyDate(
  section: HtmlSection,
  timeElements: TimeElement[],
  currentYear: number
): { start_date: string; end_date: string | null } | null {
  // Check if any <time> element appears within the section's HTML
  for (const te of timeElements) {
    if (te.date && section.html.includes(te.datetime)) {
      return { start_date: te.date, end_date: null };
    }
  }

  // Fall back to text-based date extraction
  return extractDate(section.text, currentYear);
}

/** Resolve URLs — handle relative paths, skip data/javascript URLs */
function resolveUrl(url: string, baseUrl?: string): string | null {
  if (!baseUrl) {
    if (url.startsWith("data:") || url.startsWith("javascript:") || url.startsWith("#")) return null;
    return url;
  }
  return resolveAgainstBase(url, baseUrl);
}
