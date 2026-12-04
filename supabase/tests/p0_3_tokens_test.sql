-- P0-3 / P0-5 SQL tests (push tokens and outbox). Run as postgres on a BRANCH /
-- COPY or inside a rolled-back transaction.
begin;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'p03_a@test.local', '', now(), now(), now()),
       ('00000000-0000-0000-0000-000000000000', 'a3000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'p03_b@test.local', '', now(), now(), now());
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin perform public.register_push_token('ExponentPushToken[p03test]', 'ios'); end $$;
set local "request.jwt.claims" = '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  perform public.unregister_push_token('ExponentPushToken[p03test]'); -- not B's: ignored
  perform public.register_push_token('ExponentPushToken[p03test]', 'ios');
  begin perform public.register_push_token('not-a-token', 'ios'); exception when others then blocked := true; end;
  if not blocked then raise exception 'P1 FAIL: bad token accepted'; end if;
  raise notice 'P1 PASS: only Expo tokens are accepted';
end $$;
reset role;
do $$ begin
  if (select user_id from public.push_tokens where token = 'ExponentPushToken[p03test]') <> 'a3000000-0000-0000-0000-000000000002'
     or (select count(*) from public.push_tokens where token = 'ExponentPushToken[p03test]') <> 1 then raise exception 'P2 FAIL'; end if;
  raise notice 'P2 PASS: the token moves to the new account only';
  perform public.enqueue_notification('a3000000-0000-0000-0000-000000000001', 't', '{}', 't', 'b', 'p03:a');
  perform public.enqueue_notification('a3000000-0000-0000-0000-000000000001', 't', '{}', 't', 'b', 'p03:a');
  perform public.enqueue_notification('a3000000-0000-0000-0000-000000000002', 't', '{}', 't', 'b', 'p03:b');
  if (select count(*) from public.notification_outbox where dedupe_key like 'p03:%') <> 2 then raise exception 'P3 FAIL'; end if;
  raise notice 'P3 PASS: one notification per key';
  if exists (select 1 from public.notification_tokens((select id from public.notification_outbox where dedupe_key = 'p03:a'))) then raise exception 'P4 FAIL: old account still reachable'; end if;
  if (select count(*) from public.notification_tokens((select id from public.notification_outbox where dedupe_key = 'p03:b'))) <> 1 then raise exception 'P4 FAIL: new account'; end if;
  raise notice 'P4 PASS: push for the old account does not reach the phone';
  perform public.enqueue_notification(null, 't', '{}', 't', 'b', 'p03:all', true, null);
  if (select count(*) from public.notification_tokens((select id from public.notification_outbox where dedupe_key = 'p03:all'), '', 100000))
     <> (select count(*) from public.push_tokens where is_active) then raise exception 'P5 FAIL: broadcast without exclusion misses tokens'; end if;
  raise notice 'P5 PASS: broadcast reaches anonymous tokens too';
end $$;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  begin perform count(*) from public.notification_outbox; exception when others then blocked := true; end;
  if not blocked then raise exception 'P6 FAIL: app can read the outbox'; end if;
  raise notice 'P6 PASS: the outbox is server only';
end $$;
reset role;
rollback;
