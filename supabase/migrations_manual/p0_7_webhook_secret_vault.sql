-- P0-7: the webhook secret leaves the body of service_pending_notify.
-- Before running: choose a NEW random value and save it in two places
-- (dashboard only, never in a file):
--   Vault secret            telegram_notify_secret
--   Edge Function secret    TELEGRAM_NOTIFY_SECRET   (same value)
-- and deploy the new telegram-webhook. Run both close together: while they
-- differ, new partner applications are not announced in Telegram.
begin;

do $do$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'telegram_notify_secret') then
    raise exception 'Vault secret telegram_notify_secret is missing: nothing was changed';
  end if;
end $do$;

create or replace function public.service_pending_notify()
returns trigger language plpgsql security definer set search_path = public
as $func$
begin
  perform net.http_post(
    url := 'https://xokarxcpcjvmassjheka.supabase.co/functions/v1/telegram-webhook',
    body := jsonb_build_object(
      'action', 'notify',
      'id', new.id,
      'secret', (select decrypted_secret from vault.decrypted_secrets where name = 'telegram_notify_secret')),
    headers := '{"Content-Type":"application/json"}'::jsonb);
  return null;
exception when others then
  raise warning 'service_pending_notify failed: %', sqlerrm;
  return null;
end;
$func$;
revoke all on function public.service_pending_notify() from public, anon, authenticated;

commit;
