/**
 * Shared event-quality rules used on scrape save, admin save, and public display.
 */

import { decodeHtmlEntities } from "@/lib/html-utils";
import { seniorOrCivicReason } from "@/lib/audience";

const MONTHS =
  "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";
const WEEKDAYS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun";

const SHORT_NON_EVENT = new Set([
  "tbd",
  "tba",
  "n/a",
  "na",
  "none",
  "test",
  "event",
  "events",
  "info",
  "more",
  "soon",
  "closed",
  "open",
  "home",
  "news",
  "blog",
  "upcoming dates",
  "keyboard controls",
  "location map",
  "date & time",
  "date and time",
  "what's up next?",
  "whats up next?",
  "vendor & sponsorship opportunities",
]);

export function sanitizeEventText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const cleaned = decodeHtmlEntities(String(value));
  return cleaned || null;
}

export function junkEventTitleReason(name: string | null | undefined): string | null {
  const raw = (name || "").trim();
  if (!raw) return "empty title";

  if (raw.startsWith("!")) return "image alt text";
  if (/^a top-down view of\b/i.test(raw)) return "image alt text";
  if (/\bannual report\b/i.test(raw)) return "annual report";

  if (isDateOrTimeOnlyTitle(raw)) return "date or time range title";

  const lower = raw.toLowerCase();
  if (SHORT_NON_EVENT.has(lower)) return "short non-event phrase";
  if (raw.length < 5) return "title too short";

  return null;
}

export function isJunkSaveTitle(name: string | null | undefined): boolean {
  return junkEventTitleReason(name) !== null;
}

function isDateOrTimeOnlyTitle(name: string): boolean {
  let leftover = name.toLowerCase();
  leftover = leftover.replace(new RegExp(`\\b(?:${MONTHS})\\b`, "gi"), " ");
  leftover = leftover.replace(new RegExp(`\\b(?:${WEEKDAYS})\\b`, "gi"), " ");
  leftover = leftover.replace(/\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/gi, " ");
  leftover = leftover.replace(/\b(?:am|pm)\b/gi, " ");
  leftover = leftover.replace(/\b(?:to|through|thru|until|and|at)\b/gi, " ");
  leftover = leftover.replace(/\d+(?:st|nd|rd|th)?/g, " ");
  leftover = leftover.replace(/\b(?:st|nd|rd|th)\b/g, " ");
  leftover = leftover.replace(/[@|,.:;–—\-/\\()[\]]+/g, " ");
  leftover = leftover.replace(/\s+/g, " ").trim();
  return leftover.length === 0;
}

const KID_MARKERS = [
  "family",
  "kids",
  "kid-friendly",
  "children",
  "child",
  "toddler",
  "youth",
  "teen",
  "all ages",
  "baby",
  "infant",
  "storytime",
  "story time",
  "puppet",
];

const ADULT_KEYWORDS: [RegExp, string][] = [
  [/\bbar crawl\b/i, "bar crawl"],
  [/\bpub crawl\b/i, "pub crawl"],
  [/\bpop-?up bar\b/i, "pop-up bar"],
  [/\bbar\b/i, "bar event"],
  [/\bbrewery tour\b/i, "brewery"],
  [/\bbeer tasting\b/i, "beer tasting"],
  [/\bwine tasting\b/i, "wine tasting"],
  [/\bwine dinner\b/i, "wine dinner"],
  [/\bwine\b/i, "wine event"],
  [/\bcocktail/i, "cocktail event"],
  [/\bbourbon\b/i, "bourbon/whiskey event"],
  [/\bwhiskey\b/i, "bourbon/whiskey event"],
  [/\bhappy hour\b/i, "happy hour"],
  [/\b21\s*\+/i, "21+ event"],
  [/\b21 and over\b/i, "21+ event"],
  [/\badults only\b/i, "adults only"],
  [/\bfor adults\b/i, "for adults"],
  [/\badult night\b/i, "adult night"],
  [/\badult league\b/i, "adult league"],
  [/\bgala\b/i, "gala"],
  [/\beducators?['’]?\s+ball\b/i, "educators ball"],
  [/\bball\b/i, "ball event"],
  [/\bsupport group\b/i, "support group"],
  [/\btrivia\b/i, "trivia"],
  [/\beducator appreciation\b/i, "educator appreciation"],
  [/\bblood drive\b/i, "blood drive"],
  [/\bgarden club\b/i, "garden club (adult)"],
  [/\bbook club\b/i, "book club (adult)"],
  [/\bquilting\b/i, "quilting group"],
  [/\bknitting group\b/i, "knitting group"],
  [/\baarp\b/i, "AARP/senior program"],
  [/\bfor adults\/seniors\b/i, "adult/senior program"],
  [/\bfor seniors\b/i, "senior program"],
  [/\bretirement\b/i, "retirement event"],
  [/\bmedicare\b/i, "medicare event"],
  [/\bestate planning\b/i, "estate planning"],
  [/\bask the social worker\b/i, "adult social services"],
  [/\bcomedy night\b/i, "adult comedy"],
  [/\bstand-up comedy\b/i, "adult comedy"],
  [/\bkaraoke night\b/i, "karaoke"],
  [/\bdrag show\b/i, "drag show"],
  [/\bopen mic night\b/i, "open mic"],
  [/\bnetworking event\b/i, "networking"],
  [/\bbusiness mixer\b/i, "business event"],
  [/\bchamber of commerce\b/i, "chamber of commerce"],
  [/\bcareer fair\b/i, "career fair"],
  [/\bjob fair\b/i, "job fair"],
  [/\bbrunch\b/i, "adult dining"],
  [/\bdinner series\b/i, "adult dining"],
  [/\brun club\b/i, "adult run club"],
  [/\bboot camp\b/i, "boot camp"],
  [/\btax prep\b/i, "tax preparation"],
  [/\bfinancial planning\b/i, "financial event"],
];

function hasKidMarker(text: string): boolean {
  return KID_MARKERS.some((marker) => text.includes(marker));
}

export function notForKidsReason(
  name: string | null | undefined,
  description?: string | null,
  ageRangeMin?: number | null
): string | null {
  const seniorReason = seniorOrCivicReason({
    name,
    description,
    age_range_min: ageRangeMin ?? null,
  });
  if (seniorReason) return seniorReason;

  const text = `${name || ""} ${description || ""}`.toLowerCase();
  if (!text.trim()) return null;

  if (/\bbingo\b/i.test(text) && !hasKidMarker(text)) {
    return /\badult\b/i.test(text) ? "adult bingo" : "bingo";
  }

  if (hasKidMarker(text)) return null;

  for (const [pattern, reason] of ADULT_KEYWORDS) {
    if (reason === "ball event" && /\b(baseball|basketball|football|softball|volleyball|snowball|ball pit)\b/i.test(text)) {
      continue;
    }
    if (pattern.test(text)) return reason;
  }
  return null;
}

export function isMidnightTime(time: string | null | undefined): boolean {
  if (!time) return false;
  const value = time.trim().toLowerCase().replace(/\./g, "");
  return (
    value === "12 am" ||
    value === "12:00 am" ||
    value === "12:00:00 am" ||
    value === "00:00" ||
    value === "00:00:00" ||
    value === "0:00"
  );
}

export function hasExplicitMidnightMention(text: string | null | undefined): boolean {
  if (!text) return false;
  return /\b(midnight|12:00\s*a\.?m\.?|12\s*a\.?m\.?|00:00)\b/i.test(text);
}

/**
 * All-day feeds often store 00:00 local when no clock time was published.
 * Keep midnight only when the listing itself names that time.
 */
export function normalizeImpliedMidnight(
  time: string | null | undefined,
  ...sources: Array<string | null | undefined>
): string | null {
  if (!time) return null;
  if (!isMidnightTime(time)) return time;
  const combined = sources.filter(Boolean).join(" ");
  return hasExplicitMidnightMention(combined) ? time : null;
}

export function displayStartTime(
  time: string | null | undefined,
  name?: string | null,
  description?: string | null
): string | null {
  return normalizeImpliedMidnight(time, name, description);
}

export function prepareEventForSave<T extends {
  name: string;
  description: string | null;
  start_time: string | null;
  end_time: string | null;
}>(event: T): T {
  const name = sanitizeEventText(event.name) || event.name;
  const description = sanitizeEventText(event.description);
  const start_time = normalizeImpliedMidnight(event.start_time, name, description);
  let end_time = event.end_time;
  if (!start_time && isMidnightTime(event.start_time) && end_time && /11:59\s*pm/i.test(end_time)) {
    end_time = null;
  }
  return { ...event, name, description, start_time, end_time };
}
