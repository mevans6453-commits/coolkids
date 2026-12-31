import type { Event } from "@/lib/types";

export type AudienceFields = {
  name?: string | null;
  description?: string | null;
  not_for_kids_reason?: string | null;
  age_range_min?: number | null;
  age_range_max?: number | null;
};

const SENIOR_OR_CIVIC_PATTERNS: Array<[RegExp, string]> = [
  [/\b55\s*\+/i, "55+ program"],
  [/\b50\s*\+/i, "50+ program"],
  [/\bages?\s*5[05]\b/i, "age 50+ program"],
  [/\b5[05]\s*(and|&)\s*(over|older|up)\b/i, "age 50+ program"],
  [/\bsenior center\b/i, "senior center"],
  [/\bseniors?\b/i, "senior program"],
  [/\baarp\b/i, "AARP"],
  [/\bmedicare\b/i, "Medicare"],
  [/\bretirement\s+(seminar|planning|workshop|class|course|event)\b/i, "retirement seminar"],
  [/\bactive[- ]adult\b/i, "active adult"],
  [/\bgolden[- ](age|years)\b/i, "golden age club"],
  [/\bbrainercize\b/i, "Brainercize"],
  [/\bchair yoga\b/i, "chair yoga"],
  [/\bsupport group\b/i, "support group"],
  [/\bgrief\b/i, "grief support"],
  [/\bcity council\b/i, "city council"],
  [/\bcounty commission\b/i, "county commission"],
  [/\bboard of commissioners\b/i, "board of commissioners"],
  [/\bplanning commission\b/i, "planning commission"],
  [/\btown hall meeting\b/i, "town hall meeting"],
];

const SENIOR_REASON_TOKENS = [
  "senior",
  "aarp",
  "medicare",
  "retirement",
  "support group",
];

function audienceText(event: AudienceFields): string {
  return [event.name, event.description, event.not_for_kids_reason]
    .filter(Boolean)
    .join(" ");
}

function isHighSchoolSeniorMention(text: string): boolean {
  return /\b(high school senior|senior year|senior night)\b/i.test(text);
}

/** Deterministic senior/civic hide rule used by listings, feeds, and tests. */
export function seniorOrCivicReason(event: AudienceFields): string | null {
  if (typeof event.age_range_min === "number" && event.age_range_min >= 50) {
    return "age 50+ program";
  }

  const reason = (event.not_for_kids_reason || "").toLowerCase();
  if (SENIOR_REASON_TOKENS.some((token) => reason.includes(token))) {
    return event.not_for_kids_reason || "senior program";
  }

  const text = audienceText(event);
  if (!text.trim()) return null;

  for (const [pattern, label] of SENIOR_OR_CIVIC_PATTERNS) {
    if (!pattern.test(text)) continue;
    if (label === "senior program" && isHighSchoolSeniorMention(text)) continue;
    return label;
  }

  return null;
}

export function isSeniorOrCivicEvent(event: AudienceFields): boolean {
  return seniorOrCivicReason(event) !== null;
}

export function collapseNearDuplicateEvents<T extends Pick<Event, "id" | "name" | "venue_id" | "start_date">>(
  events: T[]
): T[] {
  const seen = new Set<string>();
  const kept: T[] = [];

  for (const event of events) {
    const key = nearDuplicateKey(event);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(event);
  }

  return kept;
}

export function nearDuplicateKey(
  event: Pick<Event, "name" | "venue_id" | "start_date">
): string {
  const name = event.name
    .toLowerCase()
    .replace(/aaac\s*event\s*-?\s*/g, "")
    .replace(/\bat\b/g, " ")
    .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${event.venue_id}|${event.start_date}|${name}`;
}
