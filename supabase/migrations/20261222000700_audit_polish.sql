-- Swiggy Swash: post-audit polish.
-- Uses a sequence for simulated student labels so names never repeat after deletion.

create sequence if not exists public.demo_student_seq start with 1 increment by 1;
revoke all on sequence public.demo_student_seq from public, anon, authenticated;

create or replace function public.admin_add_demo_student(p_window_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_role text;
  v_window public.drop_windows%rowtype;
  v_sim_uid uuid := gen_random_uuid();
  v_sim_num bigint;
  v_sim_name text;
  v_item record;
  v_order_id uuid;
  v_food_total_paise integer;
  v_pin_int integer;
  v_bytes bytea;
  v_pin text;
  v_order_count integer;
  v_current_fee_paise integer;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_uid;

  if v_role is distinct from 'admin' then
    raise exception 'Admin role required' using errcode = '42501';
  end if;

  select * into v_window
  from public.drop_windows
  where id = p_window_id
  for update;

  if not found then
    raise exception 'Drop window not found' using errcode = 'P0002';
  end if;

  if v_window.status <> 'open' or now() >= v_window.lock_at then
    raise exception 'Cannot add simulated student after lock_at' using errcode = '22023';
  end if;

  v_sim_num := nextval('public.demo_student_seq');
  v_sim_name := 'DemoStudent-' || v_sim_num::text;

  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values (
    v_sim_uid,
    'sim-' || v_sim_uid::text || '@demo.invalid',
    jsonb_build_object('name', v_sim_name, 'is_demo', true),
    'authenticated',
    'authenticated'
  );

  update public.profiles
  set name = v_sim_name,
      is_demo = true
  where id = v_sim_uid;

  select mi.id, mi.price_paise
  into v_item
  from public.menu_items mi
  join public.restaurants r on r.id = mi.restaurant_id
  where r.cluster = v_window.cluster
    and mi.is_available = true
  order by md5(v_sim_uid::text || mi.id::text)
  limit 1;

  if v_item.id is null then
    raise exception 'No available menu items in this window cluster' using errcode = 'P0002';
  end if;

  v_food_total_paise := v_item.price_paise;

  insert into public.orders (
    user_id,
    window_id,
    status,
    food_total_paise,
    final_fee_paise,
    is_simulated_payment,
    is_demo
  )
  values (
    v_sim_uid,
    p_window_id,
    'placed',
    v_food_total_paise,
    null,
    true,
    true
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, menu_item_id, quantity, unit_price_paise)
  values (v_order_id, v_item.id, 1, v_item.price_paise);

  loop
    v_bytes := gen_random_bytes(2);
    v_pin_int := (get_byte(v_bytes, 0) * 256) + get_byte(v_bytes, 1);
    exit when v_pin_int < 60000;
  end loop;
  v_pin := lpad((v_pin_int % 10000)::text, 4, '0');

  insert into public.order_pins (order_id, pin, failed_attempts)
  values (v_order_id, v_pin, 0);

  select count(*)::integer into v_order_count
  from public.orders
  where window_id = p_window_id
    and status <> 'cancelled';

  select ft.fee_paise into v_current_fee_paise
  from public.fee_tiers ft
  where ft.min_orders <= greatest(v_order_count, 1)
  order by ft.min_orders desc
  limit 1;

  return jsonb_build_object(
    'ok', true,
    'window_id', p_window_id,
    'student_name', v_sim_name,
    'is_demo', true,
    'order_count', v_order_count,
    'current_fee_paise', v_current_fee_paise
  );
end;
$$;

revoke all on function public.admin_add_demo_student(uuid) from public, anon;
grant execute on function public.admin_add_demo_student(uuid) to authenticated;

-- Optional: daily window generator via pg_cron (enable pg_cron extension in Dashboard first):
-- select cron.schedule(
--   'batch-drop-daily-windows',
--   '30 18 * * *',  -- 00:00 IST daily
--   $$select public.generate_drop_windows(now());$$
-- );
