-- C1: no uploads without signing in; the server itself limits size and type.
-- (The limits inside the app only bind the app: anyone can call Storage
-- directly.) 1 MB: app targets are 120-150 KB for service photos and 350 KB for
-- review photos; the largest file in the bucket on 2026-12-04 was under 1 MB.
-- No file is deleted or changed. Signed-in uploads keep working in all builds.
-- DO NOT apply to production without explicit approval.
begin;

drop policy if exists "give anon users access to images bucket" on storage.objects;

update storage.buckets
   set file_size_limit = 1048576,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'images';

commit;

-- ============================ Rollback ============================
-- create policy "give anon users access to images bucket" on storage.objects
--   for insert to anon with check (bucket_id = 'images');
-- update storage.buckets set file_size_limit = null, allowed_mime_types = null where id = 'images';
