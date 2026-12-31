/**
 * WordPress Events Calendar (Tribe) REST API strategy.
 * Free, structured, and available on many municipal / museum WordPress sites.
 */

import type { ScrapedEvent, VenueConfig } from "../base-scraper";
import type { VenueFetchContext } from "../fetch-context";
import { createVenueFetchContext } from "../fetch-context";
import { resolveUrl } from "../feed-discovery";
import { classifyEventType, extractAge, extractCost, stripHtml } from "../parse-utils";
import { parseLocalSqlDateTime } from "../timezone";
import { scrapeDateWindow } from "../scrape-window";
import { tribeEventBelongsToVenue } from "../tribe-venue-filter";
import type { ScrapeStrategy, StrategyResult } from "./types";

const PER_PAGE = 50;
const MAX_PAGES = 8;

export const tribeStrategy: ScrapeStrategy = {
  name: "tribe",
  canAttempt: () => true,

  async scrape(config, context): Promise<StrategyResult> {
    try {
      const ctx = context || createVenueFetchContext(config.scrape_url);
      const endpoints = tribeEndpointCandidates(config);
      let lastError: string | null = null;

      for (const endpoint of endpoints) {
        const result = await fetchTribeEvents(endpoint, config, ctx);
        if (result.events.length > 0) return result;
        if (result.error) lastError = result.error;
      }

      return { events: [], error: lastError };
    } catch (err) {
      return { events: [], error: err instanceof Error ? err.message : String(err) };
    }
  },
};

export function tribeEndpointCandidates(config: VenueConfig): string[] {
  const urls = [config.scrape_url, config.website || ""].filter(Boolean);
  const endpoints: string[] = [];

  for (const raw of urls) {
    try {
      const url = new URL(raw);
      const originEndpoint = `${url.origin}/wp-json/tribe/events/v1/events`;
      if (!endpoints.includes(originEndpoint)) endpoints.push(originEndpoint);

      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length > 0) {
        const nested = `${url.origin}/${parts[0]}/wp-json/tribe/events/v1/events`;
        if (!endpoints.includes(nested)) endpoints.push(nested);
      }
    } catch {
      // Ignore invalid URLs
    }
  }

  return endpoints;
}

export function buildTribeQueryUrl(endpoint: string, startDate: string, endDate: string, page = 1): string {
  const url = new URL(endpoint);
  url.searchParams.set("start_date", startDate);
  url.searchParams.set("end_date", endDate);
  url.searchParams.set("per_page", String(PER_PAGE));
  url.searchParams.set("page", String(page));
  url.searchParams.set("status", "publish");
  return url.toString();
}

async function fetchTribeEvents(
  endpoint: string,
  config: VenueConfig,
  ctx: VenueFetchContext
): Promise<StrategyResult> {
  const window = scrapeDateWindow();
  const startDate = window.start;
  const endDate = window.end;
  const events: ScrapedEvent[] = [];
  let page = 1;
  let nextUrl: string | null = buildTribeQueryUrl(endpoint, startDate, endDate, page);

  while (nextUrl && page <= MAX_PAGES) {
    const response = await ctx.fetchUrl(nextUrl, "application/json");
    if (!response.ok) {
      return { events: [], error: page === 1 ? response.error : null };
    }

    let payload: unknown;
    try {
      payload = JSON.parse(response.text);
    } catch {
      return { events: [], error: null };
    }

    const parsed = parseTribePayload(payload, config.default_categories, config.scrape_url, config);
    events.push(...parsed.events);

    nextUrl = parsed.nextRestUrl;
    page += 1;
    if (parsed.events.length === 0) break;
  }

  return { events, error: null };
}

export function parseTribePayload(
  payload: unknown,
  defaultCategories: string[],
  pageUrl?: string,
  venue?: { venue_name: string; scrape_url: string }
): { events: ScrapedEvent[]; nextRestUrl: string | null } {
  if (!payload || typeof payload !== "object") {
    return { events: [], nextRestUrl: null };
  }

  const obj = payload as Record<string, unknown>;
  const rawEvents = Array.isArray(obj.events) ? obj.events : [];
  const events: ScrapedEvent[] = [];

  for (const raw of rawEvents) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (venue && !tribeEventBelongsToVenue(item, venue)) continue;
    const mapped = mapTribeEvent(item, defaultCategories, pageUrl);
    if (mapped) events.push(mapped);
  }

  const nextRestUrl = typeof obj.next_rest_url === "string" && obj.next_rest_url ? obj.next_rest_url : null;
  return { events, nextRestUrl };
}

export function mapTribeEvent(
  item: Record<string, unknown>,
  defaultCategories: string[],
  pageUrl?: string
): ScrapedEvent | null {
  const name = stripHtml(String(item.title || "")).trim();
  if (!name) return null;

  const start = parseLocalSqlDateTime(String(item.start_date || ""));
  if (!start) return null;
  const end = item.end_date ? parseLocalSqlDateTime(String(item.end_date)) : null;

  const descriptionRaw = item.description || item.excerpt || "";
  const description = descriptionRaw ? stripHtml(String(descriptionRaw)).slice(0, 300) : null;

  const costText = String(item.cost || "").trim();
  const costInfo = costText ? extractCost(costText) : extractCost(`${name} ${description || ""}`);
  const costDetails = item.cost_details as { values?: unknown[] } | undefined;
  let costMin = costInfo?.cost_min ?? null;
  let costMax = costInfo?.cost_max ?? null;
  if (costMin === null && Array.isArray(costDetails?.values)) {
    const prices = costDetails!.values!.map((v) => Number(v)).filter((n) => !Number.isNaN(n));
    if (prices.length > 0) {
      costMin = Math.min(...prices);
      costMax = Math.max(...prices);
    }
  }

  const imageUrl = tribeImageUrl(item.image, pageUrl);
  const sourceUrl = item.url
    ? resolveUrl(String(item.url), pageUrl || String(item.url))
    : item.website
      ? resolveUrl(String(item.website), pageUrl || String(item.website))
      : null;

  return {
    name,
    description,
    start_date: start.date,
    end_date: end && end.date !== start.date ? end.date : null,
    start_time: item.all_day ? null : start.time,
    end_time: item.all_day ? null : end?.time || null,
    cost: costInfo?.cost || (costText || null),
    cost_min: costMin,
    cost_max: costMax,
    is_free: costInfo?.is_free || costText.toLowerCase() === "free" || costMin === 0,
    pricing_notes: costInfo?.pricing_notes ?? null,
    ...extractAge(`${name} ${description || ""}`),
    event_type: classifyEventType(name, description, start.date, end?.date ?? null),
    categories: [...defaultCategories],
    source_url: sourceUrl,
    image_url: imageUrl,
  };
}

function tribeImageUrl(image: unknown, pageUrl?: string): string | null {
  if (!image || image === false) return null;
  if (typeof image === "string") return resolveUrl(image, pageUrl || image);
  if (typeof image === "object" && image && "url" in image) {
    const url = String((image as Record<string, unknown>).url || "");
    return url ? resolveUrl(url, pageUrl || url) : null;
  }
  return null;
}
