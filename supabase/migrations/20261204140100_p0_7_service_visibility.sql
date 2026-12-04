-- P0-7: unapproved services are visible only to their owner; a small rate limit
-- store for public functions. Safe for existing builds: the catalogue asks only
-- for approved services and partners read their own.
-- DO NOT apply to production without explicit approval.
begin;

drop policy if exists "Servisləri hər kəs oxuya bilər" on public.service;
drop policy if exists "Public reads approved services" on public.service;
create policy "Public reads approved services" on public.service
  for select using (status = 'approved' or owner_id = (select auth.uid()));

create table if not exists public.rate_limit_hits (
  key text not null,
  at  timestamptz not null default now()
);
create index if not exists rate_limit_hits_idx on public.rate_limit_hits (key, at);
alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from anon, authenticated;
grant all on public.rate_limit_hits to service_role;

-- true = allowed (and counted).
create or replace function public.check_rate_limit(p_key text, p_max int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = public
as $func$
begin
  perform pg_advisory_xact_lock(hashtext(p_key));
  delete from public.rate_limit_hits where key = p_key and at < now() - make_interval(secs => p_window_seconds);
  if (select count(*) from public.rate_limit_hits where key = p_key) >= p_max then return false; end if;
  insert into public.rate_limit_hits (key) values (p_key);
  return true;
end;
$func$;
revoke all on function public.check_rate_limit(text, int, int) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, int, int) to service_role;

commit;

-- ============================ Rollback ============================
-- drop policy if exists "Public reads approved services" on public.service;
-- create policy "Servisləri hər kəs oxuya bilər" on public.service for select using (true);
-- drop function if exists public.check_rate_limit(text, int, int);
-- drop table if exists public.rate_limit_hits;
