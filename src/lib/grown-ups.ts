import type { Event } from "@/lib/types";

const LIVE_MUSIC_RE =
  /\b(concert|live music|tribute|karaoke|comedy(?:\s+show)?|open mic|brewery show|band)\b/i;

/** True when the event looks like a concert, live music night, or similar show. */
export function isLiveMusicEvent(
  event: Pick<Event, "name" | "description" | "categories" | "not_for_kids_reason">
): boolean {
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
