-- Swiggy Swash: transactional SQL tests for RPC business rules & RLS.
-- Run in Supabase SQL Editor (or psql / supabase db query) AFTER applying migrations + seed.sql.
-- Everything runs inside a transaction and ends with ROLLBACK, leaving no test data behind.

begin;

do $$
declare
  v_gate_id uuid;
  v_cluster text := 'adityapur-main';
  v_item1_id uuid;
  v_item1_price integer;
  v_item2_id uuid;
  v_item2_price integer;
  v_late_window_id uuid;
  v_open_window_id uuid;

  v_student_ids uuid[] := array[
    '00000000-0000-4000-8000-000000000001'::uuid,
    '00000000-0000-4000-8000-000000000002'::uuid,
    '00000000-0000-4000-8000-000000000003'::uuid,
    '00000000-0000-4000-8000-000000000004'::uuid,
    '00000000-0000-4000-8000-000000000005'::uuid,
    '00000000-0000-4000-8000-000000000006'::uuid,
    '00000000-0000-4000-8000-000000000007'::uuid,
    '00000000-0000-4000-8000-000000000008'::uuid,
    '00000000-0000-4000-8000-000000000009'::uuid,
    '00000000-0000-4000-8000-000000000010'::uuid
  ];
  v_rider_id uuid := '00000000-0000-4000-8000-000000000091'::uuid;
  v_admin_id uuid := '00000000-0000-4000-8000-000000000092'::uuid;

  v_idx integer;
  v_order_res jsonb;
  v_order_1_id uuid;
  v_order_1_pin text;
  v_wrong_pin text;
  v_stats jsonb;
  v_lock_res jsonb;
  v_verify_res jsonb;
  v_pin_count integer;
  v_distinct_fees integer;
  v_fee_value integer;
  v_raised boolean;
begin
  -- Setup fixtures (as postgres owner)
  select id into v_gate_id from public.gates where name = 'Hostel-J' limit 1;
  if v_gate_id is null then
    raise exception 'TEST SETUP FAILED: seed.sql must be applied first (Hostel-J gate missing)';
  end if;

  select mi.id, mi.price_paise
  into v_item1_id, v_item1_price
  from public.menu_items mi
  join public.restaurants r on r.id = mi.restaurant_id
  where r.cluster = v_cluster
  order by mi.price_paise asc
  limit 1;

  select mi.id, mi.price_paise
  into v_item2_id, v_item2_price
  from public.menu_items mi
  join public.restaurants r on r.id = mi.restaurant_id
  where r.cluster = v_cluster and mi.id <> v_item1_id
  order by mi.price_paise desc
  limit 1;

  -- Create 10 synthetic auth users (signup trigger auto-creates student profiles) + rider + admin
  for v_idx in 1..10 loop
    insert into auth.users (id, email, raw_user_meta_data, aud, role)
    values (
      v_student_ids[v_idx],
      'bd-test-student-' || v_idx || '@example.test',
      jsonb_build_object('name', 'Test Student ' || v_idx),
      'authenticated',
      'authenticated'
    );
  end loop;

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (v_rider_id, 'bd-test-rider@example.test', '{"name":"Test Rider"}'::jsonb, 'authenticated', 'authenticated'),
    (v_admin_id, 'bd-test-admin@example.test', '{"name":"Test Admin"}'::jsonb, 'authenticated', 'authenticated');

  update public.profiles set role = 'rider' where id = v_rider_id;
  update public.profiles set role = 'admin' where id = v_admin_id;

  -- One already-past-lock_at window and one open future window
  insert into public.drop_windows (gate_id, cluster, drop_at, status)
  values (v_gate_id, v_cluster, now() + interval '5 minutes', 'open')
  returning id into v_late_window_id;

  insert into public.drop_windows (gate_id, cluster, drop_at, status)
  values (v_gate_id, v_cluster, now() + interval '3 hours', 'open')
  returning id into v_open_window_id;

  -- =========================================================================
  -- TEST 1: Late order rejected after lock_at
  -- =========================================================================
  execute 'set local role authenticated';
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_student_ids[1], 'role', 'authenticated')::text,
    true
  );

  v_raised := false;
  begin
    perform public.place_order(
      v_late_window_id,
      jsonb_build_array(jsonb_build_object('menu_item_id', v_item1_id, 'quantity', 1))
    );
  exception when others then
    v_raised := true;
  end;
  if not v_raised then
    raise exception 'TEST 1 FAILED: late order after lock_at should have been rejected';
  end if;
  raise notice 'PASS TEST 1: late order rejected after lock_at';

  -- =========================================================================
  -- TEST 2: Forged price ignored; server computes total from menu_items
  -- =========================================================================
  v_order_res := public.place_order(
    v_open_window_id,
    jsonb_build_array(
      jsonb_build_object('menu_item_id', v_item1_id, 'quantity', 2, 'price_paise', 1, 'unit_price_paise', 1),
      jsonb_build_object('menu_item_id', v_item2_id, 'quantity', 1, 'price', 1, 'food_total_paise', 1)
    )
  );
  v_order_1_id := (v_order_res ->> 'order_id')::uuid;
  v_order_1_pin := v_order_res ->> 'pin';

  if (v_order_res ->> 'food_total_paise')::integer <> (v_item1_price * 2 + v_item2_price) then
    raise exception 'TEST 2 FAILED: expected %, got %',
      (v_item1_price * 2 + v_item2_price),
      (v_order_res ->> 'food_total_paise');
  end if;
  if v_order_1_pin !~ '^[0-9]{4}$' then
    raise exception 'TEST 2 FAILED: PIN is not 4 digits: %', v_order_1_pin;
  end if;
  raise notice 'PASS TEST 2: forged price ignored, authoritative total computed & 4-digit PIN created';

  -- =========================================================================
  -- TEST 3: Fee tiers at 4, 5, 9, 10 orders + lock_window sets same final fee
  -- =========================================================================
  for v_idx in 2..10 loop
    perform set_config(
      'request.jwt.claims',
      json_build_object('sub', v_student_ids[v_idx], 'role', 'authenticated')::text,
      true
    );
    perform public.place_order(
      v_open_window_id,
      jsonb_build_array(jsonb_build_object('menu_item_id', v_item1_id, 'quantity', 1))
    );

    v_stats := public.window_stats(v_open_window_id);

    if v_idx = 4 then
      if (v_stats ->> 'order_count')::integer <> 4
         or (v_stats ->> 'current_fee_paise')::integer <> 4500
         or (v_stats ->> 'orders_needed_for_next_tier')::integer <> 1 then
        raise exception 'TEST 3 FAILED at 4 orders: %', v_stats;
      end if;
    elsif v_idx = 5 then
      if (v_stats ->> 'order_count')::integer <> 5
         or (v_stats ->> 'current_fee_paise')::integer <> 2500
         or (v_stats ->> 'orders_needed_for_next_tier')::integer <> 5 then
        raise exception 'TEST 3 FAILED at 5 orders: %', v_stats;
      end if;
    elsif v_idx = 9 then
      if (v_stats ->> 'order_count')::integer <> 9
         or (v_stats ->> 'current_fee_paise')::integer <> 2500
         or (v_stats ->> 'orders_needed_for_next_tier')::integer <> 1 then
        raise exception 'TEST 3 FAILED at 9 orders: %', v_stats;
      end if;
    elsif v_idx = 10 then
      if (v_stats ->> 'order_count')::integer <> 10
         or (v_stats ->> 'current_fee_paise')::integer <> 1000
         or (v_stats ->> 'orders_needed_for_next_tier')::integer <> 0 then
        raise exception 'TEST 3 FAILED at 10 orders: %', v_stats;
      end if;
    end if;
  end loop;
  raise notice 'PASS TEST 3a: fee tiers verified at 4/5/9/10 orders';

  -- =========================================================================
  -- TEST 4: Reading another user's PIN (and rider/admin reading PINs)
  -- =========================================================================
  -- Student 2 trying to read Student 1's PIN -> 0 rows
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_student_ids[2], 'role', 'authenticated')::text,
    true
  );
  select count(*)::integer into v_pin_count
  from public.order_pins
  where order_id = v_order_1_id;
  if v_pin_count <> 0 then
    raise exception 'TEST 4 FAILED: student 2 could read student 1 PIN';
  end if;

  -- Rider trying to read Student 1's PIN -> 0 rows
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_rider_id, 'role', 'authenticated')::text,
    true
  );
  select count(*)::integer into v_pin_count
  from public.order_pins
  where order_id = v_order_1_id;
  if v_pin_count <> 0 then
    raise exception 'TEST 4 FAILED: rider could read student 1 PIN';
  end if;

  -- Admin trying to read Student 1's PIN -> 0 rows
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin_id, 'role', 'authenticated')::text,
    true
  );
  select count(*)::integer into v_pin_count
  from public.order_pins
  where order_id = v_order_1_id;
  if v_pin_count <> 0 then
    raise exception 'TEST 4 FAILED: admin could read student 1 PIN';
  end if;

  -- Student 1 reading own PIN -> 1 row
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_student_ids[1], 'role', 'authenticated')::text,
    true
  );
  select count(*)::integer into v_pin_count
  from public.order_pins
  where order_id = v_order_1_id;
  if v_pin_count <> 1 then
    raise exception 'TEST 4 FAILED: student 1 could not read own PIN';
  end if;
  raise notice 'PASS TEST 4: PIN RLS isolates student PINs from other students, riders, and admins';

  -- Lock window as admin and verify all 10 orders receive the exact same final fee (1000 paise)
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin_id, 'role', 'authenticated')::text,
    true
  );
  v_lock_res := public.lock_window(v_open_window_id);
  if (v_lock_res ->> 'final_fee_paise')::integer <> 1000 then
    raise exception 'TEST 3b FAILED: expected final fee 1000, got %', v_lock_res;
  end if;

  select count(distinct final_fee_paise)::integer, min(final_fee_paise)
  into v_distinct_fees, v_fee_value
  from public.orders
  where window_id = v_open_window_id;
  if v_distinct_fees <> 1 or v_fee_value <> 1000 then
    raise exception 'TEST 3b FAILED: expected uniform 1000 paise fee, got distinct=% min=%',
      v_distinct_fees, v_fee_value;
  end if;
  raise notice 'PASS TEST 3b: lock_window applied uniform 1000 paise fee to all 10 orders';

  -- =========================================================================
  -- TEST 6: Student calling verify_pin is rejected
  -- =========================================================================
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_student_ids[1], 'role', 'authenticated')::text,
    true
  );
  v_raised := false;
  begin
    perform public.verify_pin(v_order_1_id, v_order_1_pin);
  exception when others then
    v_raised := true;
  end;
  if not v_raised then
    raise exception 'TEST 6 FAILED: student should not be allowed to call verify_pin';
  end if;
  raise notice 'PASS TEST 6: student calling verify_pin rejected';

  -- =========================================================================
  -- TEST 5: Wrong PIN lockout after 5 failed attempts
  -- =========================================================================
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_rider_id, 'role', 'authenticated')::text,
    true
  );
  v_wrong_pin := case when v_order_1_pin = '0000' then '9999' else '0000' end;

  for v_idx in 1..5 loop
    v_verify_res := public.verify_pin(v_order_1_id, v_wrong_pin);
    if (v_verify_res ->> 'ok')::boolean is true
       or (v_verify_res ->> 'failed_attempts')::integer <> v_idx then
      raise exception 'TEST 5 FAILED on attempt %: %', v_idx, v_verify_res;
    end if;
  end loop;

  if (v_verify_res ->> 'error') <> 'locked_out' then
    raise exception 'TEST 5 FAILED: expected locked_out on attempt 5, got %', v_verify_res;
  end if;

  -- Even the CORRECT PIN must now be blocked after 5 wrong attempts
  v_verify_res := public.verify_pin(v_order_1_id, v_order_1_pin);
  if (v_verify_res ->> 'ok')::boolean is true
     or (v_verify_res ->> 'error') <> 'locked_out' then
    raise exception 'TEST 5 FAILED: correct PIN should remain locked out after 5 wrong attempts: %', v_verify_res;
  end if;
  raise notice 'PASS TEST 5: wrong PIN locks out order after 5 attempts (even correct PIN blocked)';

  -- Reset role before finishing
  execute 'reset role';
  raise notice 'ALL SQL TESTS PASSED.';
end;
$$;

rollback;
