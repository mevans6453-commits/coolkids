/**
 * iCalendar parser with a conservative upcoming-window RRULE expander.
 */

import type { ScrapedEvent } from "./base-scraper";
import { classifyEventType, extractAge, extractCost, stripHtml } from "./parse-utils";
import {
  addDaysYmd,
  inclusiveAllDayEnd,
  isDateInWindow,
  parseIcalEventDateTime,
} from "./timezone";

const MAX_OCCURRENCES = 60;

export function parseIcal(
  text: string,
  defaultCategories: string[],
  window?: { start: string; end: string }
): ScrapedEvent[] {
  const events: ScrapedEvent[] = [];
  const unfolded = text.replace(/\r\n[\t ]/g, "").replace(/\n[\t ]/g, "").replace(/\r/g, "");
  const vevents = unfolded.split("BEGIN:VEVENT");

  for (let i = 1; i < vevents.length; i++) {
    const block = vevents[i].split("END:VEVENT")[0];
    const parsed = parseVevent(block, defaultCategories);
    if (!parsed) continue;

    const occurrences = expandOccurrences(parsed, window);
    events.push(...occurrences);
  }

  return events;
}

type ParsedVevent = {
  event: ScrapedEvent;
  rrule: string | null;
  allDay: boolean;
  durationDays: number;
};

function parseVevent(block: string, defaultCategories: string[]): ParsedVevent | null {
  const name = decodeIcal(getIcalProp(block, "SUMMARY") || getIcalParamProp(block, "SUMMARY"));
  if (!name) return null;

  const dtstartLine = getIcalLine(block, "DTSTART");
  if (!dtstartLine) return null;
  const start = parseIcalEventDateTime(dtstartLine.value, dtstartLine.tzid);
  if (!start) return null;

  const dtendLine = getIcalLine(block, "DTEND");
  const end = dtendLine ? parseIcalEventDateTime(dtendLine.value, dtendLine.tzid) : null;
  const allDay = Boolean(dtstartLine.params.includes("VALUE=DATE") || (!dtstartLine.value.includes("T") && start.time === null));

  let endDate = end?.date || null;
  if (allDay && endDate) {
    endDate = inclusiveAllDayEnd(start.date, endDate);
  } else if (endDate === start.date) {
    endDate = null;
  }

  const description = decodeIcal(getIcalProp(block, "DESCRIPTION") || getIcalParamProp(block, "DESCRIPTION"));
  const cleanDescription = description ? stripHtml(description.replace(/\\n/g, " ")).slice(0, 300) : null;
  const url = decodeIcal(getIcalProp(block, "URL") || getIcalParamProp(block, "URL"));
  const costInfo = extractCost(`${name} ${cleanDescription || ""}`);
  const durationDays = endDate ? daysBetween(start.date, endDate) : 0;

  return {
    rrule: getIcalProp(block, "RRULE") || getIcalParamProp(block, "RRULE"),
    allDay,
    durationDays,
    event: {
      name: name.replace(/\\,/g, ",").replace(/\\;/g, ";"),
      description: cleanDescription,
      start_date: start.date,
      end_date: endDate,
      start_time: allDay ? null : start.time,
      end_time: allDay ? null : end?.time || null,
      cost: costInfo?.cost || null,
      cost_min: costInfo?.cost_min ?? null,
      cost_max: costInfo?.cost_max ?? null,
      is_free: costInfo?.is_free || false,
      pricing_notes: costInfo?.pricing_notes ?? null,
      ...extractAge(`${name} ${cleanDescription || ""}`),
      event_type: classifyEventType(name, cleanDescription, start.date, endDate),
      categories: [...defaultCategories],
      source_url: url || null,
      image_url: null,
    },
  };
}

function expandOccurrences(
  parsed: ParsedVevent,
  window?: { start: string; end: string }
): ScrapedEvent[] {
  const { event, rrule, durationDays } = parsed;
  if (!rrule) {
    if (window && !overlapsWindow(event.start_date, event.end_date, window)) return [];
    return [event];
  }

  const rule = parseRrule(rrule);
  if (!rule) {
    if (window && !overlapsWindow(event.start_date, event.end_date, window)) return [];
    return [event];
  }

  const windowStart = window?.start || event.start_date;
  const windowEnd = window?.end || addDaysYmd(event.start_date, 60);
  const until = rule.until && rule.until < windowEnd ? rule.until : windowEnd;
  const dates: string[] = [];
  let cursor = event.start_date;
  let produced = 0;
  let guard = 0;

  while (cursor <= until && produced < (rule.count || MAX_OCCURRENCES) && guard < 400) {
    guard += 1;
    if (matchesRule(cursor, event.start_date, rule) && cursor >= event.start_date) {
      dates.push(cursor);
      produced += 1;
    }
    cursor = addDaysYmd(cursor, 1);
  }

  return dates
    .filter((date) => !window || isDateInWindow(date, windowStart, windowEnd) || (durationDays > 0 && overlapsWindow(date, addDaysYmd(date, durationDays), window)))
    .map((date) => ({
      ...event,
      start_date: date,
      end_date: durationDays > 0 ? addDaysYmd(date, durationDays) : null,
    }));
}

type Rrule = {
  freq: "DAILY" | "WEEKLY" | "MONTHLY";
  interval: number;
  count: number | null;
  until: string | null;
  byday: number[] | null;
};

function parseRrule(raw: string): Rrule | null {
  const parts = Object.fromEntries(
    raw.split(";").map((part) => {
      const [k, v] = part.split("=");
      return [k.toUpperCase(), v];
    })
  );
  const freq = parts.FREQ as Rrule["freq"];
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY") return null;

  const untilRaw = parts.UNTIL || null;
  let until: string | null = null;
  if (untilRaw) {
    const parsed = parseIcalEventDateTime(untilRaw);
    until = parsed?.date || null;
  }

  const dayMap: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  const byday = parts.BYDAY
    ? parts.BYDAY.split(",")
        .map((token) => dayMap[token.replace(/[^A-Z]/g, "").slice(-2)])
        .filter((n) => n !== undefined)
    : null;

  return {
    freq,
    interval: Math.max(1, Number(parts.INTERVAL || 1) || 1),
    count: parts.COUNT ? Number(parts.COUNT) : null,
    until,
    byday: byday && byday.length > 0 ? byday : null,
  };
}

function matchesRule(date: string, start: string, rule: Rrule): boolean {
  const diff = daysBetween(start, date);
  if (diff < 0) return false;

  if (rule.freq === "DAILY") {
    return diff % rule.interval === 0;
  }

  if (rule.freq === "WEEKLY") {
    const weekday = weekdayOf(date);
    if (rule.byday && !rule.byday.includes(weekday)) return false;
    if (!rule.byday && weekday !== weekdayOf(start)) return false;
    const weekDiff = Math.floor(diff / 7);
    return weekDiff % rule.interval === 0;
  }

  // MONTHLY: same day-of-month, every interval months
  if (date.slice(8) !== start.slice(8)) return false;
  const monthDiff =
    (Number(date.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
    (Number(date.slice(5, 7)) - Number(start.slice(5, 7)));
  return monthDiff >= 0 && monthDiff % rule.interval === 0;
}

function overlapsWindow(start: string, end: string | null, window: { start: string; end: string }): boolean {
  const eventEnd = end || start;
  return eventEnd >= window.start && start <= window.end;
}

function daysBetween(start: string, end: string): number {
  const a = Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1, Number(start.slice(8, 10)));
  const b = Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1, Number(end.slice(8, 10)));
  return Math.round((b - a) / 86400000);
}

function weekdayOf(ymd: string): number {
  return new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)))).getUTCDay();
}

function getIcalLine(block: string, prop: string): { value: string; params: string; tzid: string | null } | null {
  const regex = new RegExp(`^${prop}([^:]*):(.*)$`, "mi");
  const match = block.match(regex);
  if (!match) return null;
  const params = match[1] || "";
  const tzidMatch = params.match(/TZID=([^;:]+)/i);
  return { value: match[2].trim(), params: params.toUpperCase(), tzid: tzidMatch ? tzidMatch[1] : null };
}

function getIcalProp(block: string, prop: string): string | null {
  const regex = new RegExp(`^${prop}:(.*)$`, "mi");
  const match = block.match(regex);
  return match ? match[1].trim() : null;
}

function getIcalParamProp(block: string, prop: string): string | null {
  const regex = new RegExp(`^${prop};[^:]*:(.*)$`, "mi");
  const match = block.match(regex);
  return match ? match[1].trim() : null;
}

function decodeIcal(value: string | null): string | null {
  if (!value) return null;
  return value.replace(/\\n/g, " ").replace(/\\,/g, ",").replace(/\\;/g, ";").trim();
}
