-- STOP: Run this SQL in Supabase before testing.
-- Additive URL repairs only. No venue or event deletes.

update public.venues
set scrape_url = 'https://brscenic.com/',
    updated_at = now()
where name = 'Blue Ridge Scenic Railway'
  and scrape_url = 'https://brscenic.com/ride-with-us/';

update public.venues
set scrape_url = 'https://www.atlanticstation.com/events-entertainment/',
    updated_at = now()
where name = 'Atlantic Station'
  and scrape_url = 'https://atlanticstation.com/happenings/';

update public.venues
set scrape_url = 'https://explorecantonga.com/events/',
    updated_at = now()
where name = 'Etowah River Park'
  and scrape_url is null;
