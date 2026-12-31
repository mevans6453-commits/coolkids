import type { Event } from "@/lib/types";
import { isSeniorOrCivicEvent, type AudienceFields } from "@/lib/audience";
import { todayInNewYork } from "@/scrapers/timezone";

type VisibilityEvent = Pick<Event, "status" | "event_type" | "start_date" | "end_date"> & AudienceFields;

const NON_EVENT_GROWN_UP_REASONS = [
  "holiday/closure",
  "not an event",
  "wrong audience",
];

type PublicEventFields = Pick<Event, "status" | "event_type"> & AudienceFields;

/** Public listings hide drafts, cancelled events, not-for-kids rows, and senior/civic events. */
export function isPublicEvent(event: PublicEventFields): boolean {
  if (event.status !== "published") return false;
  if (event.event_type === "not_for_kids") return false;
  if (isSeniorOrCivicEvent(event)) return false;
  return true;
}

/** Cool Parents listings show published adult events, minus closures, seniors, and civic meetings. */
export function isGrownUpEvent(
  event: Pick<Event, "status" | "event_type"> & AudienceFields
): boolean {
  if (event.status !== "published") return false;
  if (event.event_type !== "not_for_kids") return false;
  const reason = (event.not_for_kids_reason || "").toLowerCase();
  if (NON_EVENT_GROWN_UP_REASONS.some((token) => reason.includes(token))) return false;
  if (isSeniorOrCivicEvent(event)) return false;
  return true;
}

export function isCoolParentEvent(
  event: Pick<Event, "status" | "event_type"> & AudienceFields
): boolean {
  return isGrownUpEvent(event);
}

/** Calendar feeds skip venue hours; those are schedules, not kid events. */
export function isCalendarEvent(event: PublicEventFields): boolean {
  return isPublicEvent(event) && event.event_type !== "hours";
}

export function isGrownUpCalendarEvent(
  event: Pick<Event, "status" | "event_type"> & AudienceFields
): boolean {
  return isGrownUpEvent(event);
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

export function isIndexableGrownUpEvent(event: VisibilityEvent): boolean {
  return isGrownUpEvent(event);
}
