-- P1 checks, run after the P1 migrations (the P0 tests, run in the same pass,
-- prove the rewritten rules still behave the same).
begin;
do $$
declare n int; missing text;
begin
  select count(*) into n from pg_policies
   where schemaname = 'public'
     and regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
           '\(\s*SELECT\s+auth\.(uid|role|jwt|email)\(\)\s+AS\s+\w+\s*\)', '', 'gi') ~ 'auth\.(uid|role|jwt|email)\(\)';
  if n <> 0 then raise exception 'Q1 FAIL: % rules still call auth per row', n; end if;
  raise notice 'Q1 PASS: no row rule calls auth per row';
  select string_agg(c.conrelid::regclass::text || '.' || a.attname, ', ') into missing
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
   where c.contype = 'f' and c.connamespace = 'public'::regnamespace
     and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1]);
  if missing is not null then raise exception 'Q2 FAIL: foreign keys without index: %', missing; end if;
  raise notice 'Q2 PASS: every foreign key has an index';
end $$;
rollback;
