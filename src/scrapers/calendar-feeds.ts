/**
 * Structured calendar feeds that HTML parsers miss:
 * NPS event calendars, EventCalendarApp widgets, and similar public JSON.
 */

import type { ScrapedEvent } from "./base-scraper";
import { classifyEventType, extractAge, extractCost, stripHtml } from "./parse-utils";
import { scrapeDateWindow } from "./scrape-window";
import { formatYmdInTimeZone, parseIsoEventDateTime } from "./timezone";

export type FeedFetch = (url: string, accept?: string) => Promise<{
  ok: boolean;
  text: string;
  error: string | null;
}>;

export function npsParkCodeFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.endsWith("nps.gov")) return null;
    const code = parsed.pathname.split("/").filter(Boolean)[0];
    return code && /^[a-z0-9]{4}$/i.test(code) ? code.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function parseNpsCalendarPayload(
  payload: unknown,
  defaultCategories: string[]
): ScrapedEvent[] {
  if (!payload || typeof payload !== "object") return [];
  const rows = Array.isArray((payload as { data?: unknown }).data)
    ? ((payload as { data: unknown[] }).data)
    : [];
  const events: ScrapedEvent[] = [];

  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const name = stripHtml(String(item.title || "")).trim();
    const start = String(item.dateStart || item.date || "").slice(0, 10);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(start)) continue;
    const endRaw = String(item.dateEnd || "").slice(0, 10);
    const end = /^\d{4}-\d{2}-\d{2}$/.test(endRaw) && endRaw !== start ? endRaw : null;
    const description = item.description ? stripHtml(String(item.description)).slice(0, 300) : null;
    const time = typeof item.timeStart === "string" ? item.timeStart : null;
    events.push({
      name,
      description,
      start_date: start,
      end_date: end,
      start_time: time,
      end_time: typeof item.timeEnd === "string" ? item.timeEnd : null,
      cost: null,
      cost_min: null,
      cost_max: null,
      is_free: /free/i.test(String(item.feeInfo || "")),
      pricing_notes: item.feeInfo ? String(item.feeInfo).slice(0, 200) : null,
      ...extractAge(`${name} ${description || ""}`),
      event_type: classifyEventType(name, description, start, end),
      categories: [...defaultCategories],
      source_url: item.eventId
        ? `https://www.nps.gov/planyourvisit/event-details.htm?id=${encodeURIComponent(String(item.eventId))}`
        : null,
      image_url: null,
    });
  }

  return events;
}

export async function fetchNpsCalendarEvents(
  parkCode: string,
  defaultCategories: string[],
  fetchFeed: FeedFetch
): Promise<ScrapedEvent[]> {
  const window = scrapeDateWindow();
  const events: ScrapedEvent[] = [];
  for (let page = 1; page <= 8; page++) {
    const url =
      "https://home.nps.gov/common/components/nps/eventcalendar/EventCalendarService.cfc" +
      `?method=getEvents&parkCode=${encodeURIComponent(parkCode)}` +
      `&dateStart=${window.start}&dateEnd=${window.end}` +
      `&expandRecurring=true&pageSize=50&pageNumber=${page}`;
    const response = await fetchFeed(url, "application/json");
    if (!response.ok) break;
    let payload: unknown;
    try {
      payload = JSON.parse(response.text);
    } catch {
      break;
    }
    const parsed = parseNpsCalendarPayload(payload, defaultCategories);
    events.push(...parsed);
    const total = Number((payload as { total?: unknown }).total || 0);
    if (parsed.length === 0 || events.length >= total) break;
  }
  return events;
}

export function discoverEventCalendarApp(html: string): { calendarId: string; widgetUuid: string } | null {
  const idMatch = html.match(/eventCalId\s*=\s*(\d+)/i);
  const uuidMatch =
    html.match(/data-widgetuuid=["']([0-9a-f-]{36})["']/i) ||
    html.match(/eventCalendarAppUtilities\.init\(["']([0-9a-f-]{36})["']\)/i);
  if (!idMatch || !uuidMatch) return null;
  return { calendarId: idMatch[1], widgetUuid: uuidMatch[1] };
}

export function parseEventCalendarAppPayload(
  payload: unknown,
  defaultCategories: string[],
  pageUrl?: string
): { events: ScrapedEvent[]; nextPage: string | null } {
  if (!payload || typeof payload !== "object") return { events: [], nextPage: null };
  const obj = payload as { events?: unknown; pages?: { nextPage?: unknown } };
  const rows = Array.isArray(obj.events) ? obj.events : [];
  const events: ScrapedEvent[] = [];

  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const name = stripHtml(String(item.summary || item.title || "")).trim();
    if (!name) continue;
    const start = unixToNy(item.utcStartTime);
    if (!start) continue;
    const end = unixToNy(item.utcEndTime);
    const description = item.shortDescription
      ? stripHtml(String(item.shortDescription)).slice(0, 300)
      : item.description
        ? stripHtml(String(item.description)).slice(0, 300)
        : null;
    const costInfo = extractCost(`${name} ${description || ""}`);
    events.push({
      name,
      description,
      start_date: start.date,
      end_date: end && end.date !== start.date ? end.date : null,
      start_time: item.isAllDayEvent ? null : start.time,
      end_time: item.isAllDayEvent ? null : end?.time || null,
      cost: costInfo?.cost || null,
      cost_min: costInfo?.cost_min ?? null,
      cost_max: costInfo?.cost_max ?? null,
      is_free: costInfo?.is_free || false,
      pricing_notes: costInfo?.pricing_notes ?? null,
      ...extractAge(`${name} ${description || ""}`),
      event_type: classifyEventType(name, description, start.date, end?.date ?? null),
      categories: [...defaultCategories],
      source_url: typeof item.url === "string" ? item.url : pageUrl || null,
      image_url: typeof item.image === "string" ? item.image : null,
    });
  }

  const nextPage = typeof obj.pages?.nextPage === "string" && obj.pages.nextPage ? obj.pages.nextPage : null;
  return { events, nextPage };
}

export async function fetchEventCalendarAppEvents(
  calendarId: string,
  widgetUuid: string,
  defaultCategories: string[],
  fetchFeed: FeedFetch,
  pageUrl?: string
): Promise<ScrapedEvent[]> {
  const events: ScrapedEvent[] = [];
  let nextUrl: string | null =
    `https://api.eventcalendarapp.com/events?id=${encodeURIComponent(calendarId)}` +
    `&widgetUuid=${encodeURIComponent(widgetUuid)}`;

  for (let page = 1; page <= 25 && nextUrl; page++) {
    const response = await fetchFeed(nextUrl, "application/json");
    if (!response.ok) break;
    let payload: unknown;
    try {
      payload = JSON.parse(response.text);
    } catch {
      break;
    }
    const parsed = parseEventCalendarAppPayload(payload, defaultCategories, pageUrl);
    events.push(...parsed.events);
    nextUrl = parsed.nextPage;
    if (parsed.events.length === 0) break;
  }

  return events;
}

function unixToNy(value: unknown): { date: string; time: string | null } | null {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const instant = new Date(seconds * 1000);
  if (Number.isNaN(instant.getTime())) return null;
  const iso = parseIsoEventDateTime(instant.toISOString());
  if (iso) return iso;
  return { date: formatYmdInTimeZone(instant), time: null };
}
