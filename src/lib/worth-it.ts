import type { Event } from "@/lib/types";
import { collapseNearDuplicateEvents } from "@/lib/audience";
import { mergeConsecutiveEvents } from "@/lib/event-utils";
import { haversineDistance, zipToCoords } from "@/lib/geo-utils";
import { isLiveMusicEvent } from "@/lib/grown-ups";
import { todayInNewYork } from "@/scrapers/timezone";
import {
  WORTH_IT_ARENA_PATTERNS,
  WORTH_IT_FEATURED_ARTISTS,
  WORTH_IT_GENRE_PATTERNS,
  WORTH_IT_HOME_ZIP,
  WORTH_IT_NOISE_PATTERNS,
  WORTH_IT_PRESALE_PATTERNS,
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

export function isFeaturedArtist(event: Event): boolean {
  const text = eventText(event).toLowerCase();
  if (/\b(tribute|cover band|covers)\b/i.test(text)) return false;
  return WORTH_IT_FEATURED_ARTISTS.some((artist) => text.includes(artist.trim().toLowerCase()));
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

function hasUpcomingSale(event: Event): boolean {
  const text = eventText(event);
  return WORTH_IT_PRESALE_PATTERNS.some((pattern) => pattern.test(text));
}

export function scoreWorthItEvent(event: Event, today: string = todayInNewYork()): WorthItPick | null {
  if (event.event_type === "hours") return null;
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

  if ((featured || arena) && hasUpcomingSale(event)) {
    score += WORTH_IT_WEIGHTS.presaleOrOnSale;
    reasons.push("On sale");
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
    .map((event) => scoreWorthItEvent(event, today))
    .filter((pick): pick is WorthItPick => pick !== null)
    .sort((a, b) => b.score - a.score || a.event.start_date.localeCompare(b.event.start_date));

  const venueCounts = new Map<string, number>();
  const picks: WorthItPick[] = [];
  for (const pick of ranked) {
    const venueKey = pick.event.venue_id;
    const used = venueCounts.get(venueKey) ?? 0;
    if (used >= WORTH_IT_MAX_PER_VENUE) continue;
    venueCounts.set(venueKey, used + 1);
    picks.push(pick);
    if (picks.length >= limit) break;
  }
  return picks;
}

export function collapseListingEvents(events: Event[]): Event[] {
  return collapseNearDuplicateEvents(mergeConsecutiveEvents(events));
}
