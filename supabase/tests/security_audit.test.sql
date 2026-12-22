-- Swiggy Swash: pre-deployment authorization audit suite.
-- Exercises every RLS policy and RPC as anon, student, and rider.
-- Wrapped in BEGIN ... ROLLBACK so no test rows remain.

begin;

do $$
declare
  v_gate_id uuid;
  v_item_id uuid;
  v_window_id uuid;
  v_order_id uuid;
  v_order_pin text;
  v_student_1 uuid := '00000000-0000-4000-9000-000000000001'::uuid;
  v_student_2 uuid := '00000000-0000-4000-9000-000000000002'::uuid;
  v_rider_id uuid := '00000000-0000-4000-9000-000000000003'::uuid;
  v_res jsonb;
  v_cnt integer;
  v_raised boolean;
  v_i integer;
begin
  select id into v_gate_id from public.gates where name = 'Hostel-J' limit 1;
  select mi.id into v_item_id from public.menu_items mi limit 1;
  if v_gate_id is null or v_item_id is null then
    raise exception 'AUDIT SETUP FAILED: seed.sql must be applied first';
  end if;

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (v_student_1, 'audit-s1@example.test', '{"name":"Audit S1"}'::jsonb, 'authenticated', 'authenticated'),
    (v_student_2, 'audit-s2@example.test', '{"name":"Audit S2"}'::jsonb, 'authenticated', 'authenticated'),
    (v_rider_id, 'audit-r1@example.test', '{"name":"Audit Rider"}'::jsonb, 'authenticated', 'authenticated');

  update public.profiles set role = 'rider' where id = v_rider_id;

  -- Ensure a temporary secret hash exists solely inside this rolled-back transaction.
  insert into public.demo_role_secrets (role, passcode_hash)
  values ('admin', extensions.crypt('temp-audit-only', extensions.gen_salt('bf')))
  on conflict (role) do update set passcode_hash = excluded.passcode_hash;

  insert into public.drop_windows (gate_id, cluster, drop_at, status)
  values (v_gate_id, 'adityapur-main', now() + interval '4 hours', 'open')
  returning id into v_window_id;

  -- Seed 1 real order as Student 1
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_student_1, 'role', 'authenticated')::text, true);
  v_res := public.place_order(v_window_id, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_id, 'quantity', 1)));
  v_order_id := (v_res ->> 'order_id')::uuid;
  v_order_pin := v_res ->> 'pin';

  -- =========================================================================
  -- 1. ANONYMOUS (anon) checks — must fail on private tables & all RPCs
  -- =========================================================================
  execute 'reset role';
  execute 'set local role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}'::text, true);

  foreach v_res in array array[
    jsonb_build_object('sql', 'select * from public.profiles'),
    jsonb_build_object('sql', 'select * from public.orders'),
    jsonb_build_object('sql', 'select * from public.order_items'),
    jsonb_build_object('sql', 'select * from public.order_pins'),
    jsonb_build_object('sql', 'select * from public.demo_role_secrets'),
    jsonb_build_object('sql', 'select * from public.demo_role_rate_limits'),
    jsonb_build_object('sql', format('select public.place_order(%L, ''[]''::jsonb)', v_window_id)),
    jsonb_build_object('sql', format('select public.cancel_order(%L)', v_order_id)),
    jsonb_build_object('sql', format('select public.window_stats(%L)', v_window_id)),
    jsonb_build_object('sql', format('select public.lock_window(%L)', v_window_id)),
    jsonb_build_object('sql', format('select public.verify_pin(%L, ''0000'')', v_order_id)),
    jsonb_build_object('sql', 'select public.claim_demo_role(''x'', ''admin'')'),
    jsonb_build_object('sql', format('select public.get_window_manifest(%L)', v_window_id)),
    jsonb_build_object('sql', format('select public.send_arrival_alert(%L, 5)', v_window_id)),
    jsonb_build_object('sql', 'select public.admin_create_demo_window(null)'),
    jsonb_build_object('sql', format('select public.admin_add_demo_student(%L)', v_window_id)),
    jsonb_build_object('sql', 'select public.admin_reset_demo_data()')
  ] loop
    v_raised := false;
    begin
      execute v_res ->> 'sql';
    exception when others then
      v_raised := true;
    end;
    if not v_raised then
      raise exception 'AUDIT FAILED (anon allowed): %', v_res ->> 'sql';
    end if;
  end loop;
  raise notice 'PASS AUDIT 1: anon blocked from private tables and all RPCs';

  -- =========================================================================
  -- 2. STUDENT 2 checks — cannot read S1 data, mutate orders/role, or call ops/admin RPCs
  -- =========================================================================
  execute 'reset role';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_student_2, 'role', 'authenticated')::text, true);

  select count(*)::integer into v_cnt from public.orders where id = v_order_id;
  if v_cnt <> 0 then raise exception 'AUDIT FAILED: student 2 read student 1 order'; end if;

  select count(*)::integer into v_cnt from public.order_pins where order_id = v_order_id;
  if v_cnt <> 0 then raise exception 'AUDIT FAILED: student 2 read student 1 PIN'; end if;

  select count(*)::integer into v_cnt from public.profiles where id = v_student_1;
  if v_cnt <> 0 then raise exception 'AUDIT FAILED: student 2 read student 1 profile'; end if;

  foreach v_res in array array[
    jsonb_build_object('sql', format('update public.profiles set role = ''admin'' where id = %L', v_student_2)),
    jsonb_build_object('sql', format('insert into public.orders (user_id, window_id, food_total_paise) values (%L, %L, 1)', v_student_2, v_window_id)),
    jsonb_build_object('sql', format('select public.cancel_order(%L)', v_order_id)),
    jsonb_build_object('sql', format('select public.lock_window(%L)', v_window_id)),
    jsonb_build_object('sql', format('select public.verify_pin(%L, %L)', v_order_id, v_order_pin)),
    jsonb_build_object('sql', format('select public.get_window_manifest(%L)', v_window_id)),
    jsonb_build_object('sql', format('select public.send_arrival_alert(%L, 5)', v_window_id)),
    jsonb_build_object('sql', 'select public.admin_create_demo_window(null)'),
    jsonb_build_object('sql', format('select public.admin_add_demo_student(%L)', v_window_id)),
    jsonb_build_object('sql', 'select public.admin_reset_demo_data()'),
    jsonb_build_object('sql', 'select * from public.demo_role_secrets'),
    jsonb_build_object('sql', 'select * from public.demo_role_rate_limits')
  ] loop
    v_raised := false;
    begin
      execute v_res ->> 'sql';
    exception when others then
      v_raised := true;
    end;
    if not v_raised then
      raise exception 'AUDIT FAILED (student allowed): %', v_res ->> 'sql';
    end if;
  end loop;
  raise notice 'PASS AUDIT 2: student blocked from other orders/PINs, role edits, ops, and admin RPCs';

  -- Quantity overflow / absurd quantity rejected
  v_raised := false;
  begin
    perform public.place_order(v_window_id, jsonb_build_array(jsonb_build_object('menu_item_id', v_item_id, 'quantity', 99)));
  exception when others then
    v_raised := true;
  end;
  if not v_raised then
    raise exception 'AUDIT FAILED: quantity > 20 was accepted';
  end if;
  raise notice 'PASS AUDIT 3: quantity > 20 rejected';

  -- claim_demo_role rate limiting: 5 wrong attempts lock out caller (even with correct passcode!)
  for v_i in 1..5 loop
    v_res := public.claim_demo_role('wrong-pass', 'admin');
    if (v_res ->> 'ok')::boolean is true then
      raise exception 'AUDIT FAILED: wrong passcode accepted';
    end if;
  end loop;
  if (v_res ->> 'error') <> 'rate_limited' then
    raise exception 'AUDIT FAILED: expected rate_limited on attempt 5, got %', v_res;
  end if;
  v_res := public.claim_demo_role('temp-audit-only', 'admin');
  if (v_res ->> 'ok')::boolean is true or (v_res ->> 'error') <> 'rate_limited' then
    raise exception 'AUDIT FAILED: correct passcode bypassed rate limit: %', v_res;
  end if;
  raise notice 'PASS AUDIT 4: claim_demo_role locks out after 5 failed attempts';

  -- =========================================================================
  -- 3. RIDER checks — cannot read PINs, mutate orders, lock early, or call admin RPCs
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_rider_id, 'role', 'authenticated')::text, true);

  select count(*)::integer into v_cnt from public.order_pins where order_id = v_order_id;
  if v_cnt <> 0 then raise exception 'AUDIT FAILED: rider read order PIN'; end if;

  foreach v_res in array array[
    jsonb_build_object('sql', format('update public.orders set status = ''delivered'' where id = %L', v_order_id)),
    jsonb_build_object('sql', format('select public.lock_window(%L)', v_window_id)),
    jsonb_build_object('sql', 'select public.admin_create_demo_window(null)'),
    jsonb_build_object('sql', format('select public.admin_add_demo_student(%L)', v_window_id)),
    jsonb_build_object('sql', 'select public.admin_reset_demo_data()')
  ] loop
    v_raised := false;
    begin
      execute v_res ->> 'sql';
    exception when others then
      v_raised := true;
    end;
    if not v_raised then
      raise exception 'AUDIT FAILED (rider allowed): %', v_res ->> 'sql';
    end if;
  end loop;
  raise notice 'PASS AUDIT 5: rider blocked from PINs, direct order writes, early locks, and admin RPCs';

  execute 'reset role';
  raise notice 'ALL SECURITY AUDIT CHECKS PASSED.';
end;
$$;

rollback;
