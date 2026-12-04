-- P1-3: review previews for the catalogue cards in one aggregated query instead
-- of downloading every review. SECURITY INVOKER: the normal row rules apply.
-- Additive. The app works without it (it falls back to the old way).
-- DO NOT apply to production without explicit approval.
begin;

create or replace function public.review_summaries()
returns table (service_id text, review_count bigint, latest_author text, latest_comment text, latest_likes bigint)
language sql stable security invoker set search_path = public
as $func$
  with ranked as (
    select r.id, r.service_id, r.customer_name, r.comment,
           count(*) over (partition by r.service_id) as total,
           row_number() over (partition by r.service_id order by r.created_at desc, r.id desc) as position
      from public.customer_reviews r
  )
  select ranked.service_id::text, ranked.total, ranked.customer_name, ranked.comment,
         (select count(*) from public.review_likes l where l.review_id = ranked.id)
    from ranked
   where ranked.position = 1;
$func$;
revoke all on function public.review_summaries() from public;
grant execute on function public.review_summaries() to anon, authenticated;

commit;

-- Rollback: drop function if exists public.review_summaries();
