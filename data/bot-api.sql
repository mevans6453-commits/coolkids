-- =============================================================================
-- STOP: Run this SQL in Supabase before testing
-- Cool Kids bot / agent API support
-- =============================================================================
-- What this does:
--   1. Creates a private rate-limit table used by the public event submission API.
--   2. Adds indexes that keep duplicate checks and pending-queue caps cheap.
--
-- Safety:
--   - Idempotent: safe to run more than once.
--   - No DROP TABLE, DELETE, or TRUNCATE.
--   - RLS is enabled on the new table.
--   - Anonymous and signed-in users get no access to the new table.
--   - Existing event_suggestions insert rules stay the same.
--
-- After running:
--   - GET /api/v1/events works with the public anon key (no SQL required for reads).
--   - POST /api/v1/events/submit needs this table plus SUPABASE_SERVICE_ROLE_KEY.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Rate-limit hits for the public submission endpoint
--    Stores a hash of the caller IP, never the raw IP or any contact details.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bot_api_hits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_hash text NOT NULL,
  route text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.bot_api_hits IS
  'Server-only request log for public bot API rate limits. Not readable by anon or authenticated users.';

CREATE INDEX IF NOT EXISTS idx_bot_api_hits_route_ip_created
  ON public.bot_api_hits (route, ip_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bot_api_hits_created_at
  ON public.bot_api_hits (created_at DESC);

ALTER TABLE public.bot_api_hits ENABLE ROW LEVEL SECURITY;

-- No policies for anon or authenticated: RLS denies those roles by default.
-- The submission API uses the service-role key, which bypasses RLS.

REVOKE ALL ON TABLE public.bot_api_hits FROM PUBLIC;
REVOKE ALL ON TABLE public.bot_api_hits FROM anon;
REVOKE ALL ON TABLE public.bot_api_hits FROM authenticated;
GRANT SELECT, INSERT ON TABLE public.bot_api_hits TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Helpful indexes for duplicate detection and the pending-submission cap
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_event_suggestions_status_created
  ON public.event_suggestions (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_suggestions_status_date
  ON public.event_suggestions (status, event_date);

CREATE INDEX IF NOT EXISTS idx_event_suggestions_event_url
  ON public.event_suggestions (event_url);

CREATE INDEX IF NOT EXISTS idx_events_source_url
  ON public.events (source_url);

CREATE INDEX IF NOT EXISTS idx_events_start_date_status
  ON public.events (status, start_date);
