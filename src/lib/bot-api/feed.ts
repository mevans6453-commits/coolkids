import type { Event, Venue } from "@/lib/types";
import { listingEventPath } from "@/lib/event-slug";
import { decodeHtmlEntities } from "@/lib/html-utils";
import { absoluteUrl } from "@/lib/site";
import { isGrownUpEvent, isPublicEvent } from "@/lib/event-visibility";
import { isLiveMusicEvent } from "@/lib/grown-ups";
import { todayInNewYork } from "@/scrapers/timezone";
import {
  BOT_FEED_DEFAULT_LIMIT,
  BOT_FEED_MAX_LIMIT,
  BOT_FEED_MAX_PAGE,
} from "./constants";
import {
  escapeIlike,
  isIsoDate,
  isUuid,
  parseBooleanFlag,
  parsePositiveInt,
} from "./sanitize";

export type BotFeedAudience = "kids" | "grown-ups";

export type BotFeedFilters = {
  from: string;
  to: string | null;
  city: string | null;
  venue: string | null;
  keyword: string | null;
  free: boolean;
  includeHours: boolean;
  audience: BotFeedAudience;
  category?: string | null;
  page: number;
  limit: number;
};

export type BotFeedEvent = {
  id: string;
  name: string;
  description: string | null;
  start_date: string;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  cost: string | null;
  cost_min: number | null;
  cost_max: number | null;
  is_free: boolean;
  pricing_notes: string | null;
  age_range_min: number | null;
  age_range_max: number | null;
  categories: string[];
  event_type: "event" | "hours" | "not_for_kids";
  source_url: string | null;
  image_url: string | null;
  url: string;
  venue: {
    id: string;
    name: string;
    address: string | null;
    city: string;
    county: string;
    state: string;
    zip: string | null;
    website: string | null;
  } | null;
};

type FeedEventRow = Event & { venue?: Venue | Venue[] | null };

export function parseBotFeedFilters(
  searchParams: URLSearchParams,
  today: string = todayInNewYork()
): { ok: true; filters: BotFeedFilters } | { ok: false; error: string } {
  const fromParam = searchParams.get("from") || searchParams.get("start") || searchParams.get("start_date");
  const toParam = searchParams.get("to") || searchParams.get("end") || searchParams.get("end_date");
  const from = fromParam?.trim() || today;
  const to = toParam?.trim() || null;

  if (!isIsoDate(from)) {
    return { ok: false, error: "from must be a date in YYYY-MM-DD format." };
  }
  if (to && !isIsoDate(to)) {
    return { ok: false, error: "to must be a date in YYYY-MM-DD format." };
  }
  if (to && to < from) {
    return { ok: false, error: "to must be on or after from." };
  }

  const page = parsePositiveInt(searchParams.get("page"), 1);
  const limit = parsePositiveInt(searchParams.get("limit"), BOT_FEED_DEFAULT_LIMIT);
  if (page < 1 || page > BOT_FEED_MAX_PAGE) {
    return { ok: false, error: `page must be between 1 and ${BOT_FEED_MAX_PAGE}.` };
  }
  if (limit < 1 || limit > BOT_FEED_MAX_LIMIT) {
    return { ok: false, error: `limit must be between 1 and ${BOT_FEED_MAX_LIMIT}.` };
  }

  const freeFlag = parseBooleanFlag(searchParams.get("free"));
  if (searchParams.get("free") && freeFlag === null) {
    return { ok: false, error: "free must be true or false." };
  }

  const hoursFlag = parseBooleanFlag(searchParams.get("include_hours"));
  if (searchParams.get("include_hours") && hoursFlag === null) {
    return { ok: false, error: "include_hours must be true or false." };
  }

  const audienceParam = (searchParams.get("audience") || "kids").trim().toLowerCase();
  if (audienceParam !== "kids" && audienceParam !== "grown-ups" && audienceParam !== "cool-parents") {
    return { ok: false, error: "audience must be kids, cool-parents, or grown-ups." };
  }
  const audience: BotFeedAudience = audienceParam === "kids" ? "kids" : "grown-ups";

  const city = escapeIlike(searchParams.get("city") || "") || null;
  const venue = (searchParams.get("venue") || "").trim() || null;
  const keyword = escapeIlike(
    searchParams.get("q") || searchParams.get("keyword") || ""
  ) || null;
  const category = (searchParams.get("category") || "").trim().toLowerCase() || null;

  return {
    ok: true,
    filters: {
      from,
      to,
      city,
      venue,
      keyword,
      free: freeFlag === true,
      includeHours: hoursFlag !== false,
      audience,
      category,
      page,
      limit,
    },
  };
}

export function isConcertCategory(category: string | null): boolean {
  if (!category) return false;
  return ["concerts", "concert", "live-music", "live music", "live_music"].includes(category);
}

export function matchesCategory(row: FeedEventRow, category: string | null): boolean {
  if (!category) return true;
  if (isConcertCategory(category)) return isLiveMusicEvent(row);
  return (row.categories ?? []).some((value) => value.toLowerCase() === category);
}

export function venueFromRow(row: FeedEventRow): Venue | null {
  if (!row.venue) return null;
  return Array.isArray(row.venue) ? row.venue[0] ?? null : row.venue;
}

export function isFeedVisibleEvent(
  row: FeedEventRow,
  audience: BotFeedAudience = "kids"
): boolean {
  if (audience === "grown-ups") {
    if (!isGrownUpEvent(row)) return false;
  } else if (!isPublicEvent(row)) {
    return false;
  }
  const venue = venueFromRow(row);
  if (venue && venue.is_active === false) return false;
  return true;
}

export function eventOverlapsRange(
  event: Pick<Event, "start_date" | "end_date">,
  from: string,
  to: string | null
): boolean {
  const lastDay = event.end_date || event.start_date;
  if (lastDay < from) return false;
  if (to && event.start_date > to) return false;
  return true;
}

export function matchesKeyword(row: FeedEventRow, keyword: string): boolean {
  const venue = venueFromRow(row);
  const haystack = [
    row.name,
    row.description,
    venue?.name,
    venue?.city,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(keyword.toLowerCase());
}

export function toPublicFeedEvent(
  row: FeedEventRow,
  audience: BotFeedAudience = "kids"
): BotFeedEvent | null {
  if (!isFeedVisibleEvent(row, audience)) return null;
  const venue = venueFromRow(row);
  const eventType =
    row.event_type === "hours"
      ? "hours"
      : row.event_type === "not_for_kids"
        ? "not_for_kids"
        : "event";

  return {
    id: row.id,
    name: decodeHtmlEntities(row.name),
    description: row.description ? decodeHtmlEntities(row.description) : null,
    start_date: row.start_date,
    end_date: row.end_date,
    start_time: row.start_time,
    end_time: row.end_time,
    cost: row.cost,
    cost_min: row.cost_min,
    cost_max: row.cost_max,
    is_free: Boolean(row.is_free),
    pricing_notes: row.pricing_notes,
    age_range_min: row.age_range_min,
    age_range_max: row.age_range_max,
    categories: row.categories ?? [],
    event_type: eventType,
    source_url: row.source_url,
    image_url: row.image_url,
    url: absoluteUrl(listingEventPath(row, audience)),
    venue: venue
      ? {
          id: venue.id,
          name: venue.name,
          address: venue.address,
          city: venue.city,
          county: venue.county,
          state: venue.state,
          zip: venue.zip,
          website: venue.website,
        }
      : null,
  };
}

export function paginateItems<T>(items: T[], page: number, limit: number) {
  const total = items.length;
  const start = (page - 1) * limit;
  const slice = items.slice(start, start + limit);
  return {
    total,
    page,
    limit,
    has_more: start + slice.length < total,
    items: slice,
  };
}

export function venueFilterIsUuid(venue: string | null): boolean {
  return Boolean(venue && isUuid(venue));
}
