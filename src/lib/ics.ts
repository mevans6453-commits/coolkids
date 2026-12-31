import type { Event } from "@/lib/types";
import { decodeHtmlEntities } from "@/lib/html-utils";
import { addDaysYmdLocal, parseEventClock, toIcsLocalStamp } from "@/lib/event-datetime";
import { listingEventPath } from "@/lib/event-slug";
import { SITE_URL, absoluteUrl } from "@/lib/site";

const PRODID = "-//Cool Kids//Family Events//EN";

export type IcsCalendarOptions = {
  name?: string;
  prodId?: string;
  events: Event[];
  now?: Date;
  audience?: "kids" | "grown-ups";
};

/** Build a valid RFC 5545 calendar with America/New_York timezone. */
export function buildIcsCalendar({
  name = "Cool Kids family events",
  prodId = PRODID,
  events,
  now = new Date(),
  audience = "kids",
}: IcsCalendarOptions): string {
  const stamp = toIcsUtcStamp(now);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${prodId}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(name)}`,
    "X-WR-TIMEZONE:America/New_York",
    ...vtimezoneLines(),
  ];

  for (const event of events) {
    lines.push(...veventLines(event, stamp, audience));
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

export function eventIcsUid(eventId: string): string {
  return `${eventId}@cool-kids.io`;
}

function veventLines(event: Event, stamp: string, audience: "kids" | "grown-ups"): string[] {
  const url = absoluteUrl(listingEventPath(event, audience === "grown-ups" || event.event_type === "not_for_kids" ? "grown-ups" : "kids"));
  const summary = decodeHtmlEntities(event.name);
  const descriptionParts = [
    event.description ? decodeHtmlEntities(event.description) : null,
    event.venue ? `${event.venue.name}${event.venue.city ? `, ${event.venue.city}` : ""}` : null,
    event.cost ? `Cost: ${event.cost}` : event.is_free ? "Cost: Free" : null,
    url,
  ].filter((part): part is string => Boolean(part));

  const lines = [
    "BEGIN:VEVENT",
    `UID:${eventIcsUid(event.id)}`,
    `DTSTAMP:${stamp}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `URL:${url}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join("\n"))}`,
  ];

  const startClock = parseEventClock(event.start_time);
  if (startClock) {
    lines.push(`DTSTART;TZID=America/New_York:${toIcsLocalStamp(event.start_date, startClock)}`);
    const endClock = parseEventClock(event.end_time);
    const endDate = event.end_date || event.start_date;
    if (endClock) {
      lines.push(`DTEND;TZID=America/New_York:${toIcsLocalStamp(endDate, endClock)}`);
    } else {
      const endHour = Math.min(startClock.hours + 2, 23);
      lines.push(
        `DTEND;TZID=America/New_York:${toIcsLocalStamp(event.start_date, { hours: endHour, minutes: startClock.minutes })}`
      );
    }
  } else {
    const endExclusive = addDaysYmdLocal(event.end_date || event.start_date, 1);
    lines.push(`DTSTART;VALUE=DATE:${event.start_date.replace(/-/g, "")}`);
    lines.push(`DTEND;VALUE=DATE:${endExclusive.replace(/-/g, "")}`);
  }

  if (event.venue) {
    const location = [event.venue.name, event.venue.address, event.venue.city, event.venue.state]
      .filter(Boolean)
      .join(", ");
    lines.push(`LOCATION:${escapeIcsText(location)}`);
  }

  lines.push("STATUS:CONFIRMED");
  lines.push("END:VEVENT");
  return lines;
}

function vtimezoneLines(): string[] {
  return [
    "BEGIN:VTIMEZONE",
    "TZID:America/New_York",
    "BEGIN:DAYLIGHT",
    "TZOFFSETFROM:-0500",
    "TZOFFSETTO:-0400",
    "TZNAME:EDT",
    "DTSTART:19700308T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:-0400",
    "TZOFFSETTO:-0500",
    "TZNAME:EST",
    "DTSTART:19701101T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];
}

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

export function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;
  const chunks: string[] = [];
  let remaining = line;
  chunks.push(remaining.slice(0, 75));
  remaining = remaining.slice(75);
  while (remaining.length > 0) {
    chunks.push(` ${remaining.slice(0, 74)}`);
    remaining = remaining.slice(74);
  }
  return chunks.join("\r\n");
}

function toIcsUtcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function calendarFeedUrl(filters?: { city?: string; venue?: string }): string {
  const url = new URL("/calendar.ics", SITE_URL);
  if (filters?.city) url.searchParams.set("city", filters.city);
  if (filters?.venue) url.searchParams.set("venue", filters.venue);
  return url.toString();
}

export function calendarWebcalUrl(filters?: { city?: string; venue?: string }): string {
  return calendarFeedUrl(filters).replace(/^https:/, "webcal:");
}

export function grownUpCalendarFeedUrl(filters?: { city?: string; venue?: string }): string {
  const url = new URL("/grown-ups/calendar.ics", SITE_URL);
  if (filters?.city) url.searchParams.set("city", filters.city);
  if (filters?.venue) url.searchParams.set("venue", filters.venue);
  return url.toString();
}

export function grownUpCalendarWebcalUrl(filters?: { city?: string; venue?: string }): string {
  return grownUpCalendarFeedUrl(filters).replace(/^https:/, "webcal:");
}
