/**
 * Keep Tribe REST results scoped to the venue being scraped.
 * Shared calendars (Atlanta Botanical Garden vs Gainesville) otherwise
 * import the sister venue's events and then lose them in cross-venue dedupe.
 */

import { significantTitleTokens } from "./event-dedupe";

const GENERIC_VENUE_TOKENS = new Set([
  "atlanta",
  "botanical",
  "garden",
  "park",
  "parks",
  "events",
  "event",
  "city",
  "county",
  "center",
  "museum",
  "library",
  "recreation",
  "community",
  "georgia",
]);

export function tribeEventBelongsToVenue(
  item: Record<string, unknown>,
  venue: { venue_name: string; scrape_url: string }
): boolean {
  const tribeVenue = tribeVenueName(item);
  if (!tribeVenue) return true;

  const ourTokens = distinctiveTokens(`${venue.venue_name} ${pathHint(venue.scrape_url)}`);
  const theirTokens = distinctiveTokens(tribeVenue);
  if (ourTokens.length === 0) {
    // Parent venue with only generic tokens should not absorb a sister venue
    // whose Tribe location has an extra distinctive token such as Gainesville.
    return theirTokens.length === 0;
  }

  const ourSet = new Set(ourTokens);
  const theirSet = new Set(theirTokens);
  const extraTheirs = theirTokens.filter((token) => !ourSet.has(token));
  const extraOurs = ourTokens.filter((token) => !theirSet.has(token));

  // Sister venue is more specific than us (Gainesville listed under Atlanta garden).
  if (extraTheirs.length > 0 && extraOurs.length === 0 && tokensOverlap(ourTokens, theirTokens)) {
    return false;
  }

  // We are the sister venue: require our distinctive tokens to appear.
  if (extraOurs.length > 0) {
    return extraOurs.every((token) => theirSet.has(token) || normalize(tribeVenue).includes(token));
  }

  return true;
}

function tribeVenueName(item: Record<string, unknown>): string {
  const venue = item.venue;
  if (!venue) return "";
  if (typeof venue === "string") return venue;
  if (typeof venue === "object" && venue && "venue" in venue) {
    return String((venue as { venue?: unknown }).venue || "");
  }
  return "";
}

function pathHint(url: string): string {
  try {
    return new URL(url).pathname.replace(/[-_/]+/g, " ");
  } catch {
    return "";
  }
}

function distinctiveTokens(value: string): string[] {
  return significantTitleTokens(value).filter((token) => token.length >= 5 && !GENERIC_VENUE_TOKENS.has(token));
}

function tokensOverlap(a: string[], b: string[]): boolean {
  const set = new Set(b);
  return a.some((token) => set.has(token));
}

function normalize(value: string): string {
  return value.toLowerCase();
}
