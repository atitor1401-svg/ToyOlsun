-- Global switch for "Mənim Toyum". Applied 2026-12-08.
-- false = beta only (wedding_beta_users); true = everyone (sign-in still required).
-- To open for all users (no app build needed):
--   create or replace function public.wedding_studio_open() returns boolean language sql immutable set search_path = public as $$ select true $$;
create function public.wedding_studio_open() returns boolean
language sql immutable set search_path = public as $$ select false $$;
revoke all on function public.wedding_studio_open() from public;
grant execute on function public.wedding_studio_open() to anon, authenticated;

create or replace function public.wedding_studio_access() returns boolean
language sql stable security definer set search_path = public as $$
  select (select auth.uid()) is not null and (
    public.wedding_studio_open()
    or exists (select 1 from public.wedding_beta_users b where b.user_id = (select auth.uid())))
$$;
revoke all on function public.wedding_studio_access() from public, anon;
grant execute on function public.wedding_studio_access() to authenticated;
