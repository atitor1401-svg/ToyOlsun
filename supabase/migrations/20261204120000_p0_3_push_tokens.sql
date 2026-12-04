-- P0-3: push tokens bound to account and device. ADDITIVE ONLY: no existing
-- policy, column or function is removed, so builds 1.2.0 / 1.2.1 keep working.
-- DO NOT apply to production without explicit approval.
-- (The tightening of RLS is a separate, later step:
--  supabase/migrations_manual/p0_3_push_tokens_lockdown.sql)

-- 0) Backup in a closed schema.
create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;
create table if not exists backup.push_tokens_bak_20261202 as table public.push_tokens;
revoke all on table backup.push_tokens_bak_20261202 from public, anon, authenticated;

-- 1) New columns.
alter table public.push_tokens
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists is_active boolean not null default true,
  add column if not exists last_error text,
  add column if not exists device_id text;
create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);

-- 2) Register: binds the token to the caller. A guest (auth.uid() is null)
--    releases the binding; the token stays for general announcements.
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql security definer set search_path = public
as $func$
begin
  if p_token is null or length(p_token) > 200 or p_token !~ '^Expo(nent)?PushToken\[[^]]+\]$' then
    raise exception 'invalid push token' using errcode = '22023';
  end if;
  if p_platform is null or p_platform not in ('ios', 'android', 'web') then
    raise exception 'invalid platform' using errcode = '22023';
  end if;
  insert into public.push_tokens (token, platform, user_id, updated_at, is_active, last_error)
  values (p_token, p_platform, auth.uid(), now(), true, null)
  on conflict (token) do update
    set user_id = auth.uid(), platform = excluded.platform,
        updated_at = now(), is_active = true, last_error = null;
end;
$func$;

-- 3) Unregister: only the current owner can release their token.
create or replace function public.unregister_push_token(p_token text)
returns void
language sql security definer set search_path = public
as $func$
  update public.push_tokens
     set user_id = null, updated_at = now()
   where token = p_token and user_id = auth.uid();
$func$;

revoke all on function public.register_push_token(text, text) from public;
revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text, text) to anon, authenticated;
grant execute on function public.unregister_push_token(text) to authenticated;

-- 4) Tokens pointing at users that no longer exist are switched off (not
--    deleted). The foreign key should make this a no-op.
update public.push_tokens p set is_active = false, updated_at = now()
 where p.user_id is not null
   and not exists (select 1 from auth.users u where u.id = p.user_id);

-- ============================ Rollback ============================
-- drop function if exists public.register_push_token(text, text);
-- drop function if exists public.unregister_push_token(text);
-- drop index if exists public.push_tokens_user_id_idx;
-- alter table public.push_tokens drop column if exists updated_at,
--   drop column if exists is_active, drop column if exists last_error,
--   drop column if exists device_id;
