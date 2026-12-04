-- P0-5: notification outbox. ADDITIVE ONLY: nothing writes to it until the
-- push-worker function is deployed and the cut-over script is run.
-- Requires 20261204120000_p0_3_push_tokens.sql.
-- DO NOT apply to production without explicit approval.

create table if not exists public.notification_outbox (
  id                bigint generated always as identity primary key,
  recipient_user_id uuid references auth.users(id) on delete cascade,
  broadcast         boolean not null default false,
  exclude_user_id   uuid,
  type              text not null,
  payload           jsonb not null default '{}'::jsonb,   -- identifiers only
  title             text not null,
  body              text not null,
  dedupe_key        text not null unique,
  status            text not null default 'pending'
                    check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts          int not null default 0,
  next_attempt_at   timestamptz not null default now(),
  last_error        text,
  created_at        timestamptz not null default now(),
  sent_at           timestamptz,
  check (broadcast or recipient_user_id is not null)
);
create index if not exists notification_outbox_due_idx
  on public.notification_outbox (next_attempt_at) where status in ('pending', 'sending');
create index if not exists notification_outbox_recipient_idx
  on public.notification_outbox (recipient_user_id);

-- One row per (notification, device): Expo ticket and later receipt.
create table if not exists public.notification_delivery (
  id         bigint generated always as identity primary key,
  outbox_id  bigint not null references public.notification_outbox(id) on delete cascade,
  token      text not null,
  status     text not null check (status in ('retry', 'ticketed', 'delivered', 'error', 'expired')),
  ticket_id  text,
  error      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (outbox_id, token)
);
create index if not exists notification_delivery_receipts_idx
  on public.notification_delivery (updated_at) where status = 'ticketed';

-- Server only: no policies, no grants to app roles.
alter table public.notification_outbox enable row level security;
alter table public.notification_delivery enable row level security;
revoke all on public.notification_outbox, public.notification_delivery from anon, authenticated;
grant all on public.notification_outbox, public.notification_delivery to service_role;

-- Adds a notification once (the same dedupe_key is ignored).
create or replace function public.enqueue_notification(
  p_recipient uuid, p_type text, p_payload jsonb, p_title text, p_body text, p_dedupe_key text,
  p_broadcast boolean default false, p_exclude uuid default null
) returns void
language sql security definer set search_path = public
as $func$
  insert into public.notification_outbox
    (recipient_user_id, type, payload, title, body, dedupe_key, broadcast, exclude_user_id)
  select p_recipient, p_type, coalesce(p_payload, '{}'::jsonb), p_title, p_body, p_dedupe_key, p_broadcast, p_exclude
   where p_broadcast or p_recipient is not null
  on conflict (dedupe_key) do nothing;
$func$;

-- Hands due notifications to one worker. 'sending' rows whose lease ran out
-- (a crashed worker) are picked up again.
create or replace function public.claim_notifications(p_limit int default 20)
returns setof public.notification_outbox
language sql security definer set search_path = public
as $func$
  update public.notification_outbox o
     set status = 'sending', attempts = o.attempts + 1,
         next_attempt_at = now() + interval '3 minutes'
   where o.id in (
     select id from public.notification_outbox
      where status in ('pending', 'sending') and next_attempt_at <= now()
      order by id limit p_limit
      for update skip locked)
  returning o.*;
$func$;

-- Active tokens of the recipient(s) that still need this notification.
create or replace function public.notification_tokens(p_outbox_id bigint, p_after text default '', p_limit int default 500)
returns table (token text)
language sql security definer stable set search_path = public
as $func$
  select p.token
    from public.notification_outbox o
    join public.push_tokens p
      on (o.broadcast and (o.exclude_user_id is null or p.user_id is distinct from o.exclude_user_id))
      or (not o.broadcast and p.user_id = o.recipient_user_id)
   where o.id = p_outbox_id and p.is_active and p.token > p_after
     and not exists (select 1 from public.notification_delivery d
                      where d.outbox_id = o.id and d.token = p.token and d.status <> 'retry')
   order by p.token
   limit p_limit;
$func$;

revoke all on function public.enqueue_notification(uuid, text, jsonb, text, text, text, boolean, uuid) from public, anon, authenticated;
revoke all on function public.claim_notifications(int) from public, anon, authenticated;
revoke all on function public.notification_tokens(bigint, text, int) from public, anon, authenticated;
grant execute on function public.enqueue_notification(uuid, text, jsonb, text, text, text, boolean, uuid) to service_role;
grant execute on function public.claim_notifications(int) to service_role;
grant execute on function public.notification_tokens(bigint, text, int) to service_role;

-- Live request / offer lists in the cabinets (rows are still filtered by RLS).
do $do$ begin
  alter publication supabase_realtime add table public.request_offer;
exception when duplicate_object then null; end $do$;
do $do$ begin
  alter publication supabase_realtime add table public.customer_request_item;
exception when duplicate_object then null; end $do$;

-- ============================ Rollback ============================
-- alter publication supabase_realtime drop table public.request_offer;
-- alter publication supabase_realtime drop table public.customer_request_item;
-- drop function if exists public.notification_tokens(bigint, text, int);
-- drop function if exists public.claim_notifications(int);
-- drop function if exists public.enqueue_notification(uuid, text, jsonb, text, text, text, boolean, uuid);
-- drop table if exists public.notification_delivery;
-- drop table if exists public.notification_outbox;
