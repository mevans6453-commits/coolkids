/**
 * Cross-venue event dedupe.
 *
 * Save used to match only within one venue, so two library rows that share a
 * calendar URL could both insert the same events. This index skips a new
 * event when another venue already has the same or a near-duplicate title
 * on overlapping dates (and time, when both have one) or the same source URL.
 */

export type DedupeEvent = {
  name: string;
  start_date: string;
  end_date?: string | null;
  start_time?: string | null;
  source_url?: string | null;
  venue_id?: string | null;
};

export type DedupeDecision =
  | { duplicate: false }
  | { duplicate: true; reason: string };

const TITLE_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "and",
  "or",
  "for",
  "to",
  "at",
  "in",
  "on",
  "with",
]);

export function normalizeEventTitle(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function significantTitleTokens(name: string): string[] {
  return normalizeEventTitle(name)
    .split(" ")
    .filter((token) => token && !TITLE_STOPWORDS.has(token) && !/^\d+$/.test(token));
}

export function titlesAreNearDuplicates(a: string, b: string): boolean {
  const left = normalizeEventTitle(a);
  const right = normalizeEventTitle(b);
  if (!left || !right) return false;
  if (left === right) return true;

  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  if (shorter.length >= 12 && longer.includes(shorter)) return true;

  const leftTokens = significantTitleTokens(a);
  const rightTokens = significantTitleTokens(b);
  if (leftTokens.length < 2 || rightTokens.length < 2) return false;

  const rightSet = new Set(rightTokens);
  const shared = leftTokens.filter((token) => rightSet.has(token)).length;
  const minSize = Math.min(leftTokens.length, rightTokens.length);
  return shared / minSize >= 0.8;
}

export function eventDateSpan(event: DedupeEvent): { start: string; end: string } {
  const start = event.start_date;
  const end = event.end_date && event.end_date >= start ? event.end_date : start;
  return { start, end };
}

export function datesOverlap(a: DedupeEvent, b: DedupeEvent): boolean {
  const left = eventDateSpan(a);
  const right = eventDateSpan(b);
  return left.start <= right.end && right.start <= left.end;
}

export function normalizeEventTime(time: string | null | undefined): string | null {
  if (!time) return null;
  const trimmed = time.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return trimmed.toLowerCase();
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

export function normalizeSourceUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return url.replace(/#.*$/, "").replace(/\/$/, "").trim() || null;
  }
}

export class EventDedupeIndex {
  private readonly events: DedupeEvent[] = [];
  private readonly bySourceUrl = new Map<string, DedupeEvent>();

  add(event: DedupeEvent): void {
    this.events.push(event);

    const source = normalizeSourceUrl(event.source_url);
    if (source && !this.bySourceUrl.has(source)) {
      this.bySourceUrl.set(source, event);
    }
  }

  addAll(events: DedupeEvent[]): void {
    for (const event of events) this.add(event);
  }

  findDuplicate(event: DedupeEvent, currentVenueId?: string | null): DedupeDecision {
    // Keep each venue's own events. Sister venues and city calendars often
    // share titles or source URLs; those are not duplicates of this venue.
    if (!event.name || !event.start_date) return { duplicate: false };

    const incomingTime = normalizeEventTime(event.start_time);
    const incomingSource = normalizeSourceUrl(event.source_url);

    for (const existing of this.events) {
      if (currentVenueId && existing.venue_id !== currentVenueId) continue;
      if (!datesOverlap(event, existing)) continue;

      const exact = normalizeEventTitle(event.name) === normalizeEventTitle(existing.name);
      if (exact && existing.start_date === event.start_date) {
        // Same venue + same title + same date is an update, not a skip.
        continue;
      }

      const existingSource = normalizeSourceUrl(existing.source_url);
      if (incomingSource && existingSource && incomingSource === existingSource) {
        return { duplicate: true, reason: "source URL already saved for this venue" };
      }

      if (!titlesAreNearDuplicates(event.name, existing.name)) continue;
      const existingTime = normalizeEventTime(existing.start_time);
      if (incomingTime && existingTime && incomingTime !== existingTime) continue;
      return {
        duplicate: true,
        reason: exact
          ? "same title and date already saved for this venue"
          : "near-duplicate title already saved for this venue",
      };
    }

    return { duplicate: false };
  }
}

export function titleDateKey(normalizedTitle: string, startDate: string): string {
  return `${normalizedTitle}::${startDate}`;
}

export function formatSampleEvent(event: {
  name: string;
  start_date: string;
  start_time?: string | null;
}): string {
  const time = event.start_time ? ` ${event.start_time}` : "";
  return `${event.name} (${event.start_date}${time})`;
}
