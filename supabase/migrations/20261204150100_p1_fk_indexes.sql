-- P1 / P2-1.3: indexes for foreign keys that have none (read from production
-- on 2026-12-04, plus the new envelope table). Index names shared with the P0
-- migrations make this a no-op where they already exist. Tables are small, so a
-- plain (non-concurrent) build is enough. DO NOT apply without approval.
begin;
create index if not exists push_tokens_user_id_idx          on public.push_tokens (user_id);
create index if not exists favorites_service_id_idx         on public.favorites (service_id);
create index if not exists messages_sender_id_idx           on public.messages (sender_id);
create index if not exists orders_customer_id_idx           on public.orders (customer_id);
create index if not exists orders_service_owner_id_idx      on public.orders (service_owner_id);
create index if not exists customer_reviews_customer_id_idx on public.customer_reviews (customer_id);
create index if not exists customer_reviews_service_id_idx  on public.customer_reviews (service_id);
create index if not exists review_likes_customer_id_idx     on public.review_likes (customer_id);
create index if not exists service_owner_id_idx             on public.service (owner_id);
create index if not exists reviews_service_id_idx           on public.reviews (service_id);
create index if not exists request_offer_item_idx           on public.request_offer (item_id);
create index if not exists request_offer_service_idx        on public.request_offer (service_id);
create index if not exists request_recipient_service_idx    on public.request_recipient (service_id);
create index if not exists request_recipient_customer_idx   on public.request_recipient (customer_id, status);
commit;

-- Rollback: drop index if exists public.<name>; for each name above.
