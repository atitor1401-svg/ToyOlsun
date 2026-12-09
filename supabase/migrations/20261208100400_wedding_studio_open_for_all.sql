-- Mənim Toyum opened for everyone (sign-in still required). Applied 2026-12-08 with the user's yes.
-- To switch off again (no app build needed): same function with `select false`.
create or replace function public.wedding_studio_open() returns boolean
language sql immutable set search_path = public as $$ select true $$;
