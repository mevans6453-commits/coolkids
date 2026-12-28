-- =============================================================================
-- STOP: Review this SQL before running it in the Supabase SQL Editor.
-- Do NOT apply this to production until Mike has reviewed it.
-- Cool Kids PR 1 — scraper cleanup + RLS hardening
-- =============================================================================
-- What this migration does:
--   1. Resets paid preferred_strategy values so venues retry free strategies.
--   2. Tightens RLS on event_suggestions, events, venues, scrape_runs,
--      and venue_suggestions.
--   3. Optionally drafts  the known junk navigation titles.
--
-- After applying:
--   - Public pages can still read published events and venues.
--   - Anonymous users can still INSERT pending event/venue suggestions.
--   - Admin dashboard writes work when signed in as mevans6453@gmail.com.
--   - Scraper/cron writes use SUPABASE_SERVICE_ROLE_KEY (bypasses RLS).
--   - The 3-report "not for kids" flag goes through /api/events/flag-not-for-kids.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Admin helper (JWT email, not user_metadata)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_coolkids_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT lower(coalesce((SELECT auth.jwt() ->> 'email'), '')) = 'mevans6453@gmail.com';
$$;

REVOKE ALL ON FUNCTION public.is_coolkids_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_coolkids_admin() TO authenticated, anon, service_role;

-- -----------------------------------------------------------------------------
-- 1. Reset paid preferred_strategy values (about 20 venues)
--    firecrawl / firecrawl-json currently 410; apify / apify-chromium currently 401
-- -----------------------------------------------------------------------------
UPDATE public.venues
SET preferred_strategy = NULL
WHERE preferred_strategy IN ('firecrawl', 'firecrawl-json', 'apify', 'apify-chromium');

-- -----------------------------------------------------------------------------
-- 2. Drop existing policies on the tables we are tightening
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('events', 'venues', 'event_suggestions', 'venue_suggestions', 'scrape_runs')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scrape_runs ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 3. events: public read of published rows; admin writes
--    Service role bypasses RLS for scraper/cron/cleanup/report-flagging.
-- -----------------------------------------------------------------------------
CREATE POLICY "Published events are publicly readable"
  ON public.events
  FOR SELECT
  USING (status = 'published' OR (SELECT public.is_coolkids_admin()));

CREATE POLICY "Admin can insert events"
  ON public.events
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.is_coolkids_admin()));

CREATE POLICY "Admin can update events"
  ON public.events
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()))
  WITH CHECK ((SELECT public.is_coolkids_admin()));

CREATE POLICY "Admin can delete events"
  ON public.events
  FOR DELETE
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()));

-- -----------------------------------------------------------------------------
-- 4. venues: public read; admin writes
-- -----------------------------------------------------------------------------
CREATE POLICY "Venues are publicly readable"
  ON public.venues
  FOR SELECT
  USING (true);

CREATE POLICY "Admin can insert venues"
  ON public.venues
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.is_coolkids_admin()));

CREATE POLICY "Admin can update venues"
  ON public.venues
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()))
  WITH CHECK ((SELECT public.is_coolkids_admin()));

CREATE POLICY "Admin can delete venues"
  ON public.venues
  FOR DELETE
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()));

-- -----------------------------------------------------------------------------
-- 5. event_suggestions:
--    anonymous INSERT of pending rows only;
--    SELECT / UPDATE / DELETE restricted to Mike's admin account
-- -----------------------------------------------------------------------------
CREATE POLICY "Anyone can insert pending event suggestions"
  ON public.event_suggestions
  FOR INSERT
  WITH CHECK (status = 'pending' OR status IS NULL);

CREATE POLICY "Admin can read event suggestions"
  ON public.event_suggestions
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()));

CREATE POLICY "Admin can update event suggestions"
  ON public.event_suggestions
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()))
  WITH CHECK ((SELECT public.is_coolkids_admin()));

CREATE POLICY "Admin can delete event suggestions"
  ON public.event_suggestions
  FOR DELETE
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()));

-- -----------------------------------------------------------------------------
-- 6. venue_suggestions: keep public INSERT; restrict reads/deletes to admin
--    (dashboard currently lists submitter emails)
-- -----------------------------------------------------------------------------
CREATE POLICY "Anyone can submit venue suggestions"
  ON public.venue_suggestions
  FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Admin can read venue suggestions"
  ON public.venue_suggestions
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()));

CREATE POLICY "Admin can delete venue suggestions"
  ON public.venue_suggestions
  FOR DELETE
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()));

-- -----------------------------------------------------------------------------
-- 7. scrape_runs: admin read; writes via service role only
-- -----------------------------------------------------------------------------
CREATE POLICY "Admin can read scrape runs"
  ON public.scrape_runs
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_coolkids_admin()));

-- -----------------------------------------------------------------------------
-- 8. OPTIONAL / REVIEW: hide known junk navigation titles from the public site
--    Audit found published upcoming events named Details, Venue, Location Map
--    (Atlanta Botanical Garden, Explore Canton, and similar). Uncomment after
--    reviewing the SELECT below.
-- -----------------------------------------------------------------------------
-- SELECT id, name, venue_id, start_date, status
-- FROM public.events
-- WHERE lower(trim(name)) IN ('details', 'venue', 'location map')
-- ORDER BY name, start_date;

-- UPDATE public.events
-- SET status = 'draft'
-- WHERE status = 'published'
--   AND lower(trim(name)) IN ('details', 'venue', 'location map');
