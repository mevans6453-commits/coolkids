import type { Event } from "@/lib/types";
import { isSeniorOrCivicEvent } from "@/lib/audience";

const LIVE_MUSIC_RE =
  /\b(concert|live music|tribute|karaoke|comedy(?:\s+show)?|open mic|brewery show|band)\b/i;

const KIDS_ONLY_MUSIC_RE =
  /\b(toddlers?|story\s*times?|storytime|sing[- ]alongs?|baby music|infants?|preschool|mommy and me|music class(?:es)?|lapsit|kindermusik|kids club)\b/i;

const NON_CONCERT_RE =
  /\b(yoga|pilates|game night|special hours|trivia|bingo|thirsty thursday|friday flights|maker'?s mash|christmas tea|cpr|aed|skate party|workshops?|craft(?:ing|y)?|training|bocce|cornhole|kids club|noon years?'?s? eve|farmers market|sound bath|meditation|daddy daughter|touch[- ]a[- ]truck|lantern parade)\b/i;

const CONCERT_SIGNAL_RE =
  /\b(concert|live music|tribute|symphony|orchestra|choir|tour|jazz|blues|in concert|piano)\b/i;

export type ConcertFields = Pick<
  Event,
  | "name"
  | "description"
  | "categories"
  | "not_for_kids_reason"
  | "event_type"
  | "age_range_min"
  | "age_range_max"
>;

function categoryList(event: Pick<Event, "categories">): string[] {
  return (event.categories ?? []).map((category) => category.toLowerCase());
}

function concertText(event: Pick<Event, "name" | "description" | "not_for_kids_reason">): string {
  return [event.name, event.description, event.not_for_kids_reason].filter(Boolean).join(" ");
}

function isKidsOnlyMusic(event: ConcertFields): boolean {
  if (typeof event.age_range_max === "number" && event.age_range_max <= 5) return true;
  return KIDS_ONLY_MUSIC_RE.test(concertText(event));
}

/**
 * Concerts and live-music nights that belong on Cool Parents as well as the kids calendar.
 * Venue-hours rows, toddler/storytime music, and obvious non-shows stay off this list.
 */
export function isConcertOrLiveMusicEvent(event: ConcertFields): boolean {
  if (event.event_type === "hours") return false;
  if (isSeniorOrCivicEvent(event)) return false;
  if (isKidsOnlyMusic(event)) return false;

  const text = concertText(event);
  if (NON_CONCERT_RE.test(text) && !LIVE_MUSIC_RE.test(text) && !CONCERT_SIGNAL_RE.test(text)) {
    return false;
  }

  const categories = categoryList(event);
  const music = categories.includes("music");
  const shows = categories.includes("shows-performances");
  const familyTagged = categories.includes("family-fun") || categories.includes("storytime");

  if (music && shows) return true;
  if (music && !familyTagged) return true;
  if (music && (LIVE_MUSIC_RE.test(text) || CONCERT_SIGNAL_RE.test(text))) return true;
  if (LIVE_MUSIC_RE.test(text)) return true;
  return false;
}

/** True when the event looks like a concert, live music night, or similar show. */
export function isLiveMusicEvent(
  event: Pick<Event, "name" | "description" | "categories" | "not_for_kids_reason"> &
    Partial<Pick<Event, "event_type" | "age_range_min" | "age_range_max">>
): boolean {
  if (event.event_type === "hours") return false;
  if (
    isConcertOrLiveMusicEvent({
      name: event.name,
      description: event.description,
      categories: event.categories,
      not_for_kids_reason: event.not_for_kids_reason,
      event_type: event.event_type ?? "event",
      age_range_min: event.age_range_min ?? null,
      age_range_max: event.age_range_max ?? null,
    })
  ) {
    return true;
  }

  const haystack = [
    event.name,
    event.description,
    event.not_for_kids_reason,
    ...(event.categories ?? []),
  ]
    .filter(Boolean)
    .join(" ");

  if (LIVE_MUSIC_RE.test(haystack)) return true;
  return (event.categories ?? []).some(
    (category) => category.toLowerCase() === "shows-performances"
  ) && /\b(music|show|concert|band|karaoke|comedy)\b/i.test(haystack);
}

export { collapseNearDuplicateEvents } from "@/lib/audience";

export function uniqueSorted(values: Array<string | null | undefined>): string[] {
  return Array.from(
    new Set(values.map((value) => (value || "").trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));
}
