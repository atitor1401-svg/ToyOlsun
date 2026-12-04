-- P0-1 SQL tests. Run on a Supabase BRANCH/COPY, as a privileged role
-- (postgres/service_role), AFTER applying 20261202193500_p0_1_role_protection.sql.
-- Self-contained: creates test users, asserts, and ROLLBACKs (nothing persists).
-- A failing test RAISES EXCEPTION (aborts the script); a passing one prints "PASS".
-- Pattern for "must be blocked" tests: run the action in an inner block that
-- catches the error into `blocked`; if it was NOT blocked, raise FAIL.
-- NOTE: auth.users columns vary by Supabase version; adjust the INSERT if it errors.
-- Service / customer_request inserts use a minimal column set — adjust to the real
-- schema if a NOT NULL column without default is missing.
-- NOT RUN here (Supabase not connected) — mark "не проверено" until executed.

begin;

-- ---- Test users (customer, partner, and a fresh one with no profile) ----
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'p01_customer@test.local', '', now(), now(), now()),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'p01_partner@test.local',  '', now(), now(), now()),
  ('00000000-0000-0000-0000-000000000000', '33333333-3333-3333-3333-333333333333', 'authenticated', 'authenticated', 'p01_fresh@test.local',    '', now(), now(), now());

insert into public.profiles (id, role) values
  ('11111111-1111-1111-1111-111111111111', 'customer'),
  ('22222222-2222-2222-2222-222222222222', 'partner');

-- ===== T1: a customer CANNOT change their own role (must be blocked) =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  begin
    update public.profiles set role = 'partner' where id = auth.uid();
  exception when others then blocked := true;
  end;
  if not blocked then raise exception 'T1 FAIL: role change was allowed'; end if;
  raise notice 'T1 PASS: role change blocked';
end $$;
reset role;

-- ===== T2: a same-role UPDATE is still allowed (old builds keep working) =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$
begin
  update public.profiles set full_name = 'same role ok' where id = auth.uid();
  raise notice 'T2 PASS: same-role update allowed';
exception when others then raise exception 'T2 FAIL: same-role update blocked: %', sqlerrm;
end $$;
reset role;

-- ===== T3: CHECK rejects an invalid role on INSERT (must be blocked) =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  begin
    insert into public.profiles (id, role) values (auth.uid(), 'admin');
  exception when others then blocked := true;
  end;
  if not blocked then raise exception 'T3 FAIL: invalid role was accepted'; end if;
  raise notice 'T3 PASS: invalid role rejected';
end $$;
reset role;

-- ===== T4: is_partner() / is_customer() return the right value =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$
begin
  if not public.is_partner() then raise exception 'T4 FAIL: is_partner() false for partner'; end if;
  if public.is_customer() then raise exception 'T4 FAIL: is_customer() true for partner'; end if;
  raise notice 'T4 PASS: role helpers correct';
end $$;
reset role;

-- ===== T5: EXECUTE on internal functions is revoked for anon/authenticated =====
do $$
begin
  if has_function_privilege('authenticated', 'public.messages_after_insert()', 'execute')
     then raise exception 'T5 FAIL: authenticated can execute messages_after_insert'; end if;
  if has_function_privilege('anon', 'public.service_pending_notify()', 'execute')
     then raise exception 'T5 FAIL: anon can execute service_pending_notify'; end if;
  if has_function_privilege('authenticated', 'public.images_needing_thumbs(integer)', 'execute')
     then raise exception 'T5 FAIL: authenticated can execute images_needing_thumbs'; end if;
  raise notice 'T5 PASS: EXECUTE revoked for anon/authenticated';
end $$;

-- ===== T6: a customer CANNOT insert a service (must be blocked) =====
-- (minimal columns; adjust to the real service schema if needed)
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  begin
    insert into public.service (owner_id, title, category, status, price)
    values (auth.uid(), 'test', 'venues', 'pending', 1);
  exception when others then blocked := true;
  end;
  if not blocked then raise exception 'T6 FAIL: customer could insert a service'; end if;
  raise notice 'T6 PASS: customer blocked from inserting service';
end $$;
reset role;

-- ===== T7: a partner CAN insert a service (error = FAIL) =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$
begin
  insert into public.service (owner_id, title, category, status, price)
  values (auth.uid(), 'test', 'venues', 'pending', 1);
  raise notice 'T7 PASS: partner can insert service';
exception when others then raise exception 'T7 FAIL: partner could not insert service: %', sqlerrm;
end $$;
reset role;

-- ===== T8: a partner CANNOT create a package request (must be blocked) =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
do $$
declare blocked boolean := false;
begin
  begin
    insert into public.customer_request (customer_id) values (auth.uid());
  exception when others then blocked := true;
  end;
  if not blocked then raise exception 'T8 FAIL: partner could create a request'; end if;
  raise notice 'T8 PASS: partner blocked from creating request';
end $$;
reset role;

-- ===== T9: a customer CAN create a package request (error = FAIL) =====
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
do $$
begin
  insert into public.customer_request (customer_id) values (auth.uid());
  raise notice 'T9 PASS: customer can create request';
exception when others then raise exception 'T9 FAIL: customer could not create request: %', sqlerrm;
end $$;
reset role;

-- ===== T10: a privileged role (postgres/service_role) CAN change role =====
-- Runs as the login role (postgres) — NOT switched to authenticated.
do $$
begin
  update public.profiles set role = 'customer' where id = '22222222-2222-2222-2222-222222222222';
  raise notice 'T10 PASS: privileged role can change role';
exception when others then raise exception 'T10 FAIL: privileged role could not change role: %', sqlerrm;
end $$;

rollback;  -- discard all test data
