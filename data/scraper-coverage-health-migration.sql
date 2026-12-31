-- STOP: Run this SQL in Supabase before testing live scrapes.
-- Additive monitoring table. Does not delete events or venues.

create table if not exists public.venue_scrape_health (
  venue_id uuid primary key references public.venues(id) on delete cascade,
  consecutive_empty_runs integer not null default 0,
  needs_review boolean not null default false,
  last_events_found integer,
  last_run_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

alter table public.venue_scrape_health enable row level security;

revoke all on table public.venue_scrape_health from anon, authenticated;
grant select, insert, update on table public.venue_scrape_health to service_role;

-- Hide junk titles from public listings without deleting the rows.
update public.events
set status = 'draft',
    updated_at = now()
where status = 'published'
  and lower(name) in ('upcoming dates', 'keyboard controls', 'location map');
