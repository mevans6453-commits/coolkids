/**
 * JSON-LD Strategy — extracts Schema.org Event objects from page HTML.
 * Most reliable when present. Uses the shared venue page fetch when available.
 */

import type { ScrapedEvent } from "../base-scraper";
import type { VenueFetchContext } from "../fetch-context";
import { createVenueFetchContext } from "../fetch-context";
import { resolveUrl } from "../feed-discovery";
import { extractAge, classifyEventType, stripHtml } from "../parse-utils";
import { parseIsoEventDateTime } from "../timezone";
import type { ScrapeStrategy, StrategyResult } from "./types";

const EVENT_TYPES = new Set([
  "Event",
  "EventSeries",
  "BusinessEvent",
  "ChildrensEvent",
  "ComedyEvent",
  "CourseInstance",
  "DanceEvent",
  "EducationEvent",
  "ExhibitionEvent",
  "Festival",
  "FoodEvent",
  "Hackathon",
  "LiteraryEvent",
  "MusicEvent",
  "PublicationEvent",
  "SaleEvent",
  "ScreeningEvent",
  "SocialEvent",
  "SportsEvent",
  "TheaterEvent",
  "VisualArtsEvent",
]);

export const jsonldStrategy: ScrapeStrategy = {
  name: "jsonld",

  canAttempt: () => true,

  async scrape(config, context): Promise<StrategyResult> {
    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      const page = await ctx.getPage();
      if (!page.ok) {
        return { events: [], error: page.error || `HTTP ${page.status}` };
      }

      const events = parseJsonLdEvents(page.text, config.default_categories, page.url || config.scrape_url);
      return { events, error: null };
    } catch (err) {
      return { events: [], error: err instanceof Error ? err.message : String(err) };
    }
  },
};

export function parseJsonLdEvents(
  html: string,
  defaultCategories: string[],
  pageUrl?: string
): ScrapedEvent[] {
  const jsonldBlocks: string[] = [];
  const regex = /<script\s+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    jsonldBlocks.push(match[1].trim());
  }

  const events: ScrapedEvent[] = [];
  for (const block of jsonldBlocks) {
    try {
      const data = JSON.parse(block);
      const items = extractEvents(data);
      for (const item of items) {
        const event = mapSchemaOrgEvent(item, defaultCategories, pageUrl);
        if (event) events.push(event);
      }
    } catch {
      // Invalid JSON — skip this block
    }
  }
  return events;
}

/** Recursively find Event / EventSeries objects in a JSON-LD structure. */
export function extractEvents(data: unknown): Record<string, unknown>[] {
  const results: Record<string, unknown>[] = [];
  walk(data, results, new Set());
  return results;
}

function walk(data: unknown, results: Record<string, unknown>[], seen: Set<unknown>): void {
  if (!data || typeof data !== "object") return;
  if (seen.has(data)) return;
  seen.add(data);

  if (Array.isArray(data)) {
    for (const item of data) walk(item, results, seen);
    return;
  }

  const obj = data as Record<string, unknown>;
  if (isEventType(obj["@type"])) {
    results.push(obj);
  }

  if (obj["@graph"]) walk(obj["@graph"], results, seen);
  if (obj.subEvent) walk(obj.subEvent, results, seen);
  if (obj.event) walk(obj.event, results, seen);
  if (obj.events) walk(obj.events, results, seen);
  if (obj.itemListElement) walk(obj.itemListElement, results, seen);
  if (obj.item) walk(obj.item, results, seen);

  for (const [key, value] of Object.entries(obj)) {
    if (key.startsWith("@") || key === "subEvent" || key === "event" || key === "events" || key === "itemListElement" || key === "item") {
      continue;
    }
    if (value && typeof value === "object") walk(value, results, seen);
  }
}

function isEventType(type: unknown): boolean {
  if (typeof type === "string") return EVENT_TYPES.has(type);
  if (Array.isArray(type)) return type.some((entry) => typeof entry === "string" && EVENT_TYPES.has(entry));
  return false;
}

export function mapSchemaOrgEvent(
  item: Record<string, unknown>,
  defaultCategories: string[],
  pageUrl?: string
): ScrapedEvent | null {
  const name = String(item.name || "").trim();
  if (!name) return null;

  const start = parseIsoEventDateTime(String(item.startDate || ""));
  if (!start) return null;
  const end = item.endDate ? parseIsoEventDateTime(String(item.endDate)) : null;

  let cost: string | null = null;
  let costMin: number | null = null;
  let costMax: number | null = null;
  let isFree = false;

  if (item.isAccessibleForFree === true || item.isAccessibleForFree === "true") {
    isFree = true;
    cost = "Free";
  }

  const offers = collectOffers(item.offers);
  for (const offer of offers) {
    if (offer.price !== undefined && offer.price !== null && offer.price !== "") {
      const price = Number(String(offer.price).replace(/[^0-9.]/g, ""));
      if (!Number.isNaN(price)) {
        costMin = costMin === null ? price : Math.min(costMin, price);
        costMax = costMax === null ? price : Math.max(costMax, price);
      }
    }
    if (offer.lowPrice !== undefined) {
      const low = Number(offer.lowPrice);
      if (!Number.isNaN(low)) costMin = costMin === null ? low : Math.min(costMin, low);
    }
    if (offer.highPrice !== undefined) {
      const high = Number(offer.highPrice);
      if (!Number.isNaN(high)) costMax = costMax === null ? high : Math.max(costMax, high);
    }
  }
  if (costMin !== null && costMax !== null && !isFree) {
    cost = costMin === costMax ? `$${costMin}` : `$${costMin}-$${costMax}`;
    isFree = costMin === 0 && costMax === 0;
  } else if (costMin === 0 && !cost) {
    isFree = true;
    cost = "Free";
  }

  const description = item.description ? stripHtml(String(item.description)).slice(0, 300) : null;
  const imageUrl = resolveImage(item.image, pageUrl);
  const sourceUrl = item.url ? resolveUrl(String(item.url), pageUrl || String(item.url)) : null;

  return {
    name,
    description,
    start_date: start.date,
    end_date: end && end.date !== start.date ? end.date : null,
    start_time: start.time,
    end_time: end?.time || null,
    cost,
    cost_min: costMin,
    cost_max: costMax,
    is_free: isFree,
    pricing_notes: null,
    ...extractAge(`${name} ${description || ""}`),
    event_type: classifyEventType(name, description, start.date, end?.date ?? null),
    categories: [...defaultCategories],
    source_url: sourceUrl,
    image_url: imageUrl,
  };
}

function collectOffers(offers: unknown): Record<string, unknown>[] {
  if (!offers) return [];
  if (Array.isArray(offers)) return offers.flatMap((offer) => collectOffers(offer));
  if (typeof offers === "object") {
    const obj = offers as Record<string, unknown>;
    const nested = obj.offers ? collectOffers(obj.offers) : [];
    return [obj, ...nested];
  }
  return [];
}

function resolveImage(image: unknown, pageUrl?: string): string | null {
  if (!image) return null;
  if (typeof image === "string") return pageUrl ? resolveUrl(image, pageUrl) : image;
  if (Array.isArray(image) && image.length > 0) return resolveImage(image[0], pageUrl);
  if (typeof image === "object" && image && "url" in image) {
    return resolveImage((image as Record<string, unknown>).url, pageUrl);
  }
  return null;
}

export type { VenueFetchContext };
