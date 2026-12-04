-- Run after 20261205090000_p1_review_summaries.sql (inside a rolled-back transaction).
begin;
set local role anon;
do $$
declare wrong int;
begin
  select count(*) into wrong from (
    select service_id::text as sid, count(*) as n from public.customer_reviews group by service_id
  ) real
  full join public.review_summaries() s on s.service_id = real.sid
  where s.service_id is null or real.sid is null or s.review_count <> real.n;
  if wrong <> 0 then raise exception 'RS1 FAIL: % services differ', wrong; end if;
  raise notice 'RS1 PASS: counts match the reviews a guest can read';
end $$;
reset role;
rollback;
