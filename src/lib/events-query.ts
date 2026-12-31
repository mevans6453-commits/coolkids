import { supabase } from "@/lib/supabase";
import type { Event } from "@/lib/types";
import { parseEventSlugSuffix, uuidPrefixRange, eventSlug } from "@/lib/event-slug";
import { isGrownUpEvent, isPublicEvent } from "@/lib/event-visibility";

const PAGE_SIZE = 1000;
const EVENT_SELECT = "*, venue:venues(*)";

export async function fetchEventBySlug(slug: string): Promise<Event | null> {
  const suffix = parseEventSlugSuffix(slug);
  if (!suffix) return null;
  const range = uuidPrefixRange(suffix);
  if (!range) return null;

  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .gte("id", range.min)
    .lte("id", range.max)
    .limit(10);

  if (error || !data || data.length === 0) return null;

  const events = data as Event[];
  const exact = events.find((event) => eventSlug(event) === slug.toLowerCase());
  const match = exact ?? events.find((event) => event.id.replace(/-/g, "").startsWith(suffix));
  if (!match || !isPublicEvent(match)) return null;
  return match;
}

export async function fetchGrownUpEventBySlug(slug: string): Promise<Event | null> {
  const suffix = parseEventSlugSuffix(slug);
  if (!suffix) return null;
  const range = uuidPrefixRange(suffix);
  if (!range) return null;

  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .gte("id", range.min)
    .lte("id", range.max)
    .limit(10);

  if (error || !data || data.length === 0) return null;

  const events = data as Event[];
  const exact = events.find((event) => eventSlug(event) === slug.toLowerCase());
  const match = exact ?? events.find((event) => event.id.replace(/-/g, "").startsWith(suffix));
  if (!match || !isGrownUpEvent(match)) return null;
  return match;
}

export async function fetchAllPublicEvents(
  select = "id, name, description, updated_at, start_date, status, event_type, not_for_kids_reason, age_range_min, age_range_max"
): Promise<Array<Pick<Event, "id" | "name" | "updated_at" | "start_date" | "status" | "event_type">>> {
  const rows: Array<Pick<Event, "id" | "name" | "updated_at" | "start_date" | "status" | "event_type">> = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("events")
      .select(select)
      .eq("status", "published")
      .neq("event_type", "not_for_kids")
      .order("start_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      console.error("[events-query] Failed to page public events:", error.message);
      break;
    }
    const batch = (data ?? []) as unknown as Array<Pick<Event, "id" | "name" | "updated_at" | "start_date" | "status" | "event_type" | "description" | "not_for_kids_reason" | "age_range_min" | "age_range_max">>;
    rows.push(...batch.filter((event) => isPublicEvent(event)));
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

export async function fetchAllGrownUpEvents(
  select = "id, name, description, updated_at, start_date, status, event_type, not_for_kids_reason, age_range_min, age_range_max, categories"
): Promise<Array<Pick<Event, "id" | "name" | "updated_at" | "start_date" | "status" | "event_type" | "not_for_kids_reason">>> {
  const rows: Array<Pick<Event, "id" | "name" | "updated_at" | "start_date" | "status" | "event_type" | "not_for_kids_reason">> = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("events")
      .select(select)
      .eq("status", "published")
      .order("start_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      console.error("[events-query] Failed to page grown-up events:", error.message);
      break;
    }
    const batch = (data ?? []) as unknown as Array<Pick<Event, "id" | "name" | "description" | "updated_at" | "start_date" | "status" | "event_type" | "not_for_kids_reason" | "age_range_min" | "age_range_max" | "categories">>;
    rows.push(...batch.filter((event) => isGrownUpEvent(event)));
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

export async function fetchUpcomingPublicEvents(today: string): Promise<Event[]> {
  const rows: Event[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("events")
      .select("*, venue:venues!inner(*)")
      .eq("status", "published")
      .eq("venue.is_active", true)
      .neq("event_type", "not_for_kids")
      .or(`end_date.gte.${today},and(end_date.is.null,start_date.gte.${today})`)
      .order("start_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      console.error("[events-query] Failed to page upcoming public events:", error.message);
      break;
    }
    const batch = ((data ?? []) as Event[]).filter((event) => isPublicEvent(event));
    rows.push(...batch);
    if ((data ?? []).length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

export async function fetchUpcomingGrownUpEvents(today: string): Promise<Event[]> {
  const rows: Event[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("events")
      .select("*, venue:venues!inner(*)")
      .eq("status", "published")
      .eq("venue.is_active", true)
      .or(`end_date.gte.${today},and(end_date.is.null,start_date.gte.${today})`)
      .order("start_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      console.error("[events-query] Failed to page upcoming grown-up events:", error.message);
      break;
    }
    const batch = ((data ?? []) as Event[]).filter((event) => isGrownUpEvent(event));
    rows.push(...batch);
    if ((data ?? []).length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

export async function fetchCalendarEvents(options: {
  startDate: string;
  endDate: string;
  city?: string;
  venue?: string;
}): Promise<Event[]> {
  const rows: Event[] = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from("events")
      .select("*, venue:venues!inner(*)")
      .eq("status", "published")
      .eq("venue.is_active", true)
      .neq("event_type", "not_for_kids")
      .neq("event_type", "hours")
      .lte("start_date", options.endDate)
      .or(`end_date.gte.${options.startDate},and(end_date.is.null,start_date.gte.${options.startDate})`)
      .order("start_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (options.city) {
      query = query.ilike("venue.city", options.city);
    }
    if (options.venue) {
      const venueFilter = options.venue.trim();
      const isUuid = /^[0-9a-f-]{36}$/i.test(venueFilter);
      query = isUuid
        ? query.eq("venue_id", venueFilter)
        : query.ilike("venue.name", `%${venueFilter}%`);
    }

    const { data, error } = await query;
    if (error) {
      console.error("[events-query] Failed to page calendar events:", error.message);
      break;
    }
    const batch = ((data ?? []) as Event[]).filter((event) => isPublicEvent(event));
    rows.push(...batch);
    if ((data ?? []).length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

export async function fetchGrownUpCalendarEvents(options: {
  startDate: string;
  endDate: string;
  city?: string;
  venue?: string;
}): Promise<Event[]> {
  const rows: Event[] = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from("events")
      .select("*, venue:venues!inner(*)")
      .eq("status", "published")
      .eq("venue.is_active", true)
      .neq("event_type", "hours")
      .lte("start_date", options.endDate)
      .or(`end_date.gte.${options.startDate},and(end_date.is.null,start_date.gte.${options.startDate})`)
      .order("start_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (options.city) {
      query = query.ilike("venue.city", options.city);
    }
    if (options.venue) {
      const venueFilter = options.venue.trim();
      const isUuid = /^[0-9a-f-]{36}$/i.test(venueFilter);
      query = isUuid
        ? query.eq("venue_id", venueFilter)
        : query.ilike("venue.name", `%${venueFilter}%`);
    }

    const { data, error } = await query;
    if (error) {
      console.error("[events-query] Failed to page grown-up calendar events:", error.message);
      break;
    }
    const batch = ((data ?? []) as Event[]).filter((event) => isGrownUpEvent(event));
    rows.push(...batch);
    if ((data ?? []).length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}
