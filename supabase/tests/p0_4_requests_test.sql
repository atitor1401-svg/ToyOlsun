-- P0-4 SQL tests. Run as postgres on a BRANCH / COPY after applying, in order:
-- P0-1, P0-3, P0-5 (outbox), 20261204130000_p0_4_request_envelopes.sql and
-- migrations_manual/p0_4_cutover.sql. A failing test raises; everything is
-- rolled back at the end. The category 'p04test' keeps real partners out.
begin;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, '', now(), now(), now()
from (values ('a4000000-0000-0000-0000-000000000001', 'p04_c@test.local'),
             ('a4000000-0000-0000-0000-000000000002', 'p04_p1@test.local'),
             ('a4000000-0000-0000-0000-000000000003', 'p04_p2@test.local'),
             ('a4000000-0000-0000-0000-000000000004', 'p04_new@test.local')) u(id, email);
insert into public.profiles (id, role) values
  ('a4000000-0000-0000-0000-000000000001', 'customer'),
  ('a4000000-0000-0000-0000-000000000002', 'partner'),
  ('a4000000-0000-0000-0000-000000000003', 'partner'),
  ('a4000000-0000-0000-0000-000000000004', 'partner')
on conflict (id) do update set role = excluded.role;
insert into public.service (owner_id, title, category, status, price, phone) values
  ('a4000000-0000-0000-0000-000000000002', 'P1', 'p04test', 'approved', 1, '+994500000001'),
  ('a4000000-0000-0000-0000-000000000003', 'P2', 'p04test', 'approved', 1, '+994500000002');

-- ===== customer: T1 create, T2 idempotent, T3 nothing visible before an answer =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare a jsonb; b jsonb; k uuid := gen_random_uuid(); items jsonb := '[{"category":"p04test","max_price":100}]';
begin
  a := public.create_request(null, 'n', items, k);
  if (a->>'recipients_count')::int <> 2 then raise exception 'T1 FAIL: %', a; end if;
  raise notice 'T1 PASS: two recipients';
  b := public.create_request(null, 'n', items, k);
  if a->>'request_id' <> b->>'request_id' or (b->>'recipients_count')::int <> 2 then raise exception 'T2 FAIL: %', b; end if;
  if (select count(*) from public.customer_request_item where request_id = (a->>'request_id')::bigint) <> 1 then raise exception 'T2 FAIL: duplicate items'; end if;
  raise notice 'T2 PASS: idempotent';
  if exists (select 1 from public.get_my_request_offers((a->>'request_id')::bigint)) then raise exception 'T3 FAIL: pending visible'; end if;
  if exists (select 1 from public.request_recipient) then raise exception 'T3 FAIL: pending envelope readable'; end if;
  raise notice 'T3 PASS: pending hidden from the customer';
  a := public.create_request(null, null, '[{"category":"p04nobody","max_price":5}]', gen_random_uuid());
  if (a->>'recipients_count')::int <> 0 then raise exception 'T4 FAIL: %', a; end if;
  raise notice 'T4 PASS: no matching partner, no envelopes';
  perform set_config('p04.req', (b->>'request_id'), true);
end $$;
reset role;

-- ===== T5 a service added later gets nothing; T6 queued pushes: recipients only =====
insert into public.service (owner_id, title, category, status, price) values ('a4000000-0000-0000-0000-000000000004', 'NEW', 'p04test', 'approved', 1);
do $$ begin
  if exists (select 1 from public.request_recipient where partner_id = 'a4000000-0000-0000-0000-000000000004') then raise exception 'T5 FAIL'; end if;
  if (select count(*) from public.notification_outbox where dedupe_key like 'request:' || current_setting('p04.req') || ':%') <> 2 then raise exception 'T6 FAIL'; end if;
  raise notice 'T5 PASS: later service gets no old request';
  raise notice 'T6 PASS: one queued push per recipient';
  perform set_config('p04.r2', (select id::text from public.request_recipient where partner_id = 'a4000000-0000-0000-0000-000000000003' and request_id = current_setting('p04.req')::bigint), true);
end $$;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000004","role":"authenticated"}';
do $$ begin
  if exists (select 1 from public.customer_request) or exists (select 1 from public.customer_request_item)
     or exists (select 1 from public.get_partner_requests()) then raise exception 'T7 FAIL: new partner sees old requests'; end if;
  raise notice 'T7 PASS: no bulletin board';
end $$;
reset role;

-- ===== partner 1: own envelope only, blocked writes, counter offer =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000002","role":"authenticated"}';
do $$
declare mine bigint; blocked boolean;
begin
  if (select count(*) from public.get_partner_requests()) <> 1 or (select count(*) from public.request_recipient) <> 1 then raise exception 'T8 FAIL'; end if;
  select recipient_id into mine from public.get_partner_requests();
  raise notice 'T8 PASS: only own envelope';
  blocked := false;
  begin perform public.respond_to_recipient(current_setting('p04.r2')::bigint, 'accept'); exception when others then blocked := true; end;
  if not blocked then raise exception 'T9 FAIL: answered a foreign envelope'; end if;
  raise notice 'T9 PASS: foreign envelope refused';
  blocked := false;
  begin update public.request_recipient set client_price = 999 where id = mine; exception when others then blocked := true; end;
  if not blocked then raise exception 'T10 FAIL: client_price changed'; end if;
  raise notice 'T10 PASS: client_price cannot be changed';
  blocked := false;
  begin perform public.create_request(null, null, '[{"category":"p04test","max_price":1}]', gen_random_uuid());
  exception when others then blocked := true; end;
  if not blocked then raise exception 'T11 FAIL: partner created a request'; end if;
  raise notice 'T11 PASS: partner cannot create requests';
  perform public.respond_to_recipient(mine, 'counter', 150, 'hi');
  perform public.respond_to_recipient(mine, 'counter', 150, 'hi');
  if (select count(*) from public.request_offer where recipient_id = mine) <> 1 then raise exception 'T12 FAIL: duplicate offer'; end if;
  raise notice 'T12 PASS: repeated answer makes no duplicate';
  blocked := false;
  begin update public.request_offer set price = 1, status = 'accepted' where recipient_id = mine; exception when others then blocked := true; end;
  if not blocked then raise exception 'T13 FAIL: direct offer update'; end if;
  raise notice 'T13 PASS: offers writable only through functions';
end $$;
reset role;

-- ===== partner 2 accepts; accepted is final =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000003","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  perform public.respond_to_recipient(current_setting('p04.r2')::bigint, 'accept', 5);
  if (select offer_price from public.get_partner_requests()) <> 100 then raise exception 'T14 FAIL: price not the client price'; end if;
  begin perform public.respond_to_recipient(current_setting('p04.r2')::bigint, 'counter', 200); exception when others then blocked := true; end;
  if not blocked then raise exception 'T14 FAIL: accepted answer changed'; end if;
  raise notice 'T14 PASS: accept uses client price and is final';
end $$;
reset role;

-- ===== customer: sees both with phones, accepts exactly one =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare first_id bigint; second_id bigint; blocked boolean := false;
begin
  if (select count(*) from public.get_my_request_offers(current_setting('p04.req')::bigint) where phone is not null) <> 2 then raise exception 'T15 FAIL'; end if;
  raise notice 'T15 PASS: both answers with phone';
  select min(offer_id), max(offer_id) into first_id, second_id from public.get_my_request_offers(current_setting('p04.req')::bigint);
  perform public.accept_offer(first_id);
  perform public.accept_offer(first_id);
  begin perform public.accept_offer(second_id); exception when others then blocked := true; end;
  if not blocked then raise exception 'T16 FAIL: two offers accepted'; end if;
  if (select count(*) from public.request_offer where request_id = current_setting('p04.req')::bigint and status = 'accepted') <> 1
     or (select count(*) from public.request_offer where request_id = current_setting('p04.req')::bigint and status = 'declined') <> 1 then raise exception 'T16 FAIL: states'; end if;
  raise notice 'T16 PASS: exactly one accepted, the other declined';
end $$;
reset role;

-- ===== guests read nothing =====
set local role anon;
set local "request.jwt.claims" = '{"role":"anon"}';
do $$
declare blocked boolean := false;
begin
  begin perform count(*) from public.customer_request; exception when others then blocked := true; end;
  if not blocked then raise exception 'T17 FAIL: anon can query requests'; end if;
  blocked := false;
  begin perform count(*) from public.request_recipient; exception when others then blocked := true; end;
  if not blocked then raise exception 'T17 FAIL: anon can query envelopes'; end if;
  raise notice 'T17 PASS: anon reads nothing';
end $$;
reset role;

-- ===== T18 creation is all-or-nothing: force a failure in the middle =====
create function public.zz_p04_boom_recipient() returns trigger language plpgsql as $b$
begin if new.client_price = 4242 then raise exception 'boom'; end if; return new; end $b$;
create trigger zz_p04_boom before insert on public.request_recipient for each row execute function public.zz_p04_boom_recipient();
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare k uuid := 'b4000000-0000-0000-0000-000000000018'; blocked boolean := false;
begin
  begin perform public.create_request(null, null, '[{"category":"p04nobody","max_price":5},{"category":"p04test","max_price":4242}]', k);
  exception when others then blocked := true; end;
  if not blocked then raise exception 'T18 FAIL: no error'; end if;
  if exists (select 1 from public.customer_request where idempotency_key = k) then raise exception 'T18 FAIL: request left behind'; end if;
  if exists (select 1 from public.customer_request_item where max_price in (4242, 5) and category in ('p04test','p04nobody') and max_price = 4242) then raise exception 'T18 FAIL: line left behind'; end if;
  blocked := false;
  begin perform public.create_request(null, null, '[{"category":"p04test","max_price":10},{"category":"p04other","max_price":"x"}]', 'b4000000-0000-0000-0000-000000000019');
  exception when others then blocked := true; end;
  if not blocked or exists (select 1 from public.customer_request where idempotency_key = 'b4000000-0000-0000-0000-000000000019') then raise exception 'T18 FAIL: invalid line accepted'; end if;
  raise notice 'T18 PASS: creation is all or nothing';
end $$;
reset role;
drop trigger zz_p04_boom on public.request_recipient;

-- ===== T19 accepting is all-or-nothing; T20 the database itself forbids two accepted =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin
  perform set_config('p04.req2', public.create_request(null, null, '[{"category":"p04test","max_price":300}]', gen_random_uuid())->>'request_id', true);
end $$;
reset role;
do $$
declare req bigint := current_setting('p04.req2')::bigint;
begin
  perform set_config('p04.a', (select id::text from public.request_recipient where request_id = req and partner_id = 'a4000000-0000-0000-0000-000000000002'), true);
  perform set_config('p04.b', (select id::text from public.request_recipient where request_id = req and partner_id = 'a4000000-0000-0000-0000-000000000003'), true);
end $$;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000002","role":"authenticated"}';
do $$ begin perform public.respond_to_recipient(current_setting('p04.a')::bigint, 'accept'); end $$;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000003","role":"authenticated"}';
do $$ begin perform public.respond_to_recipient(current_setting('p04.b')::bigint, 'counter', 350); end $$;
reset role;
create function public.zz_p04_boom_offer() returns trigger language plpgsql as $b$
begin if new.status = 'declined' then raise exception 'boom'; end if; return new; end $b$;
create trigger zz_p04_boom before update on public.request_offer for each row execute function public.zz_p04_boom_offer();
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare req bigint := current_setting('p04.req2')::bigint; o bigint; blocked boolean := false;
begin
  select offer_id into o from public.get_my_request_offers(req) where recipient_id = current_setting('p04.a')::bigint;
  perform set_config('p04.offer_a', o::text, true);
  begin perform public.accept_offer(o); exception when others then blocked := true; end;
  if not blocked then raise exception 'T19 FAIL: no error'; end if;
  if exists (select 1 from public.request_offer where request_id = req and status <> 'offered') then raise exception 'T19 FAIL: half accepted'; end if;
  raise notice 'T19 PASS: accepting is all or nothing';
end $$;
reset role;
drop trigger zz_p04_boom on public.request_offer;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin perform public.accept_offer(current_setting('p04.offer_a')::bigint); end $$;
reset role;
do $$
declare blocked boolean := false;
begin
  begin update public.request_offer set status = 'accepted' where request_id = current_setting('p04.req2')::bigint and status = 'declined';
  exception when unique_violation then blocked := true; end;
  if not blocked then raise exception 'T20 FAIL: two accepted offers possible'; end if;
  raise notice 'T20 PASS: unique index forbids a second accepted offer';
end $$;

-- ===== T21 the customer cannot change a partner's answer =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare stmt text; blocked boolean;
begin
  foreach stmt in array array[
    'update public.request_offer set price = 1',
    'update public.request_offer set message = ''x''',
    'update public.request_offer set status = ''accepted''',
    'delete from public.request_offer',
    'insert into public.request_offer (item_id, request_id, service_id, partner_id, price) values (1,1,1,auth.uid(),1)',
    'update public.request_recipient set status = ''accepted''',
    'delete from public.request_recipient',
    'insert into public.request_recipient (request_id,item_id,customer_id,partner_id,service_id,client_price) values (1,1,auth.uid(),auth.uid(),1,1)'
  ] loop
    blocked := false;
    begin execute stmt; exception when insufficient_privilege then blocked := true; end;
    if not blocked then raise exception 'T21 FAIL: allowed: %', stmt; end if;
  end loop;
  raise notice 'T21 PASS: customer cannot write answers or envelopes';
end $$;

-- ===== T22 a partner cannot change the customer's request or lines =====
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000002","role":"authenticated"}';
do $$
declare stmt text; n int;
begin
  foreach stmt in array array[
    'update public.customer_request set status = ''closed''',
    'update public.customer_request set note = ''x''',
    'delete from public.customer_request',
    'update public.customer_request_item set max_price = 1',
    'delete from public.customer_request_item'
  ] loop
    begin execute stmt; get diagnostics n = row_count; exception when insufficient_privilege then n := 0; end;
    if n <> 0 then raise exception 'T22 FAIL: % changed % rows', stmt, n; end if;
  end loop;
  raise notice 'T22 PASS: partner cannot change the request';
end $$;
reset role;

-- ===== T23 another customer sees and changes nothing =====
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'p04_c2@test.local', '', now(), now(), now());
insert into public.profiles (id, role) values ('a4000000-0000-0000-0000-000000000005', 'customer') on conflict (id) do update set role = excluded.role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000005","role":"authenticated"}';
do $$
declare blocked boolean := false; n int;
begin
  if exists (select 1 from public.customer_request) or exists (select 1 from public.customer_request_item)
     or exists (select 1 from public.request_offer) or exists (select 1 from public.request_recipient)
     or exists (select 1 from public.get_my_request_offers()) then raise exception 'T23 FAIL: sees foreign data'; end if;
  begin perform public.accept_offer(current_setting('p04.offer_a')::bigint); exception when others then blocked := true; end;
  if not blocked then raise exception 'T23 FAIL: accepted a foreign offer'; end if;
  delete from public.customer_request; get diagnostics n = row_count;
  if n <> 0 then raise exception 'T23 FAIL: deleted a foreign request'; end if;
  blocked := false;
  begin insert into public.customer_request_item (request_id, category, max_price) values (current_setting('p04.req2')::bigint, 'p04test', 1);
  exception when others then blocked := true; end;
  if not blocked then raise exception 'T23 FAIL: added a line to a foreign request'; end if;
  raise notice 'T23 PASS: another customer has no access';
end $$;

-- ===== T24 build 1.2.1 direct insert still reaches partners =====
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare req bigint;
begin
  insert into public.customer_request (customer_id) values (auth.uid()) returning id into req;
  insert into public.customer_request_item (request_id, category, max_price) values (req, 'p04test', 70);
  perform set_config('p04.req3', req::text, true);
  if (select recipients_count from public.customer_request_item where request_id = req) <> 3 then raise exception 'T24 FAIL'; end if;
  raise notice 'T24 PASS: old-build insert creates envelopes';
end $$;
reset role;

-- ===== T25 withdrawing hides the answer from the customer and is final =====
do $$ begin perform set_config('p04.c', (select id::text from public.request_recipient where request_id = current_setting('p04.req3')::bigint and partner_id = 'a4000000-0000-0000-0000-000000000002'), true); end $$;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000002","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  perform public.respond_to_recipient(current_setting('p04.c')::bigint, 'counter', 90);
  perform public.respond_to_recipient(current_setting('p04.c')::bigint, 'withdraw');
  begin perform public.respond_to_recipient(current_setting('p04.c')::bigint, 'accept'); exception when others then blocked := true; end;
  if not blocked then raise exception 'T25 FAIL: answered after withdrawing'; end if;
end $$;
set local "request.jwt.claims" = '{"sub":"a4000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin
  if exists (select 1 from public.get_my_request_offers(current_setting('p04.req3')::bigint))
     or exists (select 1 from public.request_offer where request_id = current_setting('p04.req3')::bigint) then raise exception 'T25 FAIL: withdrawn answer visible'; end if;
  raise notice 'T25 PASS: withdrawn answer is hidden and final';
end $$;
reset role;

-- ===== T26 requests that existed before stay unassigned =====
do $$ begin
  if exists (select 1 from public.request_recipient r join public.customer_request c on c.id = r.request_id where c.is_legacy
             and c.customer_id::text not like 'a4000000-%') then raise exception 'T26 FAIL'; end if;
  raise notice 'T26 PASS: legacy requests were not distributed';
end $$;

rollback;  -- discard all test data
