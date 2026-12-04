-- Run after migrations_manual/p0_7_webhook_secret_vault.sql inside a
-- rolled-back transaction (the queued request is then never sent).
begin;
do $$
declare body jsonb; src text;
begin
  select prosrc into src from pg_proc where oid = 'public.service_pending_notify()'::regprocedure;
  if src ~ '''[A-Za-z0-9_\-]{24,}''' then raise exception 'W1 FAIL: a literal secret is still in the function'; end if;
  if position('vault.decrypted_secrets' in src) = 0 then raise exception 'W1 FAIL: Vault not used'; end if;
  raise notice 'W1 PASS: no secret in the database function';
  insert into public.service (title, category, status, price) values ('zz_h4', 'zzh4', 'pending', 1);
  select convert_from(q.body, 'utf8')::jsonb into body from net.http_request_queue q order by q.id desc limit 1;
  if body ->> 'action' <> 'notify'
     or body ->> 'secret' is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'telegram_notify_secret') then
    raise exception 'W2 FAIL: the request does not carry the new secret';
  end if;
  raise notice 'W2 PASS: a new partner application sends the secret from Vault';
end $$;
rollback;
