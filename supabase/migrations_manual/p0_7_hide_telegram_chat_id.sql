-- P0-7, LATER step: telegram_chat_id is no longer readable by the app.
-- !! BREAKS builds up to 1.2.1: they ask for all columns (select *) and would
-- get "permission denied" — empty catalogue. Run only when those builds are no
-- longer in use, after the new submit-order is deployed.
-- A column added to public.service later needs its own grant here.
begin;
revoke select on public.service from anon, authenticated;
grant select (id, created_at, title, price, unit, rating, img, category, tags, event_type, address, phone,
              description, capacity, images, owner_id, status, promo_active)
  on public.service to anon, authenticated;
commit;

-- Rollback: grant select on public.service to anon, authenticated;
