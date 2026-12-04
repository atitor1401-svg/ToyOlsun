-- P0-7: a signed-in user can delete only their own files in the images bucket.
-- Until now any signed-in user could delete anyone's photos.
-- "Own" = uploaded by them, or inside their folder, or the _t thumbnail of a
-- photo they uploaded. Builds 1.2.x delete only their own uploads. Files added
-- by the admin tool (no uploader) can now be removed only by the server.
-- DO NOT apply to production without explicit approval.
begin;

create or replace function public.can_delete_image(p_name text, p_owner text)
returns boolean language sql security definer stable set search_path = public
as $func$
  select auth.uid() is not null and coalesce(
    p_owner = auth.uid()::text
    or p_name like 'partners/' || auth.uid()::text || '/%'
    or p_name like 'reviews/' || auth.uid()::text || '/%'
    or (p_name ~ '_t\.jpg$' and exists (
          select 1 from storage.objects base
           where base.bucket_id = 'images' and base.owner_id = auth.uid()::text
             and base.name = regexp_replace(p_name, '_t\.jpg$', '.jpg'))),
    false);
$func$;
revoke all on function public.can_delete_image(text, text) from public, anon;
grant execute on function public.can_delete_image(text, text) to authenticated;

drop policy if exists "give authenticated users delete access to images bucket" on storage.objects;
drop policy if exists "images: delete own files" on storage.objects;
create policy "images: delete own files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'images' and public.can_delete_image(name, owner_id));

commit;

-- ============================ Rollback ============================
-- drop policy if exists "images: delete own files" on storage.objects;
-- create policy "give authenticated users delete access to images bucket" on storage.objects for delete to authenticated using (bucket_id = 'images');
-- drop function if exists public.can_delete_image(text, text);
