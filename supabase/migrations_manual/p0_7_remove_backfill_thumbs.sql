-- P0-7: remove the finished one-off thumbnail backfill.
-- Together with: supabase functions delete backfill-thumbs
-- Destructive (drops a function): run only with the owner's explicit approval.
drop function if exists public.images_needing_thumbs(integer);
-- Note: the P0-1 migration revokes rights on this function; apply P0-1 first.
