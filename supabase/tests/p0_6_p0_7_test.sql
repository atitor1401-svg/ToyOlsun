-- P0-6 / P0-7 SQL tests. Run as postgres on a BRANCH / COPY, or inside a
-- transaction that is rolled back, after P0-1, P0-3, P0-4 and
-- 20261204140000 / 20261204140100.
begin;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, '', now(), now(), now()
from (values ('a6000000-0000-0000-0000-000000000001', 'p06_c@test.local'),
             ('a6000000-0000-0000-0000-000000000002', 'p06_p@test.local'),
             ('a6000000-0000-0000-0000-000000000003', 'p06_o@test.local')) u(id, email);
insert into public.profiles (id, role) values
  ('a6000000-0000-0000-0000-000000000001', 'customer'),
  ('a6000000-0000-0000-0000-000000000002', 'partner'),
  ('a6000000-0000-0000-0000-000000000003', 'partner')
on conflict (id) do update set role = excluded.role;
insert into public.service (owner_id, title, category, status, price, img, images) values
  ('a6000000-0000-0000-0000-000000000002', 'DEL', 'p06test', 'approved', 1,
   'https://x/storage/v1/object/public/images/p06/own.jpg',
   array['https://x/storage/v1/object/public/images/p06/own.jpg', 'https://x/storage/v1/object/public/images/p06/shared.jpg']),
  ('a6000000-0000-0000-0000-000000000003', 'KEEP', 'p06test', 'approved', 1, null,
   array['https://x/storage/v1/object/public/images/p06/shared.jpg']),
  ('a6000000-0000-0000-0000-000000000003', 'HIDDEN', 'p06test', 'pending', 1, null, null);
do $$
declare s bigint; r jsonb;
begin
  select id into s from public.service where title = 'DEL' and category = 'p06test';
  perform set_config('p06.s', s::text, true);
  insert into public.service_video (service_id, owner_id, object_key, mime_type, file_size, status, storage_provider)
  values (s, 'a6000000-0000-0000-0000-000000000002', 'videos/p06/v.mp4', 'video/mp4', 1, 'ready', 'r2');
  insert into public.orders (service_id, service_owner_id, service_title, customer_id)
  values (s, 'a6000000-0000-0000-0000-000000000002', 'DEL', 'a6000000-0000-0000-0000-000000000001');
end $$;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a6000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin
  perform set_config('p06.req', public.create_request(null, null, '[{"category":"p06test","max_price":10}]', gen_random_uuid())->>'request_id', true);
  -- V1: unapproved services of others are invisible
  if exists (select 1 from public.service where title = 'HIDDEN' and category = 'p06test') then raise exception 'V1 FAIL'; end if;
  raise notice 'V1 PASS: customer does not see unapproved services';
end $$;
set local "request.jwt.claims" = '{"sub":"a6000000-0000-0000-0000-000000000003","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  if not exists (select 1 from public.service where title = 'HIDDEN' and category = 'p06test') then raise exception 'V2 FAIL'; end if;
  raise notice 'V2 PASS: owner sees own unapproved service';
  begin perform public.delete_account_data('a6000000-0000-0000-0000-000000000002'); exception when others then blocked := true; end;
  if not blocked then raise exception 'V3 FAIL: app user can delete accounts'; end if;
  raise notice 'V3 PASS: deletion function is server only';
end $$;
reset role;
set local role anon;
set local "request.jwt.claims" = '{"role":"anon"}';
do $$ begin
  if exists (select 1 from public.service where status <> 'approved') then raise exception 'V4 FAIL'; end if;
  raise notice 'V4 PASS: guests see only approved services';
end $$;
reset role;

do $$
declare partner uuid := 'a6000000-0000-0000-0000-000000000002';
begin
  perform public.delete_account_data(partner);
  perform public.delete_account_data(partner); -- repeat is harmless
  if exists (select 1 from public.service where owner_id = partner) or exists (select 1 from public.service_video where owner_id = partner)
     or exists (select 1 from public.request_recipient where partner_id = partner) then raise exception 'D1 FAIL: data left'; end if;
  raise notice 'D1 PASS: partner data and envelopes removed';
  if not exists (select 1 from public.customer_request where id = current_setting('p06.req')::bigint) then raise exception 'D2 FAIL'; end if;
  raise notice 'D2 PASS: the customer''s request stays';
  if not exists (select 1 from public.orders where customer_id = 'a6000000-0000-0000-0000-000000000001' and service_title = 'DEL' and service_id is null and service_owner_id is null) then raise exception 'D3 FAIL'; end if;
  raise notice 'D3 PASS: the customer''s order stays, unlinked';
  if not exists (select 1 from public.deletion_jobs where kind = 'r2_object' and key = 'videos/p06/v.mp4') then raise exception 'D4 FAIL'; end if;
  if (select count(*) from public.deletion_jobs where kind = 'storage_object' and key in ('p06/own.jpg', 'p06/own_t.jpg')) <> 2 then raise exception 'D4 FAIL: photos'; end if;
  raise notice 'D4 PASS: video, photo and thumbnail queued';
  if exists (select 1 from public.deletion_jobs where key like 'p06/shared%') then raise exception 'D5 FAIL'; end if;
  raise notice 'D5 PASS: a photo another listing shows is kept';
  delete from auth.users where id = partner;
  raise notice 'D6 PASS: auth user can be removed';
end $$;

do $$ begin
  if not (public.check_rate_limit('p07test', 2, 60) and public.check_rate_limit('p07test', 2, 60)) or public.check_rate_limit('p07test', 2, 60) then raise exception 'R1 FAIL'; end if;
  raise notice 'R1 PASS: rate limit';
end $$;

rollback;
