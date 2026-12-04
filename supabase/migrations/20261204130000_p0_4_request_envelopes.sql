-- P0-4: package requests as personal envelopes. ADDITIVE: no policy is removed
-- here, so build 1.2.1 keeps working until the cut-over
-- (supabase/migrations_manual/p0_4_cutover.sql).
-- Requires: P0-1 (is_customer / is_partner). DO NOT apply to production
-- without explicit approval.
begin;

do $do$ begin
  if to_regprocedure('public.is_customer()') is null or to_regprocedure('public.is_partner()') is null then
    raise exception 'Apply the P0-1 migration first: is_customer() / is_partner() are missing';
  end if;
end $do$;

-- 0) Backups in a closed schema.
create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;
create table if not exists backup.customer_request_bak_20261202 as table public.customer_request;
create table if not exists backup.customer_request_item_bak_20261202 as table public.customer_request_item;
create table if not exists backup.request_offer_bak_20261202 as table public.request_offer;
revoke all on all tables in schema backup from public, anon, authenticated;

-- 1) Columns. Requests that already exist are legacy: no envelopes for them.
alter table public.customer_request
  add column if not exists idempotency_key uuid,
  add column if not exists is_legacy boolean not null default false;
update public.customer_request set is_legacy = true where idempotency_key is null;
create unique index if not exists customer_request_idempotency_idx
  on public.customer_request (customer_id, idempotency_key);
alter table public.customer_request_item
  add column if not exists recipients_count int not null default 0;

-- 2) The envelope: one per requested line and matching service.
create table if not exists public.request_recipient (
  id            bigint generated always as identity primary key,
  request_id    bigint not null references public.customer_request(id) on delete cascade,
  item_id       bigint not null references public.customer_request_item(id) on delete cascade,
  customer_id   uuid   not null,
  partner_id    uuid   not null references auth.users(id) on delete cascade,
  service_id    bigint not null references public.service(id) on delete cascade,
  client_price  bigint not null,
  status        text   not null default 'pending'
                check (status in ('pending', 'accepted', 'counter_offer', 'rejected')),
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  unique (item_id, service_id)
);
create index if not exists request_recipient_partner_idx on public.request_recipient (partner_id, status, created_at desc);
create index if not exists request_recipient_request_idx on public.request_recipient (request_id);
create index if not exists request_recipient_item_idx on public.request_recipient (item_id);

alter table public.request_recipient enable row level security;
revoke all on public.request_recipient from anon, authenticated;
grant select on public.request_recipient to authenticated;      -- writes only through the functions below
grant all on public.request_recipient to service_role;
drop policy if exists rr_partner_select on public.request_recipient;
create policy rr_partner_select on public.request_recipient
  for select to authenticated using (partner_id = (select auth.uid()));
drop policy if exists rr_customer_select on public.request_recipient;
create policy rr_customer_select on public.request_recipient
  for select to authenticated
  using (customer_id = (select auth.uid()) and status in ('accepted', 'counter_offer'));

-- 3) The partner's answer stays in request_offer (its status is the CUSTOMER's
--    decision: offered / accepted / declined, plus withdrawn by the partner).
alter table public.request_offer
  add column if not exists recipient_id bigint references public.request_recipient(id) on delete cascade,
  add column if not exists counter_price bigint,
  add column if not exists responded_at timestamptz;
create unique index if not exists request_offer_recipient_idx on public.request_offer (recipient_id);
create unique index if not exists request_offer_one_accepted_idx on public.request_offer (item_id) where status = 'accepted';
create index if not exists request_offer_item_idx on public.request_offer (item_id);
create index if not exists request_offer_service_idx on public.request_offer (service_id);
alter table public.request_offer drop constraint if exists request_offer_status_check;
alter table public.request_offer add constraint request_offer_status_check
  check (status in ('offered', 'accepted', 'declined', 'withdrawn')) not valid;
alter table public.request_offer drop constraint if exists request_offer_partner_fkey;
alter table public.request_offer add constraint request_offer_partner_fkey
  foreign key (partner_id) references auth.users(id) on delete cascade not valid;

-- 4) Recipients are fixed at the moment a line is created: approved services of
--    that category whose owner is a partner and not the customer.
create or replace function public.fanout_request_item()
returns trigger language plpgsql security definer set search_path = public
as $func$
declare
  v_customer uuid;
  v_count    int;
begin
  select customer_id into v_customer from public.customer_request where id = new.request_id;
  insert into public.request_recipient (request_id, item_id, customer_id, partner_id, service_id, client_price)
  select new.request_id, new.id, v_customer, s.owner_id, s.id, new.max_price
    from public.service s
    join public.profiles p on p.id = s.owner_id and p.role = 'partner'
   where s.category = new.category and s.status = 'approved' and s.owner_id <> v_customer
  on conflict (item_id, service_id) do nothing;
  get diagnostics v_count = row_count;
  update public.customer_request_item set recipients_count = v_count where id = new.id;
  return null;
end;
$func$;
drop trigger if exists request_item_fanout on public.customer_request_item;
create trigger request_item_fanout after insert on public.customer_request_item
  for each row execute function public.fanout_request_item();

-- 5) One transaction: request, lines and envelopes. Repeating a key returns the
--    request created the first time.
create or replace function public.create_request(p_event_date date, p_note text, p_items jsonb, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path = public
as $func$
declare
  v_uid uuid := auth.uid();
  v_id  bigint;
begin
  if v_uid is null or not public.is_customer() then
    raise exception 'only customers can create requests' using errcode = '42501';
  end if;
  if p_idempotency_key is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'between 1 and 20 items required' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i
              where coalesce(i->>'category', '') = '' or coalesce(i->>'max_price', '') !~ '^[0-9]{1,8}$'
                 or (i->>'max_price')::bigint not between 1 and 10000000) then
    raise exception 'invalid item' using errcode = '22023';
  end if;
  if (select count(distinct i->>'category') from jsonb_array_elements(p_items) i) <> jsonb_array_length(p_items) then
    raise exception 'duplicate category' using errcode = '22023';
  end if;

  insert into public.customer_request (customer_id, customer_name, event_date, note, idempotency_key)
  values (v_uid, (select full_name from public.profiles where id = v_uid), p_event_date, left(p_note, 1000), p_idempotency_key)
  on conflict (customer_id, idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.customer_request where customer_id = v_uid and idempotency_key = p_idempotency_key;
  else
    insert into public.customer_request_item (request_id, category, max_price)
    select v_id, i->>'category', (i->>'max_price')::bigint from jsonb_array_elements(p_items) i;
  end if;

  return jsonb_build_object('request_id', v_id,
    'recipients_count', (select count(*) from public.request_recipient where request_id = v_id));
end;
$func$;

-- 6) The partner's answer. Only their own envelope, only allowed transitions,
--    never client_price. Repeating the same answer changes nothing.
create or replace function public.respond_to_recipient(p_recipient_id bigint, p_action text, p_price bigint default null, p_message text default null)
returns text language plpgsql security definer set search_path = public
as $func$
declare
  r         public.request_recipient;
  o         public.request_offer;
  v_message text := nullif(left(trim(coalesce(p_message, '')), 500), '');
  v_price   bigint;
  v_status  text;
begin
  if auth.uid() is null or not public.is_partner() then
    raise exception 'only partners can answer' using errcode = '42501';
  end if;
  select * into r from public.request_recipient where id = p_recipient_id and partner_id = auth.uid() for update;
  if not found then raise exception 'request not found' using errcode = '42501'; end if;
  if not exists (select 1 from public.customer_request where id = r.request_id and status = 'open') then
    raise exception 'request is closed' using errcode = 'P0001';
  end if;
  select * into o from public.request_offer where recipient_id = r.id for update;

  if p_action = 'accept' then
    if r.status = 'accepted' then return r.status; end if;
    if r.status <> 'pending' then raise exception 'invalid transition' using errcode = 'P0001'; end if;
    v_status := 'accepted'; v_price := r.client_price;
  elsif p_action = 'counter' then
    if p_price is null or p_price not between 1 and 10000000 then raise exception 'invalid price' using errcode = '22023'; end if;
    if r.status = 'counter_offer' and o.counter_price = p_price and o.message is not distinct from v_message then return r.status; end if;
    if r.status not in ('pending', 'counter_offer') or o.status = 'accepted' or o.status = 'declined' then
      raise exception 'invalid transition' using errcode = 'P0001';
    end if;
    v_status := 'counter_offer'; v_price := p_price;
  elsif p_action = 'reject' then
    if r.status = 'rejected' then return r.status; end if;
    if r.status <> 'pending' then raise exception 'invalid transition' using errcode = 'P0001'; end if;
    update public.request_recipient set status = 'rejected', responded_at = now() where id = r.id;
    return 'rejected';
  elsif p_action = 'withdraw' then
    -- The existing "Geri çək" button: only while the customer has not accepted.
    if r.status = 'rejected' then return r.status; end if;
    if r.status = 'pending' or o.status is distinct from 'offered' then raise exception 'invalid transition' using errcode = 'P0001'; end if;
    update public.request_recipient set status = 'rejected', responded_at = now() where id = r.id;
    update public.request_offer set status = 'withdrawn', responded_at = now() where recipient_id = r.id;
    return 'rejected';
  else
    raise exception 'unknown action' using errcode = '22023';
  end if;

  update public.request_recipient set status = v_status, responded_at = now() where id = r.id;
  insert into public.request_offer (item_id, request_id, service_id, partner_id, recipient_id, price, counter_price, message, status, responded_at)
  values (r.item_id, r.request_id, r.service_id, r.partner_id, r.id, v_price,
          case when v_status = 'counter_offer' then v_price end, v_message, 'offered', now())
  on conflict (recipient_id) do update
    set price = excluded.price, counter_price = excluded.counter_price, message = excluded.message, responded_at = now();
  return v_status;
end;
$func$;

-- 7) The customer accepts one offer on a line; the others are declined, in one
--    transaction. The line is locked so two taps cannot accept two offers.
create or replace function public.accept_offer(p_offer_id bigint)
returns void language plpgsql security definer set search_path = public
as $func$
declare
  o public.request_offer;
begin
  if auth.uid() is null or not public.is_customer() then
    raise exception 'only customers can accept offers' using errcode = '42501';
  end if;
  select f.* into o from public.request_offer f
    join public.customer_request c on c.id = f.request_id
   where f.id = p_offer_id and c.customer_id = auth.uid() and c.status = 'open';
  if not found then raise exception 'offer not found' using errcode = '42501'; end if;
  perform 1 from public.customer_request_item where id = o.item_id for update;
  select * into o from public.request_offer where id = p_offer_id for update;
  if o.status = 'accepted' then return; end if;
  if o.status <> 'offered' then raise exception 'offer is no longer available' using errcode = 'P0001'; end if;
  if exists (select 1 from public.request_offer where item_id = o.item_id and status = 'accepted') then
    raise exception 'another offer is already accepted' using errcode = 'P0001';
  end if;
  update public.request_offer set status = 'accepted' where id = o.id;
  update public.request_offer set status = 'declined' where item_id = o.item_id and id <> o.id and status = 'offered';
end;
$func$;

-- 8) Reading. The customer never gets pending or rejected envelopes; the phone
--    comes only with an answer.
create or replace function public.get_my_request_offers(p_request_id bigint default null)
returns table (offer_id bigint, recipient_id bigint, request_id bigint, item_id bigint, service_id bigint, partner_id uuid,
               response text, offer_status text, price bigint, message text, created_at timestamptz,
               title text, img text, category text, rating text, address text, phone text)
language sql security definer stable set search_path = public
as $func$
  select f.id, r.id, r.request_id, r.item_id, r.service_id, r.partner_id, r.status, f.status, f.price, f.message, f.created_at,
         s.title, s.img, s.category, s.rating, s.address, s.phone
    from public.request_recipient r
    join public.request_offer f on f.recipient_id = r.id
    join public.service s on s.id = r.service_id
   where r.customer_id = auth.uid() and r.status in ('accepted', 'counter_offer')
     and (p_request_id is null or r.request_id = p_request_id)
   order by f.created_at;
$func$;

create or replace function public.get_partner_requests()
returns table (recipient_id bigint, request_id bigint, item_id bigint, service_id bigint, service_title text, category text,
               client_price bigint, response text, created_at timestamptz, event_date date, note text, customer_name text,
               offer_id bigint, offer_status text, offer_price bigint, offer_message text)
language sql security definer stable set search_path = public
as $func$
  select r.id, r.request_id, r.item_id, r.service_id, s.title, i.category, r.client_price, r.status, r.created_at,
         c.event_date, c.note, c.customer_name, f.id, f.status, f.price, f.message
    from public.request_recipient r
    join public.customer_request c on c.id = r.request_id
    join public.customer_request_item i on i.id = r.item_id
    join public.service s on s.id = r.service_id
    left join public.request_offer f on f.recipient_id = r.id
   where r.partner_id = auth.uid() and r.status <> 'rejected' and c.status = 'open'
   order by r.created_at desc;
$func$;

revoke all on function public.fanout_request_item() from public, anon, authenticated;
revoke all on function public.create_request(date, text, jsonb, uuid) from public, anon;
revoke all on function public.respond_to_recipient(bigint, text, bigint, text) from public, anon;
revoke all on function public.accept_offer(bigint) from public, anon;
revoke all on function public.get_my_request_offers(bigint) from public, anon;
revoke all on function public.get_partner_requests() from public, anon;
grant execute on function public.create_request(date, text, jsonb, uuid) to authenticated;
grant execute on function public.respond_to_recipient(bigint, text, bigint, text) to authenticated;
grant execute on function public.accept_offer(bigint) to authenticated;
grant execute on function public.get_my_request_offers(bigint) to authenticated;
grant execute on function public.get_partner_requests() to authenticated;

do $do$ begin
  alter publication supabase_realtime add table public.request_recipient;
exception when duplicate_object then null; end $do$;

commit;

-- ============================ Rollback ============================
-- alter publication supabase_realtime drop table public.request_recipient;
-- drop trigger if exists request_item_fanout on public.customer_request_item;
-- drop function if exists public.fanout_request_item(), public.create_request(date, text, jsonb, uuid),
--   public.respond_to_recipient(bigint, text, bigint, text), public.accept_offer(bigint),
--   public.get_my_request_offers(bigint), public.get_partner_requests();
-- drop index if exists public.request_offer_recipient_idx, public.request_offer_one_accepted_idx,
--   public.request_offer_item_idx, public.request_offer_service_idx, public.customer_request_idempotency_idx;
-- alter table public.request_offer drop constraint if exists request_offer_status_check,
--   drop constraint if exists request_offer_partner_fkey, drop column if exists recipient_id,
--   drop column if exists counter_price, drop column if exists responded_at;
-- drop table if exists public.request_recipient;
-- alter table public.customer_request_item drop column if exists recipients_count;
-- alter table public.customer_request drop column if exists idempotency_key, drop column if exists is_legacy;
