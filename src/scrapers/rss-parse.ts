/**
 * RSS 2.0 / Atom / LibCal feed parser.
 */

import type { ScrapedEvent } from "./base-scraper";
import {
  classifyEventType,
  extractAge,
  extractCost,
  extractDate,
  extractTime,
  stripHtml,
} from "./parse-utils";
import { currentYearInNewYork, formatClockTime, isDateInWindow } from "./timezone";

export function parseRssFeed(
  xml: string,
  defaultCategories: string[],
  window?: { start: string; end: string }
): ScrapedEvent[] {
  const events: ScrapedEvent[] = [];
  const currentYear = currentYearInNewYork();

  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null) {
    const event = parseRssItem(match[1], defaultCategories, currentYear);
    if (event) events.push(event);
  }

  if (events.length === 0) {
    const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
    while ((match = entryRegex.exec(xml)) !== null) {
      const event = parseAtomEntry(match[1], defaultCategories, currentYear);
      if (event) events.push(event);
    }
  }

  if (!window) return events;
  return events.filter((event) => isDateInWindow(event.start_date, window.start, window.end) || Boolean(event.end_date && event.end_date >= window.start && event.start_date <= window.end));
}

export function looksLikeFeedXml(text: string): boolean {
  return /<rss[\s>]|<feed[\s>]|<channel[\s>]/i.test(text);
}

function parseRssItem(item: string, defaultCategories: string[], currentYear: number): ScrapedEvent | null {
  const title = decodeXml(getXmlTag(item, "title"));
  if (!title) return null;

  const libcalDate = getXmlTag(item, "libcal:date");
  const libcalStart = getXmlTag(item, "libcal:start");
  const libcalEnd = getXmlTag(item, "libcal:end");
  const description = decodeXml(
    getXmlTag(item, "libcal:description") || getXmlTag(item, "description") || getXmlTag(item, "content:encoded") || ""
  );
  const link = decodeXml(getXmlTag(item, "link") || getXmlTag(item, "guid"));
  const image = getXmlTag(item, "libcal:feat_image") || enclosureUrl(item);
  const plainText = stripHtml(description || "");

  const dateInfo = libcalDate
    ? { start_date: libcalDate, end_date: null }
    : extractDate(plainText, currentYear) || extractDate(title, currentYear);
  if (!dateInfo) return null;

  const timeInfo = libcalStart
    ? { start_time: clockFromHms(libcalStart), end_time: libcalEnd ? clockFromHms(libcalEnd) : null }
    : extractTime(plainText);
  const costInfo = extractCost(plainText);

  return buildEvent({
    title,
    description: plainText,
    dateInfo,
    timeInfo,
    costInfo,
    defaultCategories,
    link,
    image,
  });
}

function parseAtomEntry(entry: string, defaultCategories: string[], currentYear: number): ScrapedEvent | null {
  const title = decodeXml(getXmlTag(entry, "title"));
  if (!title) return null;

  const summary = decodeXml(getXmlTag(entry, "summary") || getXmlTag(entry, "content") || "");
  const linkMatch = entry.match(/<link[^>]*href=["']([^"']+)["']/i);
  const link = linkMatch ? linkMatch[1] : decodeXml(getXmlTag(entry, "id"));
  const plainText = stripHtml(summary || "");

  const dateInfo = extractDate(plainText, currentYear) || extractDate(title, currentYear);
  if (!dateInfo) return null;

  const timeInfo = extractTime(plainText);
  const costInfo = extractCost(plainText);

  return buildEvent({
    title,
    description: plainText,
    dateInfo,
    timeInfo,
    costInfo,
    defaultCategories,
    link,
    image: null,
  });
}

function buildEvent(input: {
  title: string;
  description: string;
  dateInfo: { start_date: string; end_date: string | null };
  timeInfo: { start_time: string | null; end_time: string | null } | null;
  costInfo: ReturnType<typeof extractCost>;
  defaultCategories: string[];
  link: string | null;
  image: string | null;
}): ScrapedEvent {
  const name = stripHtml(input.title).slice(0, 200);
  const description = input.description.slice(0, 300) || null;
  return {
    name,
    description,
    start_date: input.dateInfo.start_date,
    end_date: input.dateInfo.end_date,
    start_time: input.timeInfo?.start_time || null,
    end_time: input.timeInfo?.end_time || null,
    cost: input.costInfo?.cost || null,
    cost_min: input.costInfo?.cost_min ?? null,
    cost_max: input.costInfo?.cost_max ?? null,
    is_free: input.costInfo?.is_free || false,
    pricing_notes: input.costInfo?.pricing_notes ?? null,
    ...extractAge(`${name} ${description || ""}`),
    event_type: classifyEventType(name, description, input.dateInfo.start_date, input.dateInfo.end_date),
    categories: [...input.defaultCategories],
    source_url: input.link || null,
    image_url: input.image || null,
  };
}

function clockFromHms(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return extractTime(value)?.start_time || null;
  return formatClockTime(Number(match[1]), Number(match[2]));
}

function enclosureUrl(item: string): string | null {
  const match = item.match(/<enclosure[^>]*url=["']([^"']+)["']/i);
  return match ? match[1] : null;
}

function getXmlTag(xml: string, tag: string): string | null {
  const cdataRegex = new RegExp(`<${tag}[^>]*>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>`, "i");
  const cdataMatch = xml.match(cdataRegex);
  if (cdataMatch) return cdataMatch[1].trim();

  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i");
  const match = xml.match(regex);
  return match ? match[1].trim() : null;
}

function decodeXml(value: string | null): string | null {
  if (!value) return null;
  let decoded = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  for (let i = 0; i < 2; i++) {
    decoded = decoded
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
      .replace(/&amp;/g, "&");
  }
  return decoded.trim();
}
