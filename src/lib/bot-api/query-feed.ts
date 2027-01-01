import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Event } from "@/lib/types";
import { PUBLIC_EVENT_SELECT } from "./constants";
import {
  eventOverlapsRange,
  isFeedVisibleEvent,
  matchesCategory,
  matchesKeyword,
  paginateItems,
  toPublicFeedEvent,
  venueFilterIsUuid,
  type BotFeedEvent,
  type BotFeedFilters,
} from "./feed";

const PAGE_SIZE = 1000;

export function createPublicReadClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    throw new Error("Supabase public credentials are not configured");
  }
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function loadPublicFeedEvents(
  supabase: SupabaseClient,
  filters: BotFeedFilters
): Promise<Event[]> {
  const rows: Event[] = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from("events")
      .select(PUBLIC_EVENT_SELECT)
      .eq("status", "published")
      .eq("venue.is_active", true)
      .or(`end_date.gte.${filters.from},and(end_date.is.null,start_date.gte.${filters.from})`)
      .order("start_date", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (filters.audience !== "grown-ups") {
      query = query.neq("event_type", "not_for_kids");
    }
    if (filters.to) {
      query = query.lte("start_date", filters.to);
    }
    if (!filters.includeHours || filters.audience === "grown-ups") {
      query = query.neq("event_type", "hours");
    }
    if (filters.free) {
      query = query.eq("is_free", true);
    }
    if (filters.city) {
      query = query.ilike("venue.city", filters.city);
    }
    if (filters.venue) {
      query = venueFilterIsUuid(filters.venue)
        ? query.eq("venue_id", filters.venue)
        : query.ilike("venue.name", `%${filters.venue}%`);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(error.message);
    }

    const batch = (data ?? []) as unknown as Event[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

export function buildFeedPayload(rows: Event[], filters: BotFeedFilters) {
  const visible = rows
    .filter((row) => isFeedVisibleEvent(row, filters.audience))
    .filter((row) => eventOverlapsRange(row, filters.from, filters.to))
    .filter((row) => (filters.includeHours && filters.audience !== "grown-ups" ? true : row.event_type !== "hours"))
    .filter((row) => (filters.free ? row.is_free : true))
    .filter((row) => (filters.keyword ? matchesKeyword(row, filters.keyword) : true))
    .filter((row) => matchesCategory(row, filters.category ?? null))
    .map((row) => toPublicFeedEvent(row, filters.audience))
    .filter((row): row is BotFeedEvent => row !== null);

  const page = paginateItems(visible, filters.page, filters.limit);
  return {
    ok: true as const,
    generated_at: new Date().toISOString(),
    filters: {
      from: filters.from,
      to: filters.to,
      city: filters.city,
      venue: filters.venue,
      keyword: filters.keyword,
      free: filters.free,
      include_hours: filters.includeHours,
      audience: filters.audience,
      category: filters.category ?? null,
    },
    pagination: {
      page: page.page,
      limit: page.limit,
      total: page.total,
      has_more: page.has_more,
    },
    events: page.items,
  };
}
