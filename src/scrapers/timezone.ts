/**
 * America/New_York date/time helpers for Georgia event scraping.
 *
 * Date-only values (YYYY-MM-DD) stay as calendar dates.
 * Instant values (UTC / offsets) convert into America/New_York so
 * evening events do not slip to the next UTC day.
 */

export const EVENT_TIMEZONE = "America/New_York";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ICAL_DATE = /^(\d{4})(\d{2})(\d{2})$/;
const ICAL_DATETIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/;

export type ParsedEventDateTime = {
  date: string;
  time: string | null;
};

/** Today's calendar date in America/New_York as YYYY-MM-DD. */
export function todayInNewYork(now: Date = new Date()): string {
  return formatYmdInTimeZone(now, EVENT_TIMEZONE);
}

/** Current year in America/New_York. */
export function currentYearInNewYork(now: Date = new Date()): number {
  return Number(todayInNewYork(now).slice(0, 4));
}

/** Add days to a YYYY-MM-DD calendar date without UTC conversion. */
export function addDaysYmd(ymd: string, days: number): string {
  const match = ymd.match(DATE_ONLY);
  if (!match) return ymd;
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days);
  const d = new Date(utc);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Format a calendar date as YYYY-MM-DD without going through UTC ISO. */
export function formatYmd(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
}

export function formatYmdInTimeZone(date: Date, timeZone: string = EVENT_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function formatTimeInTimeZone(date: Date, timeZone: string = EVENT_TIMEZONE): string {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return formatted.replace(":00 ", " ").replace(/\u202f/g, " ");
}

export function formatClockTime(hour24: number, minute: number): string | null {
  if (!Number.isFinite(hour24) || hour24 < 0 || hour24 > 23) return null;
  if (!Number.isFinite(minute) || minute < 0 || minute > 59) return null;
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 === 0 ? 12 : hour24 > 12 ? hour24 - 12 : hour24;
  return minute === 0 ? `${hour12} ${period}` : `${hour12}:${pad(minute)} ${period}`;
}

/**
 * Parse a Schema.org / ISO-like datetime into a New York calendar date + clock time.
 * Date-only strings are kept as-is. Naive datetimes are treated as New York local.
 */
export function parseIsoEventDateTime(raw: string | null | undefined): ParsedEventDateTime | null {
  if (!raw) return null;
  const value = String(raw).trim();
  if (!value) return null;

  const dateOnly = value.match(DATE_ONLY);
  if (dateOnly) {
    return { date: `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`, time: null };
  }

  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  if (hasZone) {
    const instant = new Date(value);
    if (Number.isNaN(instant.getTime())) return fallbackIsoParts(value);
    return {
      date: formatYmdInTimeZone(instant),
      time: formatTimeInTimeZone(instant),
    };
  }

  return fallbackIsoParts(value);
}

/** Parse Tribe "YYYY-MM-DD HH:MM:SS" local datetimes. */
export function parseLocalSqlDateTime(raw: string | null | undefined): ParsedEventDateTime | null {
  if (!raw) return null;
  const match = String(raw).trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::\d{2})?)?/);
  if (!match) return parseIsoEventDateTime(raw);
  const time = match[2] ? formatClockTime(Number(match[2]), Number(match[3])) : null;
  return { date: match[1], time };
}

/**
 * Parse iCal DTSTART/DTEND values.
 * UTC (`Z`) values convert to America/New_York. Floating and TZID values
 * are treated as local New York wall time.
 */
export function parseIcalEventDateTime(
  raw: string | null | undefined,
  tzid?: string | null
): ParsedEventDateTime | null {
  if (!raw) return null;
  const value = raw.trim();

  const dateOnly = value.match(ICAL_DATE);
  if (dateOnly && !value.includes("T")) {
    return { date: `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`, time: null };
  }

  const dt = value.match(ICAL_DATETIME);
  if (!dt) return parseIsoEventDateTime(value);

  const year = Number(dt[1]);
  const month = Number(dt[2]);
  const day = Number(dt[3]);
  const hour = Number(dt[4]);
  const minute = Number(dt[5]);
  const second = Number(dt[6]);
  const isUtc = Boolean(dt[7]);

  if (isUtc) {
    const instant = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    return {
      date: formatYmdInTimeZone(instant),
      time: formatTimeInTimeZone(instant),
    };
  }

  // TZID or floating: keep the published wall clock. Cool Kids venues are in Georgia.
  void tzid;
  return {
    date: `${dt[1]}-${dt[2]}-${dt[3]}`,
    time: formatClockTime(hour, minute),
  };
}

/** All-day iCal DTEND is exclusive; convert to an inclusive end date. */
export function inclusiveAllDayEnd(startDate: string, exclusiveEnd: string | null): string | null {
  if (!exclusiveEnd || exclusiveEnd === startDate) return null;
  const inclusive = addDaysYmd(exclusiveEnd, -1);
  return inclusive > startDate ? inclusive : null;
}

export function isDateInWindow(date: string, start: string, end: string): boolean {
  return date >= start && date <= end;
}

function fallbackIsoParts(value: string): ParsedEventDateTime | null {
  const dateMatch = value.match(/(\d{4}-\d{2}-\d{2})/);
  if (!dateMatch) return null;
  const timeMatch = value.match(/T(\d{2}):(\d{2})/);
  return {
    date: dateMatch[1],
    time: timeMatch ? formatClockTime(Number(timeMatch[1]), Number(timeMatch[2])) : null,
  };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
