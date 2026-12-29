import { EVENT_TIMEZONE } from "@/scrapers/timezone";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export type ClockTime = { hours: number; minutes: number };

/** Parse "9:30 AM", "12 PM", "13:00", etc. Returns null if unparseable. */
export function parseEventClock(time: string | null | undefined): ClockTime | null {
  if (!time) return null;
  const cleaned = time.replace(/\./g, "").trim().toUpperCase();
  const match = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2] ?? "0", 10);
  const period = match[3];

  if (period === "PM" && hours < 12) hours += 12;
  if (period === "AM" && hours === 12) hours = 0;
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
}

/** America/New_York UTC offset for a local wall time, like "-05:00" or "-04:00". */
export function newYorkOffset(ymd: string, hours = 12, minutes = 0): string {
  const instant = zonedLocalToUtc(ymd, hours, minutes);
  const offsetMinutes = timeZoneOffsetMinutes(EVENT_TIMEZONE, instant);
  const sign = offsetMinutes <= 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${sign}${hh}:${mm}`;
}

/**
 * ISO-8601 datetime with the America/New_York offset.
 * Date-only events return YYYY-MM-DD, which schema.org accepts.
 */
export function toNewYorkIso(
  ymd: string,
  time: string | null | undefined,
  fallbackClock?: ClockTime
): string {
  if (!DATE_ONLY.test(ymd)) return ymd;
  const clock = parseEventClock(time) ?? fallbackClock ?? null;
  if (!clock) return ymd;
  const offset = newYorkOffset(ymd, clock.hours, clock.minutes);
  return `${ymd}T${pad(clock.hours)}:${pad(clock.minutes)}:00${offset}`;
}

/** Compact local stamp for ICS TZID values: 20260321T093000 */
export function toIcsLocalStamp(ymd: string, clock: ClockTime): string {
  return `${ymd.replace(/-/g, "")}T${pad(clock.hours)}${pad(clock.minutes)}00`;
}

export function addDaysYmdLocal(ymd: string, days: number): string {
  const match = ymd.match(DATE_ONLY);
  if (!match) return ymd;
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days);
  const d = new Date(utc);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function zonedLocalToUtc(ymd: string, hours: number, minutes: number): Date {
  const match = ymd.match(DATE_ONLY);
  if (!match) return new Date();
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // First guess: treat the wall time as UTC, then correct by the zone offset.
  let utc = Date.UTC(year, month - 1, day, hours, minutes, 0);
  for (let i = 0; i < 3; i++) {
    const offset = timeZoneOffsetMinutes(EVENT_TIMEZONE, new Date(utc));
    utc = Date.UTC(year, month - 1, day, hours, minutes, 0) - offset * 60_000;
  }
  return new Date(utc);
}

function timeZoneOffsetMinutes(timeZone: string, date: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value])
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second)
  );
  return (asUtc - date.getTime()) / 60_000;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
