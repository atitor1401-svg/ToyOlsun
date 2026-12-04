-- P0-1: User role — server-side model and protection.
-- Branch: fix/prod-stabilization. Reversible (see "Rollback" at the bottom).
-- DO NOT apply to production without explicit approval. Apply on a Supabase
-- branch, or run supabase/tests/p0_1_role_test.sql first.
--
-- Prereq to verify BEFORE enabling on prod (NOT verified here — Supabase not
-- connected): every partner user has profiles.role = 'partner' (no NULL/other),
-- otherwise is_partner() would block them from inserting their services.

-- 0) Backup profiles into a CLOSED schema (never exposed through the API).
create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;
create table if not exists backup.profiles_bak_20261202 as table public.profiles;
revoke all on table backup.profiles_bak_20261202 from public, anon, authenticated;

-- 1) role may only be 'customer' or 'partner'. NOT VALID: existing rows are not
--    re-checked (migration never fails on legacy data), but new writes are.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('customer', 'partner')) not valid;

-- 2) Forbid changing role from the API. Only service_role / DB owners may.
-- SECURITY INVOKER (not DEFINER): current_user must be the role performing the
-- UPDATE (authenticated for app users), otherwise the current_user check below
-- would always see the owner (postgres) and the protection would never trigger.
create or replace function public.profiles_block_role_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $func$
begin
  if new.role is distinct from old.role then
    if auth.role() = 'service_role' or current_user in ('postgres', 'supabase_admin') then
      return new;
    end if;
    raise exception 'Changing role is not allowed' using errcode = '42501';
  end if;
  return new;
end;
$func$;

drop trigger if exists trg_profiles_block_role_change on public.profiles;
create trigger trg_profiles_block_role_change
  before update on public.profiles
  for each row execute function public.profiles_block_role_change();

-- 3) Role helpers (read the caller's own role).
create or replace function public.is_partner()
returns boolean language sql security definer stable set search_path = public
as $func$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'partner'); $func$;

create or replace function public.is_customer()
returns boolean language sql security definer stable set search_path = public
as $func$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'customer'); $func$;

-- 4) Enforce role on inserts WITHOUT touching existing policies.
--    RESTRICTIVE policies are ANDed with the existing (ownership) policies, so
--    ownership rules stay and a role requirement is added on top.
--    Partner-only inserts:
drop policy if exists p01_service_partner_only on public.service;
create policy p01_service_partner_only on public.service
  as restrictive for insert to authenticated with check (public.is_partner());

drop policy if exists p01_service_package_partner_only on public.service_package;
create policy p01_service_package_partner_only on public.service_package
  as restrictive for insert to authenticated with check (public.is_partner());

drop policy if exists p01_service_busy_dates_partner_only on public.service_busy_dates;
create policy p01_service_busy_dates_partner_only on public.service_busy_dates
  as restrictive for insert to authenticated with check (public.is_partner());

drop policy if exists p01_service_video_partner_only on public.service_video;
create policy p01_service_video_partner_only on public.service_video
  as restrictive for insert to authenticated with check (public.is_partner());

--    Customer-only inserts (package requests):
drop policy if exists p01_customer_request_customer_only on public.customer_request;
create policy p01_customer_request_customer_only on public.customer_request
  as restrictive for insert to authenticated with check (public.is_customer());

drop policy if exists p01_customer_request_item_customer_only on public.customer_request_item;
create policy p01_customer_request_item_customer_only on public.customer_request_item
  as restrictive for insert to authenticated with check (public.is_customer());

-- 5) Revoke EXECUTE on internal functions from everyone but service_role.
revoke execute on function public.messages_after_insert() from public, anon, authenticated;
revoke execute on function public.service_pending_notify() from public, anon, authenticated;
revoke execute on function public.images_needing_thumbs(integer) from public, anon, authenticated;

-- 6) Validate the role CHECK against existing rows, and lock down the helper
--    functions so only authenticated (and the owner) can call them — they are
--    used inside the RLS policies above.
alter table public.profiles validate constraint profiles_role_check;
revoke execute on function public.is_partner() from public, anon;
revoke execute on function public.is_customer() from public, anon;
grant execute on function public.is_partner() to authenticated;
grant execute on function public.is_customer() to authenticated;

-- ============================ Rollback ============================
-- drop policy if exists p01_service_partner_only on public.service;
-- drop policy if exists p01_service_package_partner_only on public.service_package;
-- drop policy if exists p01_service_busy_dates_partner_only on public.service_busy_dates;
-- drop policy if exists p01_service_video_partner_only on public.service_video;
-- drop policy if exists p01_customer_request_customer_only on public.customer_request;
-- drop policy if exists p01_customer_request_item_customer_only on public.customer_request_item;
-- drop trigger if exists trg_profiles_block_role_change on public.profiles;
-- drop function if exists public.profiles_block_role_change();
-- drop function if exists public.is_partner();
-- drop function if exists public.is_customer();
-- alter table public.profiles drop constraint if exists profiles_role_check;
-- -- Restore prior EXECUTE grants only if they existed before:
-- -- grant execute on function public.images_needing_thumbs(integer) to anon, authenticated;
-- -- backup.profiles_bak_20261202 can be dropped once no longer needed.
