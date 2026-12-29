-- =============================================================================
-- STOP: Review this SQL in the Supabase SQL Editor before running it.
-- Do NOT apply this to production until Mike has reviewed it.
-- This PR does not execute the SQL.
--
-- Cool Kids PR 3 — LLM cache columns + verified venue URL repairs
-- Checked live on 2026-12-28. Only HTTP 200 replacements are included.
-- HTTP 403 responses were treated as bot-blocking, not proof a URL is dead.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Schema for optional LLM content-hash caching and monthly spend tracking
--    Safe to run more than once.
-- -----------------------------------------------------------------------------
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS last_content_hash text;

ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS last_llm_scrape_at timestamptz;

COMMENT ON COLUMN public.venues.last_content_hash IS
  'SHA-256 of cleaned venue page text from the last LLM fallback attempt.';
COMMENT ON COLUMN public.venues.last_llm_scrape_at IS
  'When the optional Claude Haiku fallback last ran for this venue.';

CREATE TABLE IF NOT EXISTS public.llm_scrape_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
  called_at timestamptz NOT NULL DEFAULT now(),
  model text,
  input_tokens integer,
  output_tokens integer,
  estimated_cost_usd numeric(10, 6),
  content_hash text,
  events_found integer
);

CREATE INDEX IF NOT EXISTS idx_llm_scrape_usage_called_at
  ON public.llm_scrape_usage (called_at DESC);

ALTER TABLE public.llm_scrape_usage ENABLE ROW LEVEL SECURITY;

-- Service role bypasses RLS. No anon/authenticated policies are added, so
-- public clients cannot read or write LLM usage rows.

-- -----------------------------------------------------------------------------
-- 2. Verified URL repairs
--    Each replacement returned HTTP 200 on 2026-12-28.
--    Updates only run when the venue still has the known-dead URL, so a
--    later manual fix is not overwritten.
-- -----------------------------------------------------------------------------

-- Canton Theatre
-- Dead: https://explorecantonga.com/things-to-do/arts-culture/canton-theatre/  (HTTP 404)
-- Live: https://explorecantonga.com/downtown-canton/canton-theatre/ (HTTP 200, lists 2027 shows)
-- Note: cantontheatre.com now redirects to an unrelated site and must not be used.
UPDATE public.venues
SET scrape_url = 'https://explorecantonga.com/downtown-canton/canton-theatre/',
    website = COALESCE(website, 'https://explorecantonga.com/downtown-canton/canton-theatre/'),
    preferred_strategy = NULL
WHERE name = 'Canton Theatre'
  AND scrape_url IN (
    'https://explorecantonga.com/things-to-do/arts-culture/canton-theatre/',
    'https://cantontheatre.com/shows/',
    'https://cantontheatre.com/',
    'https://www.cantontheatre.com/'
  );

-- Chattahoochee Nature Center
-- Dead: https://chattnaturecenter.org/programs-events/ (HTTP 404)
-- Live: https://chattnaturecenter.org/all-events/ (HTTP 200)
UPDATE public.venues
SET scrape_url = 'https://chattnaturecenter.org/all-events/',
    preferred_strategy = NULL
WHERE name = 'Chattahoochee Nature Center'
  AND scrape_url = 'https://chattnaturecenter.org/programs-events/';

-- Fernbank Museum of Natural History
-- Dead: https://www.fernbankmuseum.org/calendar/ (HTTP 404)
-- Live: https://www.fernbankmuseum.org/events/calendar-of-events (HTTP 200)
UPDATE public.venues
SET scrape_url = 'https://www.fernbankmuseum.org/events/calendar-of-events',
    preferred_strategy = NULL
WHERE name ILIKE 'Fernbank%'
  AND scrape_url IN (
    'https://www.fernbankmuseum.org/calendar/',
    'https://fernbankmuseum.org/calendar/',
    'https://www.fernbankmuseum.org/calendar'
  );

-- City of Ball Ground Events
-- Dead: https://www.cityofballground.com/events (HTTP 404)
-- Live: https://cityofballground.com/community-events/ (HTTP 200)
UPDATE public.venues
SET scrape_url = 'https://cityofballground.com/community-events/',
    preferred_strategy = NULL
WHERE name = 'City of Ball Ground Events'
  AND scrape_url IN (
    'https://www.cityofballground.com/events',
    'https://cityofballground.com/events',
    'https://www.cityofballground.com/events/',
    'https://cityofballground.com/events/'
  );

-- Forsyth County Parks
-- Dead: https://www.forsythco.com/Departments-Offices/Parks-Recreation/Events (HTTP 404)
-- Live: https://www.forsythco.com/government/departments/parks-recreation/activities-events/special-events/ (HTTP 200)
UPDATE public.venues
SET scrape_url = 'https://www.forsythco.com/government/departments/parks-recreation/activities-events/special-events/',
    preferred_strategy = NULL
WHERE name = 'Forsyth County Parks'
  AND scrape_url = 'https://www.forsythco.com/Departments-Offices/Parks-Recreation/Events';

-- The Holler
-- Dead: https://thehollercanton.com/entertainment (HTTP 404)
-- Live: https://thehollercanton.com/ (HTTP 200)
UPDATE public.venues
SET scrape_url = 'https://thehollercanton.com/',
    preferred_strategy = NULL
WHERE name = 'The Holler'
  AND scrape_url IN (
    'https://thehollercanton.com/entertainment',
    'https://www.thehollercanton.com/entertainment'
  );

-- -----------------------------------------------------------------------------
-- 3. Optional reactivation candidates (review carefully)
--    Georgia Aquarium was deactivated because /events/ was missing.
--    https://www.georgiaaquarium.org/events/ is still HTTP 404.
--    https://www.georgiaaquarium.org/event-calendar/ returned HTTP 200.
--    Leave commented until Mike decides the calendar is useful for families.
-- -----------------------------------------------------------------------------
-- UPDATE public.venues
-- SET scrape_url = 'https://www.georgiaaquarium.org/event-calendar/',
--     website = 'https://www.georgiaaquarium.org',
--     is_active = true,
--     preferred_strategy = NULL
-- WHERE name = 'Georgia Aquarium';

-- Not reactivated:
--   Elm Street Cultural Arts Village — TLS certificate failed on 2026-12-28
--   Explore Canton Events — still a duplicate of other Canton event pages
--   Children's Museum of Atlanta — events URL returned HTTP 403
--   INK Children's Museum — inkmuseum.com currently serves a parked-domain lander

-- -----------------------------------------------------------------------------
-- 4. Review queries
-- -----------------------------------------------------------------------------
SELECT name, scrape_url, is_active, last_content_hash, last_llm_scrape_at
FROM public.venues
WHERE name IN (
  'Canton Theatre',
  'Chattahoochee Nature Center',
  'Fernbank Museum of Natural History',
  'City of Ball Ground Events',
  'Forsyth County Parks',
  'The Holler',
  'Georgia Aquarium'
)
ORDER BY name;
