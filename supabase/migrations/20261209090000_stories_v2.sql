-- Stories v2: richer stories from app_announcements (style = 'popup').
-- Additive only: new optional columns + more tap targets. Old app versions ignore
-- the new columns, and unknown actions are a no-op there (checked in Announcements.tsx).
-- DO NOT apply to production without explicit approval.
--
-- How to add a story (Supabase → Table editor → app_announcements → Insert row):
--   style = 'popup', active = true, title_az (+ru/en), image_url,
--   optional: label_az (short name under the circle), ring ('gold'|'red'|'green'|'blue'|'rainbow'),
--   starts_at / ends_at (e.g. New Year 2026-12-20 … 2027-01-07), priority (bigger = further left;
--   100+ = before the automatic "New" / "Top" stories),
--   action + action_value (what the button opens), slides (several pages in one story).
--
-- Rollback:
--   alter table public.app_announcements drop column if exists label_az, drop column if exists label_ru,
--     drop column if exists label_en, drop column if exists ring, drop column if exists slides;
--   alter table public.app_announcements drop constraint app_announcements_action_check,
--     add constraint app_announcements_action_check check (action = any (array['service','category','url']));

begin;

alter table public.app_announcements
  add column if not exists label_az text check (char_length(label_az) <= 14),
  add column if not exists label_ru text check (char_length(label_ru) <= 14),
  add column if not exists label_en text check (char_length(label_en) <= 14),
  add column if not exists ring text check (ring in ('gold','red','green','blue','rainbow')),
  -- extra pages: [{"image_url":"…","title_az":"…","body_az":"…","button_az":"…","action":"…","action_value":"…"}, …]
  add column if not exists slides jsonb check (slides is null or (jsonb_typeof(slides) = 'array' and jsonb_array_length(slides) <= 10));

-- New tap targets: open Mənim Toyum, the estimate, the concierge, or the search.
alter table public.app_announcements drop constraint app_announcements_action_check;
alter table public.app_announcements add constraint app_announcements_action_check
  check (action = any (array['service','category','url','studio','smeta','concierge','search']));

commit;
