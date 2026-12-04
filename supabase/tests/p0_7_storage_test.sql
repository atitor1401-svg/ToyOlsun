-- P0-7 Storage tests. Run as postgres on a BRANCH / COPY or inside a rolled-back
-- transaction, after 20261204140200_p0_7_storage_delete_own.sql.
begin;
-- Only rows are touched; this lets plain SQL exercise the row rules.
set local storage.allow_delete_query = 'true';

insert into storage.objects (bucket_id, name, owner_id) values
  ('images', 'p07test/a.jpg', 'a7000000-0000-0000-0000-000000000001'),
  ('images', 'p07test/a_t.jpg', null),
  ('images', 'partners/a7000000-0000-0000-0000-000000000001/x/own.jpg', null),
  ('images', 'reviews/a7000000-0000-0000-0000-000000000001/r.jpg', null),
  ('images', 'p07test/b.jpg', 'a7000000-0000-0000-0000-000000000002'),
  ('images', 'p07test/b_t.jpg', null),
  ('images', 'p07test/admin.jpg', null),
  ('images', 'partners/a7000000-0000-0000-0000-000000000002/x/theirs.jpg', 'a7000000-0000-0000-0000-000000000002');

set local role anon;
set local "request.jwt.claims" = '{"role":"anon"}';
do $$
declare n int;
begin
  delete from storage.objects where bucket_id = 'images' and (name like 'p07test/%' or name like '%a7000000%');
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'S1 FAIL: guest deleted %', n; end if;
  raise notice 'S1 PASS: a guest deletes nothing';
end $$;
reset role;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"a7000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$
declare n int;
begin
  delete from storage.objects where bucket_id = 'images' and name in
    ('p07test/b.jpg', 'p07test/b_t.jpg', 'p07test/admin.jpg', 'partners/a7000000-0000-0000-0000-000000000002/x/theirs.jpg');
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'S2 FAIL: deleted % foreign files', n; end if;
  raise notice 'S2 PASS: foreign and admin files cannot be deleted';
  delete from storage.objects where bucket_id = 'images' and name in
    ('p07test/a_t.jpg');
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'S3 FAIL: own thumbnail (%)', n; end if;
  raise notice 'S3 PASS: the thumbnail of an own photo can be deleted';
  delete from storage.objects where bucket_id = 'images' and name in
    ('p07test/a.jpg', 'partners/a7000000-0000-0000-0000-000000000001/x/own.jpg', 'reviews/a7000000-0000-0000-0000-000000000001/r.jpg');
  get diagnostics n = row_count;
  if n <> 3 then raise exception 'S4 FAIL: own files (%)', n; end if;
  raise notice 'S4 PASS: own files can be deleted';
end $$;
reset role;

rollback;
