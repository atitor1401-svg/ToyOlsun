-- Run after 20261205100000_c1_storage_upload.sql inside a rolled-back
-- transaction. The size / type limits are enforced by the Storage API, not by
-- SQL; here only the settings are checked.
begin;
set local role anon;
set local "request.jwt.claims" = '{"role":"anon"}';
do $$
declare blocked boolean := false;
begin
  begin insert into storage.objects (bucket_id, name) values ('images', 'zz-c1/guest.jpg');
  exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'U1 FAIL: a guest can still upload'; end if;
  raise notice 'U1 PASS: a guest cannot upload';
  if (select count(*) from storage.objects where bucket_id = 'images') = 0 then raise exception 'U2 FAIL: photos not readable'; end if;
  raise notice 'U2 PASS: a guest still reads photos';
end $$;
reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin
  insert into storage.objects (bucket_id, name, owner_id) values
    ('images', 'partners/zz-old-style/1.jpg', auth.uid()::text),
    ('images', 'partners/c1000000-0000-0000-0000-000000000001/new/1.jpg', auth.uid()::text),
    ('images', 'reviews/c1000000-0000-0000-0000-000000000001/1.jpg', auth.uid()::text),
    ('images', 'partners/video-thumb/zz-1.jpg', auth.uid()::text);
  raise notice 'U3 PASS: signed-in uploads work for the paths of all builds';
end $$;
reset role;
do $$ begin
  if (select file_size_limit from storage.buckets where id = 'images') <> 1048576
     or (select allowed_mime_types from storage.buckets where id = 'images') <> array['image/jpeg','image/png','image/webp'] then
    raise exception 'U4 FAIL: limits not set';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'images' and (metadata->>'size')::bigint > 1048576) then
    raise exception 'U4 FAIL: an existing photo is larger than the limit';
  end if;
  raise notice 'U4 PASS: limits set; no existing file exceeds them';
end $$;
rollback;
