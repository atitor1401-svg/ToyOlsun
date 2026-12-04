-- P0-5 CUT-OVER: database pushes go through the outbox instead of being sent
-- inside the transaction. Run BY HAND, only after:
--   1. both P0-3 / P0-5 migrations are applied,
--   2. the push-worker Edge Function is deployed,
--   3. two Vault secrets exist (create them in the dashboard, never in a file):
--        project_url        = https://<ref>.supabase.co
--        service_role_key   = the same key the functions see as SUPABASE_SERVICE_ROLE_KEY
-- Roll back: p0_5_cutover_rollback.sql
-- Everything runs in one transaction: either all of it is switched or nothing.
begin;

do $do$
begin
  if (select count(*) from vault.decrypted_secrets where name in ('project_url', 'service_role_key')) <> 2 then
    raise exception 'Vault secrets project_url and service_role_key are missing: nothing was changed';
  end if;
end $do$;

create extension if not exists pg_cron;

-- Wakes the worker. pg_net sends only after the transaction commits.
create or replace function public.kick_push_worker()
returns void
language plpgsql security definer set search_path = public
as $func$
begin
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/push-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
    body := '{}'::jsonb);
exception when others then
  raise warning 'kick_push_worker failed (the schedule will retry): %', sqlerrm;
end;
$func$;

create or replace function public.notification_outbox_kick()
returns trigger language plpgsql security definer set search_path = public
as $func$ begin perform public.kick_push_worker(); return null; end $func$;

drop trigger if exists notification_outbox_kick on public.notification_outbox;
create trigger notification_outbox_kick after insert on public.notification_outbox
  for each statement execute function public.notification_outbox_kick();

-- Chat messages.
create or replace function public.messages_after_insert()
returns trigger language plpgsql security definer set search_path = public
as $func$
declare
  c    public.conversations;
  v_to uuid;
begin
  update public.conversations
     set last_message    = left(new.body, 200),
         last_message_at = new.created_at,
         customer_unread = customer_unread + case when new.sender_id = partner_id  then 1 else 0 end,
         partner_unread  = partner_unread  + case when new.sender_id = customer_id then 1 else 0 end
   where id = new.conversation_id
  returning * into c;

  v_to := case when new.sender_id = c.customer_id then c.partner_id else c.customer_id end;
  begin
    perform public.enqueue_notification(v_to, 'message', jsonb_build_object('id', c.id),
      '💬 ' || coalesce(c.service_title, 'Toy Olsun'), left(new.body, 120), 'message:' || new.id);
  exception when others then
    raise warning 'message push not queued: %', sqlerrm;  -- never blocks the message
  end;
  return new;
end $func$;

-- Orders.
create or replace function public.orders_push_trigger()
returns trigger language plpgsql security definer set search_path = public
as $func$
begin
  if tg_op = 'INSERT' then
    perform public.enqueue_notification(new.service_owner_id, 'order', jsonb_build_object('id', new.id),
      '🎊 Yeni sifariş!',
      concat_ws(' · ', nullif(new.customer_name, ''), new.service_title, nullif(new.event_date, ''),
        case when new.guests_count is not null then new.guests_count || ' qonaq' end),
      'order_new:' || new.id);
  elsif tg_op = 'UPDATE' and new.status = 'contacted' and old.status is distinct from 'contacted' then
    perform public.enqueue_notification(new.customer_id, 'order_contacted', jsonb_build_object('id', new.id),
      case new.lang when 'ru' then '✅ Ваша заявка принята' when 'en' then '✅ Your request was accepted' else '✅ Sifarişiniz qəbul olundu' end,
      case new.lang when 'ru' then coalesce(new.service_title, 'Партнёр') || ' скоро свяжется с вами.'
                    when 'en' then coalesce(new.service_title, 'The partner') || ' will contact you soon.'
                    else coalesce(new.service_title, 'Partnyor') || ' tezliklə sizinlə əlaqə saxlayacaq.' end,
      'order_contacted:' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'orders_push_trigger failed: %', sqlerrm;
  return null;
end $func$;

-- Service approval and the "new partner" announcement.
create or replace function public.service_push_trigger()
returns trigger language plpgsql security definer set search_path = public
as $func$
declare
  v_category text;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    perform public.enqueue_notification(new.owner_id, 'service_approved', jsonb_build_object('id', new.id),
      '🎉 Xidmətiniz təsdiqləndi', coalesce(new.title, 'Xidmətiniz') || ' artıq kataloqda görünür.',
      'service_approved:' || new.id || ':' || txid_current());
    insert into public.service_push_announced (service_id) values (new.id) on conflict do nothing;
    if found then
      v_category := case new.category
        when 'venues' then 'Zallar' when 'artists' then 'Artistlər' when 'dj' then 'DJ'
        when 'media' then 'Foto & Video' when 'cars' then 'VIP Kortej' when 'wedding_dress' then 'Gəlinlik'
        when 'flowers' then 'Gül Dükanı' when 'decor' then 'Dekor' when 'tourism' then 'Bal Ayı' else null end;
      perform public.enqueue_notification(null, 'service', jsonb_build_object('id', new.id),
        '🆕 Yeni partnyor: ' || coalesce(new.title, 'Toy Olsun'),
        coalesce(v_category || ' bölməsində', 'Kataloqda') || ' yeni xidmət əlavə olundu. Baxmaq üçün toxunun.',
        'new_partner:' || new.id, true, new.owner_id);
    end if;
  end if;
  return null;
exception when others then
  raise warning 'service_push_trigger failed: %', sqlerrm;
  return null;
end $func$;

-- Offers (new: there were no pushes for these). Texts reuse existing app labels.
create or replace function public.request_offer_push_trigger()
returns trigger language plpgsql security definer set search_path = public
as $func$
declare
  v_customer uuid;
  v_title    text;
begin
  if tg_op = 'INSERT' then
    select customer_id into v_customer from public.customer_request where id = new.request_id;
    select title into v_title from public.service where id = new.service_id;
    perform public.enqueue_notification(v_customer, 'offer', jsonb_build_object('id', new.request_id),
      '📦 Paketlərim', concat_ws(' · ', v_title, new.price || ' AZN'), 'offer_new:' || new.id);
  elsif new.status is distinct from old.status and new.status in ('accepted', 'declined') then
    perform public.enqueue_notification(new.partner_id, 'offer_' || new.status, jsonb_build_object('id', new.request_id),
      case new.status when 'accepted' then '✓ Qəbul edildi' else 'Rədd edildi' end,
      'Sorğular · ' || new.price || ' AZN', 'offer_' || new.status || ':' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'request_offer_push_trigger failed: %', sqlerrm;
  return null;
end $func$;

drop trigger if exists request_offer_push on public.request_offer;
create trigger request_offer_push after insert or update of status on public.request_offer
  for each row execute function public.request_offer_push_trigger();

revoke all on function public.kick_push_worker() from public, anon, authenticated;
revoke all on function public.notification_outbox_kick() from public, anon, authenticated;
revoke all on function public.request_offer_push_trigger() from public, anon, authenticated;
revoke all on function public.messages_after_insert() from public, anon, authenticated;

-- Every minute: retries and Expo receipts.
select cron.schedule('push-worker', '* * * * *', 'select public.kick_push_worker()');

commit;
