-- P0-4 CUT-OVER: end of the "bulletin board". Run BY HAND, after
-- 20261204130000_p0_4_request_envelopes.sql and the P0-5 cut-over, together
-- with the release of the new build.
-- Effect on build 1.2.1: customers can still create requests (envelopes are made
-- by the database) and partners see only requests addressed to them, but a 1.2.1
-- partner can no longer send or withdraw offers, and a 1.2.1 customer can no
-- longer accept one, until they update.
begin;

do $do$ begin
  if to_regclass('public.request_recipient') is null or to_regclass('public.notification_outbox') is null then
    raise exception 'Apply the P0-4 and P0-5 migrations first';
  end if;
end $do$;

-- Reading: only addressed requests. No category matching any more.
drop policy if exists cr_select on public.customer_request;
create policy cr_select on public.customer_request for select to authenticated using (
  customer_id = (select auth.uid())
  or exists (select 1 from public.request_recipient r where r.request_id = customer_request.id and r.partner_id = (select auth.uid())));

drop policy if exists cri_select on public.customer_request_item;
create policy cri_select on public.customer_request_item for select to authenticated using (
  exists (select 1 from public.request_recipient r where r.item_id = customer_request_item.id and r.partner_id = (select auth.uid()))
  or exists (select 1 from public.customer_request c where c.id = customer_request_item.request_id and c.customer_id = (select auth.uid())));

drop policy if exists cri_insert on public.customer_request_item;
create policy cri_insert on public.customer_request_item for insert to authenticated with check (
  exists (select 1 from public.customer_request c where c.id = request_id and c.customer_id = (select auth.uid())));

drop policy if exists ro_select on public.request_offer;
create policy ro_select on public.request_offer for select to authenticated using (
  partner_id = (select auth.uid())
  or (status <> 'withdrawn' and exists (select 1 from public.customer_request c
        where c.id = request_offer.request_id and c.customer_id = (select auth.uid()))));

-- Writing offers only through respond_to_recipient() / accept_offer().
drop policy if exists ro_insert on public.request_offer;
drop policy if exists ro_update on public.request_offer;
drop policy if exists ro_delete on public.request_offer;
revoke insert, update, delete on public.request_offer from anon, authenticated;

-- Nothing for guests.
revoke all on public.customer_request, public.customer_request_item, public.request_offer from anon;

revoke execute on function public.partner_serves_category(text) from public, anon, authenticated;
revoke execute on function public.owns_request(bigint) from public, anon, authenticated;

-- New requests are announced by the database, to their recipients only.
create or replace function public.notify_request_recipients()
returns trigger language plpgsql security definer set search_path = public
as $func$
declare
  v_partner uuid;
begin
  for v_partner in select distinct partner_id from public.request_recipient where item_id = new.id loop
    perform public.enqueue_notification(v_partner, 'request', jsonb_build_object('id', new.request_id),
      'Yeni paket sorğusu 📦', 'Xidmətinizə uyğun yeni sorğu var — təklif verin!',
      'request:' || new.request_id || ':' || v_partner);
  end loop;
  return null;
exception when others then
  raise warning 'request push not queued: %', sqlerrm;  -- never blocks the request
  return null;
end;
$func$;
revoke all on function public.notify_request_recipients() from public, anon, authenticated;
-- Triggers fire in name order: this one runs after request_item_fanout.
drop trigger if exists request_item_notify on public.customer_request_item;
create trigger request_item_notify after insert on public.customer_request_item
  for each row execute function public.notify_request_recipients();

commit;

-- ============================ Rollback ============================
-- begin;
-- drop trigger if exists request_item_notify on public.customer_request_item;
-- drop function if exists public.notify_request_recipients();
-- grant execute on function public.partner_serves_category(text), public.owns_request(bigint) to anon, authenticated;
-- grant all on public.customer_request, public.customer_request_item, public.request_offer to anon;
-- grant insert, update, delete on public.request_offer to authenticated;
-- drop policy if exists cr_select on public.customer_request;
-- create policy cr_select on public.customer_request for select using ((customer_id = auth.uid()) or exists (select 1 from public.customer_request_item i where i.request_id = customer_request.id and public.partner_serves_category(i.category)));
-- drop policy if exists cri_select on public.customer_request_item;
-- create policy cri_select on public.customer_request_item for select using (public.owns_request(request_id) or public.partner_serves_category(category));
-- drop policy if exists cri_insert on public.customer_request_item;
-- create policy cri_insert on public.customer_request_item for insert with check (public.owns_request(request_id));
-- drop policy if exists ro_select on public.request_offer;
-- create policy ro_select on public.request_offer for select using ((partner_id = auth.uid()) or public.owns_request(request_id));
-- create policy ro_insert on public.request_offer for insert with check ((partner_id = auth.uid()) and exists (select 1 from public.service s where s.id = request_offer.service_id and s.owner_id = auth.uid()));
-- create policy ro_update on public.request_offer for update using ((partner_id = auth.uid()) or public.owns_request(request_id));
-- create policy ro_delete on public.request_offer for delete to authenticated using (partner_id = auth.uid());
-- commit;
