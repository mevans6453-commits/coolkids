-- CoolKids PR7 audit fixes
-- STOP: Run this SQL in Supabase before testing.
-- Review first. Do not apply until you have read it.
-- This file does not DROP TABLE, DELETE FROM, or TRUNCATE.

-- ============================================================
-- 1. abundance_stars: CoolKids does not read or write this table.
--    Anon (and signed-in users) currently can insert and delete any row.
--    Drop the write policies so anonymous visitors cannot insert or delete.
--    Public read stays in place in case another tool still lists tickers.
-- ============================================================
DROP POLICY IF EXISTS "anon_insert_stars" ON public.abundance_stars;
DROP POLICY IF EXISTS "anon_delete_stars" ON public.abundance_stars;

-- ============================================================
-- 2. venue_suggestions: anonymous inserts must stay pending.
--    The public form does not send status, and the column default is
--    'pending', so the Suggest a Venue flow keeps working.
-- ============================================================
DROP POLICY IF EXISTS "Anyone can submit venue suggestions" ON public.venue_suggestions;
CREATE POLICY "Anyone can submit venue suggestions"
  ON public.venue_suggestions
  FOR INSERT
  TO public
  WITH CHECK (status = 'pending');

-- ============================================================
-- 3. Functions
--    get_user_count() is called only from the signed-in admin dashboard.
--    handle_new_user() is an auth trigger and is not called by the app.
-- ============================================================
REVOKE EXECUTE ON FUNCTION public.get_user_count() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_user_count() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_user_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_count() TO service_role;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM authenticated;

ALTER FUNCTION public.handle_new_user() SET search_path = public;
ALTER FUNCTION public.update_updated_at_column() SET search_path = public;

-- ============================================================
-- 4. Indexes for the 4 unindexed public foreign keys
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_event_suggestions_suggested_by_user_id
  ON public.event_suggestions (suggested_by_user_id);
CREATE INDEX IF NOT EXISTS idx_event_suggestions_venue_id
  ON public.event_suggestions (venue_id);
CREATE INDEX IF NOT EXISTS idx_llm_scrape_usage_venue_id
  ON public.llm_scrape_usage (venue_id);
CREATE INDEX IF NOT EXISTS idx_user_venue_preferences_venue_id
  ON public.user_venue_preferences (venue_id);

-- ============================================================
-- 5. Wrap auth.uid() in the 9 advisor-flagged policies
-- ============================================================
DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
CREATE POLICY "Users can read own profile"
  ON public.profiles FOR SELECT
  USING ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can insert own interactions" ON public.user_event_interactions;
CREATE POLICY "Users can insert own interactions"
  ON public.user_event_interactions FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete own interactions" ON public.user_event_interactions;
CREATE POLICY "Users can delete own interactions"
  ON public.user_event_interactions FOR DELETE
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can view own preferences" ON public.user_venue_preferences;
CREATE POLICY "Users can view own preferences"
  ON public.user_venue_preferences FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert own preferences" ON public.user_venue_preferences;
CREATE POLICY "Users can insert own preferences"
  ON public.user_venue_preferences FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update own preferences" ON public.user_venue_preferences;
CREATE POLICY "Users can update own preferences"
  ON public.user_venue_preferences FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete own preferences" ON public.user_venue_preferences;
CREATE POLICY "Users can delete own preferences"
  ON public.user_venue_preferences FOR DELETE
  USING ((SELECT auth.uid()) = user_id);

-- ============================================================
-- 6. Data cleanup for existing rows
-- ============================================================

-- 6a. Draft published events whose titles match the junk rules
UPDATE public.events
SET status = 'draft',
    updated_at = now()
WHERE status = 'published'
  AND (
    name LIKE '!%'
    OR name ILIKE 'A top-down view of%'
    OR name ILIKE '%annual report%'
    OR length(trim(name)) < 5
    OR lower(trim(name)) IN ('tbd', 'tba', 'n/a', 'na', 'none', 'test', 'event', 'events', 'info', 'more', 'soon', 'closed', 'open', 'home', 'news', 'blog')
    OR name ~* '^(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(st|nd|rd|th)?,?\s*\d{0,4}$'
    OR name ~* '^(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(st|nd|rd|th)?$'
    OR (
      name ~* '(january|february|march|april|may|june|july|august|september|october|november|december)'
      AND name ~* '(@|[0-9]{1,2}(:[0-9]{2})?\s*(am|pm)|[0-9]{4}\s+to\s+)'
      AND regexp_replace(
            regexp_replace(
              regexp_replace(lower(name),
                '(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)',
                '', 'g'),
              '[0-9:@,.\-–—|/ ]|(am|pm|to|through|at)',
              '', 'g'),
            '\s+', '', 'g'
          ) = ''
    )
  );

-- 6b. Flag adult / not-for-kids events. Column is event_type = 'not_for_kids'.
UPDATE public.events
SET event_type = 'not_for_kids',
    not_for_kids_reason = CASE
      WHEN name ~* '\mbar\M' OR coalesce(description, '') ~* '\mbar\M' OR name ~* 'pop-?up bar' THEN 'bar event'
      WHEN name ~* 'cocktail' OR coalesce(description, '') ~* 'cocktail' THEN 'cocktail event'
      WHEN name ~* '\mwine\M' OR coalesce(description, '') ~* '\mwine\M' THEN 'wine event'
      WHEN name ~* 'beer tasting' OR coalesce(description, '') ~* 'beer tasting' THEN 'beer tasting'
      WHEN name ~* '21\s*\+' OR coalesce(description, '') ~* '21\s*\+' THEN '21+ event'
      WHEN name ~* '\mgala\M' THEN 'gala'
      WHEN name ~* 'educators?.{0,3}ball' OR name ~* '\mball\M' THEN 'ball event'
      WHEN name ~* 'support group' OR coalesce(description, '') ~* 'support group' THEN 'support group'
      WHEN name ~* '\mtrivia\M' THEN 'trivia'
      WHEN name ~* '\mbingo\M' THEN 'bingo'
      WHEN name ~* 'educator appreciation' THEN 'educator appreciation'
      WHEN name ~* 'blood drive' OR coalesce(description, '') ~* 'blood drive' THEN 'blood drive'
      WHEN name ~* 'for adults' OR coalesce(description, '') ~* 'for adults' THEN 'for adults'
      ELSE 'adult event'
    END,
    updated_at = now()
WHERE status = 'published'
  AND event_type IS DISTINCT FROM 'not_for_kids'
  AND (
    name ~* 'pop-?up bar'
    OR name ~* '\mbar\M'
    OR name ~* 'cocktail'
    OR name ~* '\mwine\M'
    OR name ~* 'beer tasting'
    OR name ~* '21\s*\+'
    OR name ~* '\mgala\M'
    OR name ~* 'educators?.{0,3}ball'
    OR (name ~* '\mball\M' AND name !~* '\m(baseball|basketball|football|softball|volleyball|snowball)\M')
    OR name ~* 'support group'
    OR name ~* '\mtrivia\M'
    OR (
      name ~* '\mbingo\M'
      AND (name || ' ' || coalesce(description, '')) !~* '\m(family|kids|kid-friendly|children|toddler|youth|teen|all ages)\M'
    )
    OR name ~* 'educator appreciation'
    OR name ~* 'blood drive'
    OR name ~* 'for adults'
  )
  AND (
    -- Keep family/kids listings, except adult bingo which is handled above
    (name || ' ' || coalesce(description, '')) !~* '\m(family|kids|kid-friendly|children|toddler|youth|teen|all ages|storytime|puppet)\M'
    OR (
      name ~* '\mbingo\M'
      AND (name || ' ' || coalesce(description, '')) !~* '\m(family|kids|kid-friendly|children|toddler|youth|teen|all ages)\M'
    )
  );

-- 6c. Strip HTML tags and common entities from descriptions
UPDATE public.events
SET description = trim(both FROM regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(description, '<[^>]+>', ' ', 'g'),
            '&nbsp;', ' ', 'gi'),
          '&amp;', '&', 'gi'),
        '&quot;', '"', 'gi'),
      '\s+', ' ', 'g')),
    updated_at = now()
WHERE description IS NOT NULL
  AND (
    description ~ '<[^>]+>'
    OR description ILIKE '%&nbsp;%'
    OR description ILIKE '%&amp;%'
    OR description ILIKE '%elementor%'
  );

-- 6d. Clear placeholder midnight times when the listing never named midnight.
--     start_time is nullable text, so this is safe. Keep explicit NYE / midnight listings.
UPDATE public.events
SET start_time = NULL,
    end_time = CASE
      WHEN end_time ~* '^11:59\s*pm$' THEN NULL
      ELSE end_time
    END,
    updated_at = now()
WHERE start_time IN ('12 AM', '12:00 AM', '12:00:00 AM', '00:00', '00:00:00')
  AND (coalesce(name, '') || ' ' || coalesce(description, '')) !~* '(midnight|12:00\s*a\.?m\.?|12\s*a\.?m\.?|00:00)';
