import type { Event } from "@/lib/types";
import { collapseNearDuplicateEvents } from "@/lib/audience";
import { mergeConsecutiveEvents } from "@/lib/event-utils";
import { haversineDistance, zipToCoords } from "@/lib/geo-utils";
import { eventLastDay, isPastEvent } from "@/lib/event-visibility";
import { isLiveMusicEvent } from "@/lib/grown-ups";
import { todayInNewYork } from "@/scrapers/timezone";
import {
  WORTH_IT_ARENA_PATTERNS,
  WORTH_IT_FEATURED_ARTISTS,
  WORTH_IT_HEADLINE_ARTISTS,
  WORTH_IT_GENRE_PATTERNS,
  WORTH_IT_HOME_ZIP,
  WORTH_IT_NOISE_PATTERNS,
  WORTH_IT_RESERVED_BIG_SHOW_SLOTS,
  WORTH_IT_SALE_DATES,
  WORTH_IT_SALE_WINDOW_DAYS,
  WORTH_IT_SMALL_ROOMS,
  WORTH_IT_MAX_PER_VENUE,
  WORTH_IT_STRIP_SIZE,
  WORTH_IT_WEIGHTS,
} from "@/lib/worth-it-config";

export type WorthItPick = {
  event: Event;
  score: number;
  reason: string;
};

function eventText(event: Event): string {
  return [event.name, event.description, event.venue?.name, ...(event.categories ?? [])]
    .filter(Boolean)
    .join(" ");
}

function venueName(event: Event): string {
  return (event.venue?.name || "").toLowerCase();
}

export function isWorthItNoise(event: Event): boolean {
  const text = eventText(event);
  return WORTH_IT_NOISE_PATTERNS.some((pattern) => pattern.test(text));
}

export function isSmallRoom(event: Event): boolean {
  const name = venueName(event);
  return WORTH_IT_SMALL_ROOMS.some((room) => name.includes(room.trim()));
}

function artistListMatch(event: Event, artists: string[]): boolean {
  const text = eventText(event).toLowerCase();
  if (/\b(tribute|cover band|covers)\b/i.test(text)) return false;
  return artists.some((artist) => text.includes(artist.trim().toLowerCase()));
}

export function isFeaturedArtist(event: Event): boolean {
  return artistListMatch(event, WORTH_IT_FEATURED_ARTISTS);
}

export function isHeadlineArtist(event: Event): boolean {
  return artistListMatch(event, WORTH_IT_HEADLINE_ARTISTS);
}

export function isArenaOrStadium(event: Event): boolean {
  const text = `${event.venue?.name || ""} ${event.name}`;
  return WORTH_IT_ARENA_PATTERNS.some((pattern) => pattern.test(text));
}

function genreTag(event: Event): string | null {
  const text = eventText(event);
  for (const genre of WORTH_IT_GENRE_PATTERNS) {
    if (genre.pattern.test(text)) return genre.tag;
  }
  return null;
}

function daysUntil(startDate: string, today: string): number {
  const start = new Date(`${startDate}T00:00:00`);
  const now = new Date(`${today}T00:00:00`);
  return Math.round((start.getTime() - now.getTime()) / 86400000);
}

function milesFromCanton(event: Event): number | null {
  const home = zipToCoords(WORTH_IT_HOME_ZIP);
  if (!home) return null;
  const venue = event.venue;
  if (!venue) return null;
  if (typeof venue.latitude === "number" && typeof venue.longitude === "number") {
    return haversineDistance(home.lat, home.lng, venue.latitude, venue.longitude);
  }
  if (venue.zip) {
    const coords = zipToCoords(venue.zip);
    if (coords) return haversineDistance(home.lat, home.lng, coords.lat, coords.lng);
  }
  return null;
}

const MONTHS: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

function saleText(event: Event): string {
  return [event.pricing_notes, event.description, event.name].filter(Boolean).join(" ");
}

function parseSaleDates(text: string): string[] {
  const dates: string[] = [];
  const iso = text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g);
  for (const match of iso) dates.push(match[1]);

  const named = text.matchAll(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),\s+(20\d{2})\b/gi
  );
  for (const match of named) {
    const month = MONTHS[match[1].toLowerCase()];
    const day = match[2].padStart(2, "0");
    dates.push(`${match[3]}-${month}-${day}`);
  }
  return dates;
}

function configuredSaleDates(event: Event): string[] {
  const keys = [
    event.id,
    `${event.name}|${event.venue?.name || ""}`.toLowerCase(),
    `${event.name.split(":")[0].trim()}|${event.venue?.name || ""}`.toLowerCase(),
  ];
  const dates: string[] = [];
  for (const key of keys) {
    const entry = WORTH_IT_SALE_DATES[key] || WORTH_IT_SALE_DATES[key.toLowerCase()];
    if (!entry) continue;
    if (entry.presale) dates.push(entry.presale);
    if (entry.onSale) dates.push(entry.onSale);
  }
  return dates;
}

function saleDatesFor(event: Event): string[] {
  return Array.from(new Set([...configuredSaleDates(event), ...parseSaleDates(saleText(event))]));
}

function hasSaleWithinWindow(event: Event, today: string): boolean {
  const dates = saleDatesFor(event);
  return dates.some((date) => {
    const days = daysUntil(date, today);
    return days >= 0 && days <= WORTH_IT_SALE_WINDOW_DAYS;
  });
}

export function scoreWorthItEvent(event: Event, today: string = todayInNewYork()): WorthItPick | null {
  if (event.event_type === "hours") return null;
  if (isPastEvent(event, today)) return null;
  if (!isLiveMusicEvent(event) || isWorthItNoise(event)) return null;

  let score = 0;
  const reasons: string[] = [];
  const genre = genreTag(event);
  const smallRoom = isSmallRoom(event);
  const featured = isFeaturedArtist(event);
  const arena = isArenaOrStadium(event);

  if (genre) {
    score += WORTH_IT_WEIGHTS.genreMatch;
    reasons.push(genre);
  }
  if (smallRoom) {
    score += WORTH_IT_WEIGHTS.smallRoom;
    reasons.push("Small room");
  }
  if (featured) {
    score += WORTH_IT_WEIGHTS.featuredArtist;
    reasons.push("Big name");
  }
  if (featured && smallRoom) {
    score += WORTH_IT_WEIGHTS.featuredAtSmallRoom;
  }
  if (arena) {
    score += WORTH_IT_WEIGHTS.arenaOrStadium;
  }

  const days = daysUntil(event.start_date, today);
  if (days >= 0) {
    score += Math.max(0, 8 - Math.floor(days / 7)) * WORTH_IT_WEIGHTS.soonerPerWeek;
    if (days <= 14) reasons.push("Coming soon");
  }

  const miles = milesFromCanton(event);
  if (miles != null) {
    score += Math.max(0, 6 - Math.floor(miles / 10)) * WORTH_IT_WEIGHTS.closerPerTenMiles;
    if (miles <= 20) reasons.push("Near Canton");
  }

  if ((featured || arena) && hasSaleWithinWindow(event, today)) {
    score += WORTH_IT_WEIGHTS.presaleOrOnSale;
    reasons.unshift("On sale");
  }

  const reason = reasons[0] || (smallRoom ? "Small room" : featured ? "Big name" : "Live music");
  return { event, score, reason };
}

function stripDuplicateKey(event: Event): string {
  const name = event.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(early|bird|nye|new years?|party|ball drop|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${event.venue_id}|${event.start_date}|${name}`;
}

export function pickWorthItShows(
  events: Event[],
  today: string = todayInNewYork(),
  limit: number = WORTH_IT_STRIP_SIZE
): WorthItPick[] {
  const collapsed = collapseNearDuplicateEvents(mergeConsecutiveEvents(events));
  const seen = new Set<string>();
  const unique: Event[] = [];
  for (const event of collapsed) {
    const key = stripDuplicateKey(event);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(event);
  }
  const ranked = unique
    .filter((event) => !isPastEvent(event, today) && eventLastDay(event) >= today)
    .map((event) => scoreWorthItEvent(event, today))
    .filter((pick): pick is WorthItPick => pick !== null)
    .sort((a, b) => b.score - a.score || a.event.start_date.localeCompare(b.event.start_date));

  const headlineReserved = ranked.filter((pick) => isHeadlineArtist(pick.event));
  const featuredReserved = ranked.filter(
    (pick) => isFeaturedArtist(pick.event) && !isHeadlineArtist(pick.event)
  );
  const arenaReserved = ranked.filter(
    (pick) => !isFeaturedArtist(pick.event) && isArenaOrStadium(pick.event)
  );
  const reserved = [...headlineReserved, ...featuredReserved, ...arenaReserved].slice(
    0,
    Math.min(WORTH_IT_RESERVED_BIG_SHOW_SLOTS, limit)
  );
  const reservedIds = new Set(reserved.map((pick) => pick.event.id));

  const venueCounts = new Map<string, number>();
  const picks: WorthItPick[] = [];

  function take(pick: WorthItPick, ignoreVenueCap: boolean) {
    if (picks.some((existing) => existing.event.id === pick.event.id)) return;
    const venueKey = pick.event.venue_id;
    const used = venueCounts.get(venueKey) ?? 0;
    if (!ignoreVenueCap && used >= WORTH_IT_MAX_PER_VENUE) return;
    venueCounts.set(venueKey, used + 1);
    picks.push(pick);
  }

  for (const pick of reserved) take(pick, true);
  for (const pick of ranked) {
    if (reservedIds.has(pick.event.id)) continue;
    take(pick, false);
    if (picks.length >= limit) break;
  }

  return picks
    .sort((a, b) => b.score - a.score || a.event.start_date.localeCompare(b.event.start_date))
    .slice(0, limit);
}

export function collapseListingEvents(events: Event[]): Event[] {
  return collapseNearDuplicateEvents(mergeConsecutiveEvents(events));
}
