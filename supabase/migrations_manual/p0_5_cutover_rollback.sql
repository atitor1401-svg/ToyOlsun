-- Restores direct sending exactly as it was in production on 2026-12-04
-- (definitions read with pg_get_functiondef before the change).
begin;
select cron.unschedule('push-worker') where exists (select 1 from cron.job where jobname = 'push-worker');
drop trigger if exists notification_outbox_kick on public.notification_outbox;
drop trigger if exists request_offer_push on public.request_offer;

create or replace function public.messages_after_insert()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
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
            perform public.push_send(v_tokens, v_title, left(new.body, 120));
        exception when others then
            null;
        end;
    end if;
    return new;
end $function$;

create or replace function public.orders_push_trigger()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' then
    if new.service_owner_id is not null then
      perform push_send(
        (select array_agg(distinct token) from push_tokens where user_id = new.service_owner_id),
        '🎊 Yeni sifariş!',
        concat_ws(' · ', nullif(new.customer_name, ''), new.service_title, nullif(new.event_date, ''),
          case when new.guests_count is not null then new.guests_count || ' qonaq' end));
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'contacted' and old.status is distinct from 'contacted' and new.customer_id is not null then
    perform push_send(
      (select array_agg(distinct token) from push_tokens where user_id = new.customer_id),
      case new.lang when 'ru' then '✅ Ваша заявка принята' when 'en' then '✅ Your request was accepted' else '✅ Sifarişiniz qəbul olundu' end,
      case new.lang when 'ru' then coalesce(new.service_title, 'Партнёр') || ' скоро свяжется с вами.'
                    when 'en' then coalesce(new.service_title, 'The partner') || ' will contact you soon.'
                    else coalesce(new.service_title, 'Partnyor') || ' tezliklə sizinlə əlaqə saxlayacaq.' end);
  end if;
  return null;
exception when others then
  raise warning 'orders_push_trigger failed: %', sqlerrm;
  return null;
end; $function$;

create or replace function public.service_push_trigger()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_category text;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    if new.owner_id is not null then
      perform push_send(
        (select array_agg(distinct token) from push_tokens where user_id = new.owner_id),
        '🎉 Xidmətiniz təsdiqləndi',
        coalesce(new.title, 'Xidmətiniz') || ' artıq kataloqda görünür.');
    end if;
    insert into service_push_announced (service_id) values (new.id) on conflict do nothing;
    if found then
      v_category := case new.category
        when 'venues' then 'Zallar' when 'artists' then 'Artistlər' when 'dj' then 'DJ'
        when 'media' then 'Foto & Video' when 'cars' then 'VIP Kortej' when 'wedding_dress' then 'Gəlinlik'
        when 'flowers' then 'Gül Dükanı' when 'decor' then 'Dekor' when 'tourism' then 'Bal Ayı' else null end;
      perform push_send(
        (select array_agg(distinct token) from push_tokens where user_id is distinct from new.owner_id),
        '🆕 Yeni partnyor: ' || coalesce(new.title, 'Toy Olsun'),
        coalesce(v_category || ' bölməsində', 'Kataloqda') || ' yeni xidmət əlavə olundu. Baxmaq üçün toxunun.');
    end if;
  end if;
  return null;
exception when others then
  raise warning 'service_push_trigger failed: %', sqlerrm;
  return null;
end; $function$;
commit;
