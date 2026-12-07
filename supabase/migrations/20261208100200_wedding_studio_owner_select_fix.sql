-- Fix: the creator must be able to read the new wedding right away (INSERT … RETURNING). Applied 2026-12-08.
drop policy weddings_select on public.weddings;
create policy weddings_select on public.weddings for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_wedding_member(id));
