-- P0-3 LOCKDOWN: stop reading / changing other people's and anonymous tokens
-- directly. Run BY HAND, LATER, once most users have the build that uses
-- register_push_token().
-- Effect on builds 1.2.0 / 1.2.1 after this: they can no longer save a push
-- token (their direct upsert fails silently, nothing blocks the app), so new
-- installs of those builds receive no pushes until they update.
begin;
drop policy if exists "Read own or anonymous token" on public.push_tokens;
drop policy if exists "Update own or anonymous token" on public.push_tokens;
drop policy if exists "Insert own or anonymous token" on public.push_tokens;
drop policy if exists "Read own token" on public.push_tokens;
create policy "Read own token" on public.push_tokens
  for select to authenticated using (user_id = (select auth.uid()));
-- "Delete own token" stays: old builds use it at log-out.
commit;

-- ============================ Rollback ============================
-- drop policy if exists "Read own token" on public.push_tokens;
-- create policy "Read own or anonymous token" on public.push_tokens for select using ((user_id is null) or (auth.uid() = user_id));
-- create policy "Insert own or anonymous token" on public.push_tokens for insert with check ((user_id is null) or (auth.uid() = user_id));
-- create policy "Update own or anonymous token" on public.push_tokens for update using ((user_id is null) or (auth.uid() = user_id)) with check ((user_id is null) or (auth.uid() = user_id));
