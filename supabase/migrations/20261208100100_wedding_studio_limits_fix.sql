-- Fix: the limits trigger referenced columns of other tables in one expression (failed on insert). Applied 2026-12-08.
create or replace function public.wedding_limits() returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if tg_table_name = 'weddings' then
    select count(*) into n from public.weddings where owner_id = new.owner_id;
    if n >= 3 then raise exception 'limit: 3 weddings per account'; end if;
  elsif tg_table_name = 'wedding_guests' then
    select count(*) into n from public.wedding_guests where wedding_id = new.wedding_id;
    if n >= 1500 then raise exception 'limit: 1500 guests'; end if;
  elsif tg_table_name = 'wedding_tables' then
    select count(*) into n from public.wedding_tables where wedding_id = new.wedding_id;
    if n >= 200 then raise exception 'limit: 200 tables'; end if;
  elsif tg_table_name = 'wedding_program' then
    select count(*) into n from public.wedding_program where wedding_id = new.wedding_id;
    if n >= 60 then raise exception 'limit: 60 events'; end if;
  end if;
  return new;
end $$;
revoke all on function public.wedding_limits() from public, anon, authenticated;
