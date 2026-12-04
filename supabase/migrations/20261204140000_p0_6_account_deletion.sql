-- P0-6: account deletion that cannot lose files. Database data is removed in one
-- transaction; every R2 / Storage file is first written to a job queue and
-- deleted (and retried) afterwards.
-- Apply BEFORE deploying the new smooth-responder. DO NOT apply to production
-- without explicit approval.
begin;

create table if not exists public.deletion_jobs (
  id              bigint generated always as identity primary key,
  user_id         uuid,                       -- no foreign key: the user is gone
  kind            text not null check (kind in ('r2_object', 'storage_object')),
  key             text not null,
  status          text not null default 'pending' check (status in ('pending', 'processing', 'done', 'failed')),
  attempts        int not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (kind, key)
);
create index if not exists deletion_jobs_due_idx on public.deletion_jobs (next_attempt_at) where status in ('pending', 'processing');
alter table public.deletion_jobs enable row level security;
revoke all on public.deletion_jobs from anon, authenticated;
grant all on public.deletion_jobs to service_role;

-- Any removed video row (account, service or manual deletion) queues its files.
create or replace function public.queue_video_files()
returns trigger language plpgsql security definer set search_path = public
as $func$
begin
  insert into public.deletion_jobs (user_id, kind, key)
  select old.owner_id, v.kind, v.key
    from (values
      ('r2_object', old.object_key),
      ('r2_object', old.thumbnail_key),
      ('storage_object', nullif(split_part(split_part(coalesce(old.thumbnail_url, ''), '/object/public/images/', 2), '?', 1), ''))
    ) v(kind, key)
   where coalesce(v.key, '') <> ''
  on conflict (kind, key) do update set status = 'pending', attempts = 0, next_attempt_at = now();
  return null;
end;
$func$;
drop trigger if exists service_video_queue_files on public.service_video;
create trigger service_video_queue_files after delete on public.service_video
  for each row execute function public.queue_video_files();

-- All database data of one user, in one transaction. Other people's requests
-- stay; orders received by a deleted partner stay with the customer, without the
-- link. Offers and envelopes of the partner disappear by cascade.
create or replace function public.delete_account_data(p_user uuid)
returns int language plpgsql security definer set search_path = public
as $func$
declare
  v_services bigint[];
begin
  if p_user is null then raise exception 'user required'; end if;
  select coalesce(array_agg(id), '{}') into v_services from public.service where owner_id = p_user;

  -- 1) Queue the files while the rows that name them still exist.
  insert into public.deletion_jobs (user_id, kind, key)
  with urls as (
    select unnest(images) as url from public.service where id = any(v_services)
    union select img from public.service where id = any(v_services)
    union select unnest(images) from public.customer_reviews where customer_id = p_user or service_id = any(v_services)
  ), paths as (
    select distinct split_part(split_part(url, '/object/public/images/', 2), '?', 1) as path
      from urls where url like '%/object/public/images/%'
  ), keys as (
    select path as key, path as original from paths where path <> ''
    union select regexp_replace(path, '\.jpg$', '_t.jpg', 'i'), path from paths where path ~* '\.jpg$'
    union select name, name from storage.objects
     where bucket_id = 'images' and (name like 'partners/' || p_user || '/%' or name like 'reviews/' || p_user || '/%')
  )
  select p_user, 'storage_object', k.key from (select distinct on (key) key, original from keys) k
   where not exists (  -- never remove a photo another listing still shows
     select 1 from public.service s
      where not (s.id = any(v_services))
        and (position(k.original in coalesce(s.img, '')) > 0
             or exists (select 1 from unnest(s.images) i where position(k.original in i) > 0)))
  on conflict (kind, key) do update set status = 'pending', attempts = 0, next_attempt_at = now();

  -- 2) Orders: the customer keeps theirs; the deleted partner's link is cleared.
  delete from public.orders where customer_id = p_user;
  update public.orders set service_id = null, service_owner_id = null
   where service_owner_id = p_user or service_id = any(v_services);

  -- 3) Everything else that belongs to the user.
  delete from public.messages where conversation_id in
    (select id from public.conversations where customer_id = p_user or partner_id = p_user);
  delete from public.conversations where customer_id = p_user or partner_id = p_user;
  delete from public.request_offer where partner_id = p_user;
  delete from public.customer_request where customer_id = p_user;
  delete from public.review_likes where customer_id = p_user;
  delete from public.customer_reviews where customer_id = p_user;
  delete from public.favorites where user_id = p_user;
  delete from public.checklist_items where user_id = p_user;
  delete from public.service_video where owner_id = p_user;
  delete from public.service where owner_id = p_user;
  delete from public.push_tokens where user_id = p_user;

  return (select count(*) from public.deletion_jobs where user_id = p_user and status <> 'done');
end;
$func$;

create or replace function public.claim_deletion_jobs(p_limit int default 100, p_user uuid default null)
returns setof public.deletion_jobs language sql security definer set search_path = public
as $func$
  update public.deletion_jobs j
     set status = 'processing', attempts = j.attempts + 1,
         next_attempt_at = now() + interval '5 minutes', updated_at = now()
   where j.id in (
     select id from public.deletion_jobs
      where status in ('pending', 'processing') and next_attempt_at <= now() and (p_user is null or user_id = p_user)
      order by id limit p_limit for update skip locked)
  returning j.*;
$func$;

revoke all on function public.queue_video_files() from public, anon, authenticated;
revoke all on function public.delete_account_data(uuid) from public, anon, authenticated;
revoke all on function public.claim_deletion_jobs(int, uuid) from public, anon, authenticated;
grant execute on function public.delete_account_data(uuid) to service_role;
grant execute on function public.claim_deletion_jobs(int, uuid) to service_role;

commit;

-- ============================ Rollback ============================
-- drop trigger if exists service_video_queue_files on public.service_video;
-- drop function if exists public.queue_video_files(), public.delete_account_data(uuid), public.claim_deletion_jobs(int, uuid);
-- drop table if exists public.deletion_jobs;
