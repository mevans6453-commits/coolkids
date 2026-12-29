/**
 * Weekend date helpers for the This Weekend page.
 * All calendar math uses America/New_York so Vercel UTC midnight
 * cannot shift Saturday/Sunday into the wrong month or year.
 */

import { addDaysYmd, formatYmdInTimeZone, todayInNewYork } from "@/scrapers/timezone";

export type WeekendRange = {
  todayStr: string;
  saturdayStr: string;
  sundayStr: string;
  comingUpEndStr: string;
  dayOfWeek: number;
  isWeekend: boolean;
};

/** Day of week for a YYYY-MM-DD calendar date: 0=Sunday … 6=Saturday. */
export function dayOfWeekYmd(ymd: string): number {
  const match = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 0;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)).getUTCDay();
}

/** Last calendar day of the month that contains `ymd`. */
export function endOfMonthYmd(ymd: string): string {
  const match = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return ymd;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${match[1]}-${match[2]}-${String(lastDay).padStart(2, "0")}`;
}

/**
 * This weekend in America/New_York.
 * Saturday: today + tomorrow. Sunday: yesterday + today.
 * Monday–Friday: the coming Saturday and the Sunday after it.
 */
export function getWeekendRange(now: Date = new Date()): WeekendRange {
  const todayStr = todayInNewYork(now);
  const dayOfWeek = dayOfWeekYmd(todayStr);

  let saturdayStr = todayStr;
  if (dayOfWeek === 0) {
    saturdayStr = addDaysYmd(todayStr, -1);
  } else if (dayOfWeek !== 6) {
    saturdayStr = addDaysYmd(todayStr, 6 - dayOfWeek);
  }

  const sundayStr = addDaysYmd(saturdayStr, 1);
  const monthEnd = endOfMonthYmd(sundayStr);
  const comingUpEndStr = monthEnd > sundayStr ? monthEnd : sundayStr;

  return {
    todayStr,
    saturdayStr,
    sundayStr,
    comingUpEndStr,
    dayOfWeek,
    isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
  };
}

/** True when an event overlaps [rangeStart, rangeEnd], including ongoing multi-day events. */
export function eventOverlapsRange(
  startDate: string,
  endDate: string | null | undefined,
  rangeStart: string,
  rangeEnd: string
): boolean {
  const end = endDate && endDate >= startDate ? endDate : startDate;
  return startDate <= rangeEnd && end >= rangeStart;
}

export function formatYmdLabel(ymd: string): string {
  return formatYmdInTimeZone(new Date(`${ymd}T12:00:00-05:00`));
}
