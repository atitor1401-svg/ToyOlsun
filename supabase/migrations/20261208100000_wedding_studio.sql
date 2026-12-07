-- Mənim Toyum (wedding studio): new tables only. Nothing existing is changed.
-- Cost-lean design:
--   * hall elements (stage, dance floor…) and vendors live as JSON inside `weddings`
--     → the whole plan is loaded with very few requests;
--   * public page / personal invite / RSVP are Postgres functions (RPC), no Edge Function;
--   * no Realtime, no Storage.
-- Privacy: guests' list is visible only to the couple (wedding members).
-- A guest's personal link gives only their own name, table and seat.
-- Applied to production 2026-12-08 with explicit approval (beta: only wedding_beta_users see the module).
--
-- Rollback (removes only what this file creates):
--   drop function if exists public.wedding_studio_access(); drop table if exists public.wedding_beta_users;
--   drop function if exists public.wedding_public(text), public.wedding_invite(text), public.wedding_rsvp(text, text);
--   drop table if exists public.wedding_program, public.wedding_guests, public.wedding_tables, public.wedding_members, public.weddings cascade;
--   drop function if exists public.is_wedding_member(uuid), public.wedding_after_insert(), public.wedding_guest_check(),
--     public.wedding_table_check(), public.wedding_limits(), public.wedding_touch();

begin;
set local search_path = public;

/* ───────── tables ───────── */

create table public.weddings (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  groom         text not null default '' check (char_length(groom) <= 60),
  bride         text not null default '' check (char_length(bride) <= 60),
  wedding_date  date,
  venue         text not null default '' check (char_length(venue) <= 120),
  address       text not null default '' check (char_length(address) <= 200),
  slug          text unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  public_on     boolean not null default false,
  show_program  boolean not null default true,
  show_venue    boolean not null default true,
  hall_size     text not null default 'M' check (hall_size in ('S','M','L')),
  hall_items    jsonb not null default '[]' check (jsonb_typeof(hall_items) = 'array' and pg_column_size(hall_items) < 20000),
  vendors       jsonb not null default '[]' check (jsonb_typeof(vendors) = 'array' and pg_column_size(vendors) < 10000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index weddings_owner_idx on public.weddings(owner_id);

create table public.wedding_members (
  wedding_id  uuid not null references public.weddings(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null default 'editor' check (role in ('owner','editor')),
  created_at  timestamptz not null default now(),
  primary key (wedding_id, user_id)
);
create index wedding_members_user_idx on public.wedding_members(user_id);

create table public.wedding_tables (
  id          uuid primary key default gen_random_uuid(),
  wedding_id  uuid not null references public.weddings(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 16),
  shape       text not null check (shape in ('round','rect')),
  seats       smallint not null check (seats between 2 and 16),
  x           real not null default 0 check (x between 0 and 2000),
  y           real not null default 0 check (y between 0 and 2000),
  rot         smallint not null default 0 check (rot in (0, 90)),
  unique (id, wedding_id)
);
create index wedding_tables_wedding_idx on public.wedding_tables(wedding_id);

create table public.wedding_guests (
  id            uuid primary key default gen_random_uuid(),
  wedding_id    uuid not null references public.weddings(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 80),
  side          text not null default 'common' check (side in ('groom','bride','common')),
  status        text not null default 'invited' check (status in ('invited','pending','confirmed','declined','arrived')),
  plus          smallint not null default 0 check (plus between 0 and 9),
  table_id      uuid,
  seat          smallint check (seat between 0 and 15),
  -- personal link secret: ~244 random bits, cannot be guessed
  invite_token  text not null unique default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  responded_at  timestamptz,
  created_at    timestamptz not null default now(),
  -- the table must belong to the same wedding; deleting a table frees its guests
  foreign key (table_id, wedding_id) references public.wedding_tables(id, wedding_id) on delete set null (table_id),
  check ((table_id is null) = (seat is null))
);
create index wedding_guests_wedding_idx on public.wedding_guests(wedding_id);
create index wedding_guests_table_idx on public.wedding_guests(table_id);
-- one chair = one guest (one guest = one chair is guaranteed by the row itself)
create unique index wedding_guests_one_per_chair on public.wedding_guests(table_id, seat) where table_id is not null;

create table public.wedding_program (
  id          uuid primary key default gen_random_uuid(),
  wedding_id  uuid not null references public.weddings(id) on delete cascade,
  at_time     text not null check (at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  title       text not null check (char_length(title) between 1 and 80),
  position    smallint not null default 0
);
create index wedding_program_wedding_idx on public.wedding_program(wedding_id);

/* ───────── helpers & integrity triggers ───────── */

create function public.is_wedding_member(p_wedding uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.wedding_members m where m.wedding_id = p_wedding and m.user_id = (select auth.uid()))
$$;
revoke all on function public.is_wedding_member(uuid) from public, anon;
grant execute on function public.is_wedding_member(uuid) to authenticated;

-- creator becomes owner-member automatically
create function public.wedding_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.wedding_members(wedding_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end $$;
create trigger wedding_after_insert after insert on public.weddings for each row execute function public.wedding_after_insert();

-- keeps updated_at fresh; the owner can never be changed by an update
create function public.wedding_touch() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); new.owner_id := old.owner_id; new.created_at := old.created_at; return new; end $$;
create trigger wedding_touch before update on public.weddings for each row execute function public.wedding_touch();

-- seat number must exist at that table
create function public.wedding_guest_check() returns trigger language plpgsql set search_path = public as $$
declare n smallint;
begin
  if new.table_id is not null then
    select seats into n from public.wedding_tables where id = new.table_id;
    if new.seat >= n then raise exception 'seat % does not exist at this table', new.seat + 1; end if;
  end if;
  return new;
end $$;
create trigger wedding_guest_check before insert or update of table_id, seat on public.wedding_guests
  for each row execute function public.wedding_guest_check();

-- cannot remove a chair someone is sitting on
create function public.wedding_table_check() returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.wedding_guests g where g.table_id = new.id and g.seat >= new.seats) then
    raise exception 'chair is taken';
  end if;
  return new;
end $$;
create trigger wedding_table_check before update of seats on public.wedding_tables
  for each row execute function public.wedding_table_check();

-- abuse / cost guard: sane upper limits
create function public.wedding_limits() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'weddings' and (select count(*) from public.weddings where owner_id = new.owner_id) >= 3 then
    raise exception 'limit: 3 weddings per account';
  elsif tg_table_name = 'wedding_guests' and (select count(*) from public.wedding_guests where wedding_id = new.wedding_id) >= 1500 then
    raise exception 'limit: 1500 guests';
  elsif tg_table_name = 'wedding_tables' and (select count(*) from public.wedding_tables where wedding_id = new.wedding_id) >= 200 then
    raise exception 'limit: 200 tables';
  elsif tg_table_name = 'wedding_program' and (select count(*) from public.wedding_program where wedding_id = new.wedding_id) >= 60 then
    raise exception 'limit: 60 events';
  end if;
  return new;
end $$;
create trigger wedding_limits before insert on public.weddings for each row execute function public.wedding_limits();
create trigger wedding_limits before insert on public.wedding_guests for each row execute function public.wedding_limits();
create trigger wedding_limits before insert on public.wedding_tables for each row execute function public.wedding_limits();
create trigger wedding_limits before insert on public.wedding_program for each row execute function public.wedding_limits();

/* ───────── row level security ───────── */

alter table public.weddings        enable row level security;
alter table public.wedding_members enable row level security;
alter table public.wedding_tables  enable row level security;
alter table public.wedding_guests  enable row level security;
alter table public.wedding_program enable row level security;

create policy weddings_select on public.weddings for select to authenticated using (public.is_wedding_member(id));
create policy weddings_insert on public.weddings for insert to authenticated with check (owner_id = (select auth.uid()));
create policy weddings_update on public.weddings for update to authenticated
  using (public.is_wedding_member(id)) with check (public.is_wedding_member(id));
create policy weddings_delete on public.weddings for delete to authenticated using (owner_id = (select auth.uid()));

create policy members_select on public.wedding_members for select to authenticated using (public.is_wedding_member(wedding_id));
create policy members_owner_insert on public.wedding_members for insert to authenticated with check (
  role = 'editor' and exists (select 1 from public.weddings w where w.id = wedding_id and w.owner_id = (select auth.uid())));
create policy members_owner_delete on public.wedding_members for delete to authenticated using (
  role = 'editor' and exists (select 1 from public.weddings w where w.id = wedding_id and w.owner_id = (select auth.uid())));

create policy tables_all on public.wedding_tables for all to authenticated
  using (public.is_wedding_member(wedding_id)) with check (public.is_wedding_member(wedding_id));
create policy guests_all on public.wedding_guests for all to authenticated
  using (public.is_wedding_member(wedding_id)) with check (public.is_wedding_member(wedding_id));
create policy program_all on public.wedding_program for all to authenticated
  using (public.is_wedding_member(wedding_id)) with check (public.is_wedding_member(wedding_id));

revoke all on public.weddings, public.wedding_members, public.wedding_tables, public.wedding_guests, public.wedding_program from anon;

/* ───────── public functions (no login): page, personal invite, RSVP ───────── */

-- Wedding page by slug: only what the couple allowed. Never guests or phones.
create function public.wedding_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'groom', w.groom, 'bride', w.bride, 'date', w.wedding_date,
    'venue',   case when w.show_venue then w.venue end,
    'address', case when w.show_venue then w.address end,
    'program', case when w.show_program then coalesce(
        (select jsonb_agg(jsonb_build_object('time', p.at_time, 'title', p.title) order by p.at_time, p.position)
           from public.wedding_program p where p.wedding_id = w.id), '[]'::jsonb) end)
  from public.weddings w
  where w.slug = lower(p_slug) and w.public_on
$$;

-- Personal invite: the page plus this guest's own name, status, table and seat.
create function public.wedding_invite(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select public.wedding_public(w.slug) || jsonb_build_object(
    'guest', g.name, 'status', g.status, 'plus', g.plus,
    'table', t.name, 'seat', case when g.seat is not null then g.seat + 1 end)
  from public.wedding_guests g
  join public.weddings w on w.id = g.wedding_id and w.public_on
  left join public.wedding_tables t on t.id = g.table_id
  where length(p_token) = 64 and g.invite_token = p_token
$$;

-- Guest answers "coming" / "not coming". Returns the new status, or null for a bad link.
create function public.wedding_rsvp(p_token text, p_answer text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare s text;
begin
  if p_answer not in ('confirmed','declined') or length(p_token) <> 64 then return null; end if;
  update public.wedding_guests g
     set status = p_answer, responded_at = now()
    from public.weddings w
   where g.invite_token = p_token and w.id = g.wedding_id and w.public_on and g.status <> 'arrived'
  returning g.status into s;
  return s;
end $$;

revoke all on function public.wedding_public(text), public.wedding_invite(text), public.wedding_rsvp(text, text) from public;
grant execute on function public.wedding_public(text), public.wedding_invite(text), public.wedding_rsvp(text, text) to anon, authenticated;
revoke all on function public.wedding_after_insert(), public.wedding_touch(), public.wedding_guest_check(),
  public.wedding_table_check(), public.wedding_limits() from public, anon, authenticated;

/* ───────── beta access: module is visible only to listed accounts ─────────
   Open to everyone later (no app build needed):
     create or replace function public.wedding_studio_access() returns boolean
       language sql stable as $$ select (select auth.uid()) is not null $$;            */

create table public.wedding_beta_users (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);
alter table public.wedding_beta_users enable row level security;   -- no policies: nobody reads it directly
revoke all on public.wedding_beta_users from anon, authenticated;

create function public.wedding_studio_access() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.wedding_beta_users b where b.user_id = (select auth.uid()))
$$;
revoke all on function public.wedding_studio_access() from public, anon;
grant execute on function public.wedding_studio_access() to authenticated;

commit;

