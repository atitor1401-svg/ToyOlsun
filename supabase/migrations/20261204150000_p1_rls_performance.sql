-- P1 / P2-1.3: row rules call auth.uid() once per query instead of once per row:
-- auth.uid()  ->  (select auth.uid())   (same for role / jwt / email).
-- The rewrite is applied to whatever policies exist in schema public, and each
-- one is verified: with the "select" wrappers removed again, the new expression
-- must be identical to the old one, otherwise the whole migration is aborted.
-- Safe to run twice. DO NOT apply to production without explicit approval.
begin;
set local search_path = public;

create function pg_temp.unwrap(t text) returns text language sql immutable as $f$
  select regexp_replace(
           regexp_replace(t, '\(\s*SELECT\s+auth\.(uid|role|jwt|email)\(\)\s+AS\s+\w+\s*\)', 'auth.\1()', 'gi'),
           '\s+', ' ', 'g')
$f$;
create function pg_temp.wrap(t text) returns text language sql immutable as $f$
  select regexp_replace(pg_temp.unwrap(t), 'auth\.(uid|role|jwt|email)\(\)', '(select auth.\1())', 'g')
$f$;

do $do$
declare
  p       record;
  after   record;
  changed int := 0;
begin
  for p in
    select tablename, policyname, qual, with_check from pg_policies
     where schemaname = 'public'
       and regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
             '\(\s*SELECT\s+auth\.(uid|role|jwt|email)\(\)\s+AS\s+\w+\s*\)', '', 'gi') ~ 'auth\.(uid|role|jwt|email)\(\)'
  loop
    execute format('alter policy %I on public.%I', p.policyname, p.tablename)
      || case when p.qual is not null then ' using (' || pg_temp.wrap(p.qual) || ')' else '' end
      || case when p.with_check is not null then ' with check (' || pg_temp.wrap(p.with_check) || ')' else '' end;
    select qual, with_check into after from pg_policies
     where schemaname = 'public' and tablename = p.tablename and policyname = p.policyname;
    if pg_temp.unwrap(coalesce(after.qual, '')) <> pg_temp.unwrap(coalesce(p.qual, ''))
       or pg_temp.unwrap(coalesce(after.with_check, '')) <> pg_temp.unwrap(coalesce(p.with_check, '')) then
      raise exception 'policy % on % would change meaning: % / %', p.policyname, p.tablename, after.qual, after.with_check;
    end if;
    changed := changed + 1;
  end loop;
  raise notice 'row rules rewritten: %', changed;
end $do$;

commit;

-- Rollback: the previous expressions are the same with "(select auth.x())"
-- replaced by "auth.x()"; run this file's loop with pg_temp.unwrap instead.
