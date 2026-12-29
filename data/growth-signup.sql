-- Cool Kids growth signup
-- STOP: Run this SQL in Supabase before testing the newsletter forms.
-- This does not drop tables, delete rows, or truncate anything.
-- The subscribers table already exists. These statements only add
-- a safe public INSERT path and an optional source column.

alter table subscribers
  add column if not exists source text;

-- The current policy blocks every anon/authenticated action, including inserts.
-- Keep reads locked down, and allow visitors to add their own email.
do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'subscribers'
      and policyname = 'Anyone can subscribe to the newsletter'
  ) then
    create policy "Anyone can subscribe to the newsletter"
      on subscribers
      for insert
      to anon, authenticated
      with check (
        email is not null
        and length(trim(email)) > 3
        and email like '%@%'
      );
  end if;
end $$;

comment on column subscribers.source is
  'Where the signup form was submitted from, such as footer, weekend, or event.';
