/**
 * Cross-venue event dedupe.
 *
 * Save used to match only within one venue, so two library rows that share a
 * calendar URL could both insert the same events. This index skips a new
 * event when another venue already has the same normalized title and date
 * (and time, when both have one) or the same source URL.
 */

export type DedupeEvent = {
  name: string;
  start_date: string;
  start_time?: string | null;
  source_url?: string | null;
  venue_id?: string | null;
};

export type DedupeDecision =
  | { duplicate: false }
  | { duplicate: true; reason: string };

export function normalizeEventTitle(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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
  private readonly byTitleDate = new Map<string, DedupeEvent[]>();
  private readonly bySourceUrl = new Map<string, DedupeEvent>();

  add(event: DedupeEvent): void {
    const title = normalizeEventTitle(event.name);
    if (title && event.start_date) {
      const key = titleDateKey(title, event.start_date);
      const list = this.byTitleDate.get(key) || [];
      list.push(event);
      this.byTitleDate.set(key, list);
    }

    const source = normalizeSourceUrl(event.source_url);
    if (source && !this.bySourceUrl.has(source)) {
      this.bySourceUrl.set(source, event);
    }
  }

  addAll(events: DedupeEvent[]): void {
    for (const event of events) this.add(event);
  }

  findDuplicate(event: DedupeEvent, currentVenueId?: string | null): DedupeDecision {
    const source = normalizeSourceUrl(event.source_url);
    if (source) {
      const existing = this.bySourceUrl.get(source);
      if (existing && existing.venue_id !== currentVenueId) {
        return {
          duplicate: true,
          reason: `source URL already saved for another venue`,
        };
      }
      if (existing && !currentVenueId) {
        return { duplicate: true, reason: "source URL already saved" };
      }
    }

    const title = normalizeEventTitle(event.name);
    if (!title || !event.start_date) return { duplicate: false };

    const matches = this.byTitleDate.get(titleDateKey(title, event.start_date)) || [];
    const incomingTime = normalizeEventTime(event.start_time);

    for (const existing of matches) {
      if (currentVenueId && existing.venue_id === currentVenueId) continue;
      const existingTime = normalizeEventTime(existing.start_time);
      if (incomingTime && existingTime && incomingTime !== existingTime) continue;
      return {
        duplicate: true,
        reason: `same title and date already saved${existing.venue_id ? " for another venue" : ""}`,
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
