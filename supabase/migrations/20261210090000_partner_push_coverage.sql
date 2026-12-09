-- Partner / customer push coverage (2026-12-10)
--
-- Adds only triggers and functions. No existing table, column, policy or RPC is changed.
-- Every push runs inside "exception when others": a failed push never blocks an order,
-- a package request or an offer.
--
-- 1) Package request -> each matched partner gets ONE push per request (even with several items)
-- 2) Partner answers a package request (offer / own price) -> the customer gets a push
--    Customer accepts an offer -> the partner gets a push
-- 3) Customer cancels an order -> the partner gets a push
-- 4) The order's partner is taken from the service table on the server
--    (the app can no longer point an order at another partner)
-- 5) Every push carries {type, id}: tapping it opens the right screen
--    (orders, package requests, chat). The app already understands this since 1.2.2.
--
-- Rollback (in this order):
--   drop trigger if exists request_recipient_push on public.request_recipient;
--   drop trigger if exists request_offer_push on public.request_offer;
--   drop trigger if exists orders_set_owner on public.orders;
--   drop function if exists public.request_recipient_push_trigger();
--   drop function if exists public.request_offer_push_trigger();
--   drop function if exists public.orders_set_owner();
--   drop function if exists public.push_tokens_of(uuid);
--   drop function if exists public.push_send(text[], text, text, jsonb);
--   (messages_after_insert: re-create with the 3-argument push_send call)
--   -- and re-create orders_push_trigger from 20261210090000 "previous version" below.

begin;

-- Active device tokens of a user (null when there are none).
create or replace function public.push_tokens_of(p_user uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select array_agg(distinct token) from public.push_tokens
   where user_id = p_user and coalesce(is_active, true);
$$;
revoke all on function public.push_tokens_of(uuid) from public, anon, authenticated;

-- Same as push_send(tokens, title, body), plus a 'data' object for the tap.
-- The old 3-argument version stays untouched.
create or replace function public.push_send(p_tokens text[], p_title text, p_body text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  i int := 1;
  v_total int;
  v_messages jsonb;
begin
  if p_tokens is null then return; end if;
  v_total := coalesce(array_length(p_tokens, 1), 0);
  while i <= v_total loop
    select jsonb_agg(jsonb_build_object(
             'to', tok, 'title', p_title, 'body', p_body, 'data', coalesce(p_data, '{}'::jsonb),
             'sound', 'toyolsun.wav', 'channelId', 'toyolsun', 'priority', 'high'))
      into v_messages
    from unnest(p_tokens[i:i + 99]) as tok;
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_messages,
      headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb
    );
    i := i + 100;
    if i <= v_total then
      perform pg_sleep(0.35);
    end if;
  end loop;
exception when others then
  raise warning 'push_send failed: %', sqlerrm;
end; $$;
revoke all on function public.push_send(text[], text, text, jsonb) from public, anon, authenticated;

-- 1) Package request: one push per partner per request.
create or replace function public.request_recipient_push_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in
    select n.partner_id, n.request_id, count(*) as items, max(c.event_date) as event_date
      from new_rows n join public.customer_request c on c.id = n.request_id
     where n.partner_id is not null
     group by n.partner_id, n.request_id
  loop
    begin
      perform public.push_send(
        public.push_tokens_of(r.partner_id),
        '📦 Yeni paket sorğusu',
        concat_ws(' · ',
          'Müştəri xidmətinizə uyğun paket istəyir',
          case when r.event_date is not null then to_char(r.event_date, 'DD.MM.YYYY') end,
          'təklif verin!'),
        jsonb_build_object('type', 'request', 'id', r.request_id));
    exception when others then
      raise warning 'request_recipient push failed: %', sqlerrm;
    end;
  end loop;
  return null;
end $$;

drop trigger if exists request_recipient_push on public.request_recipient;
create trigger request_recipient_push
  after insert on public.request_recipient
  referencing new table as new_rows
  for each statement execute function public.request_recipient_push_trigger();

-- 2) Offers: partner answered -> customer; customer accepted -> partner.
create or replace function public.request_offer_push_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_customer uuid;
  v_title    text;
  v_price    bigint := coalesce(new.counter_price, new.price);
begin
  select s.title into v_title from public.service s where s.id = new.service_id;
  if tg_op = 'INSERT'
     or (tg_op = 'UPDATE' and new.status = 'offered'
         and (new.price, new.counter_price) is distinct from (old.price, old.counter_price)) then
    select c.customer_id into v_customer from public.customer_request c where c.id = new.request_id;
    if v_customer is not null then
      perform public.push_send(
        public.push_tokens_of(v_customer),
        '💌 Paketinizə yeni təklif',
        concat_ws(' · ', coalesce(v_title, 'Partnyor'),
          case when v_price is not null then v_price || ' AZN' end),
        jsonb_build_object('type', 'offer', 'id', new.request_id));
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'accepted' and old.status is distinct from 'accepted' then
    perform public.push_send(
      public.push_tokens_of(new.partner_id),
      '🎉 Təklifiniz qəbul olundu',
      concat_ws(' · ', coalesce(v_title, 'Paket sorğusu'),
        case when v_price is not null then v_price || ' AZN' end,
        'müştəri ilə əlaqə saxlayın'),
      jsonb_build_object('type', 'offer_accepted', 'id', new.request_id));
  end if;
  return null;
exception when others then
  raise warning 'request_offer push failed: %', sqlerrm;
  return null;
end $$;

drop trigger if exists request_offer_push on public.request_offer;
create trigger request_offer_push
  after insert or update of status, price, counter_price on public.request_offer
  for each row execute function public.request_offer_push_trigger();

-- 3) Orders: existing pushes unchanged; new: cancellation -> partner.
--    Previous version: identical, minus the 'cancelled' branch, and tokens read directly.
create or replace function public.orders_push_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.service_owner_id is not null then
      perform push_send(
        public.push_tokens_of(new.service_owner_id),
        '🎊 Yeni sifariş!',
        concat_ws(' · ', nullif(new.customer_name, ''), new.service_title, nullif(new.event_date, ''),
          case when new.guests_count is not null then new.guests_count || ' qonaq' end),
        jsonb_build_object('type', 'order', 'id', new.id));
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'contacted' and old.status is distinct from 'contacted' and new.customer_id is not null then
    perform push_send(
      public.push_tokens_of(new.customer_id),
      case new.lang when 'ru' then '✅ Ваша заявка принята' when 'en' then '✅ Your request was accepted' else '✅ Sifarişiniz qəbul olundu' end,
      case new.lang when 'ru' then coalesce(new.service_title, 'Партнёр') || ' скоро свяжется с вами.'
                    when 'en' then coalesce(new.service_title, 'The partner') || ' will contact you soon.'
                    else coalesce(new.service_title, 'Partnyor') || ' tezliklə sizinlə əlaqə saxlayacaq.' end,
      jsonb_build_object('type', 'order_contacted', 'id', new.id));
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from 'cancelled' and new.service_owner_id is not null then
    perform push_send(
      public.push_tokens_of(new.service_owner_id),
      '❌ Sifariş ləğv edildi',
      concat_ws(' · ', nullif(new.customer_name, ''), new.service_title, nullif(new.event_date, '')),
      jsonb_build_object('type', 'order', 'id', new.id));
  end if;
  return null;
exception when others then
  raise warning 'orders_push_trigger failed: %', sqlerrm;
  return null;
end; $$;

-- 4) The order's partner always comes from the service (runs before the push trigger).
create or replace function public.orders_set_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.service_id is null then
    new.service_owner_id := case when tg_op = 'UPDATE' then old.service_owner_id end;
  else
    new.service_owner_id := (select s.owner_id from public.service s where s.id = new.service_id);
    if new.service_owner_id is null and tg_op = 'UPDATE' then
      new.service_owner_id := old.service_owner_id; -- keep history if the service lost its owner
    end if;
  end if;
  return new;
end $$;

drop trigger if exists orders_set_owner on public.orders;
create trigger orders_set_owner
  before insert or update of service_id, service_owner_id on public.orders
  for each row execute function public.orders_set_owner();

-- 5) Chat: same as before, plus the conversation id for the tap.
create or replace function public.messages_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
    c         public.conversations;
    v_to      uuid;
    v_tokens  text[];
    v_title   text;
begin
    update public.conversations
       set last_message    = left(new.body, 200),
           last_message_at = new.created_at,
           customer_unread = customer_unread + case when new.sender_id = partner_id  then 1 else 0 end,
           partner_unread  = partner_unread  + case when new.sender_id = customer_id then 1 else 0 end
     where id = new.conversation_id
    returning * into c;

    v_to := case when new.sender_id = c.customer_id then c.partner_id else c.customer_id end;
    select array_agg(token) into v_tokens from public.push_tokens where user_id = v_to;
    if v_tokens is not null and array_length(v_tokens, 1) > 0 then
        v_title := '💬 ' || coalesce(c.service_title, 'Toy Olsun');
        begin
            perform public.push_send(v_tokens, v_title, left(new.body, 120),
                jsonb_build_object('type', 'message', 'id', new.conversation_id));
        exception when others then
            null; -- a failed push must never block the message
        end;
    end if;
    return new;
end $$;

revoke all on function public.orders_set_owner() from public, anon, authenticated;
revoke all on function public.request_offer_push_trigger() from public, anon, authenticated;
revoke all on function public.request_recipient_push_trigger() from public, anon, authenticated;

commit;
