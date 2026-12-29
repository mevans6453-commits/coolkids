import type { Event } from "@/lib/types";
import { todayInNewYork } from "@/scrapers/timezone";

type VisibilityEvent = Pick<Event, "status" | "event_type" | "start_date" | "end_date">;

/** Public listings hide drafts, cancelled events, and not-for-kids rows. */
export function isPublicEvent(event: Pick<Event, "status" | "event_type">): boolean {
  if (event.status !== "published") return false;
  if (event.event_type === "not_for_kids") return false;
  return true;
}

/** Calendar feeds skip venue hours; those are schedules, not kid events. */
export function isCalendarEvent(event: Pick<Event, "status" | "event_type">): boolean {
  return isPublicEvent(event) && event.event_type !== "hours";
}

export function isPastEvent(
  event: Pick<Event, "start_date" | "end_date">,
  today: string = todayInNewYork()
): boolean {
  const lastDay = event.end_date || event.start_date;
  return lastDay < today;
}

export function eventLastDay(event: Pick<Event, "start_date" | "end_date">): string {
  return event.end_date || event.start_date;
}

export function isIndexableEvent(event: VisibilityEvent): boolean {
  return isPublicEvent(event);
}
