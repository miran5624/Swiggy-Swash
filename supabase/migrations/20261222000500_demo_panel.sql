-- Swiggy Swash: Admin-only demo panel RPCs with explicit is_demo flags.
-- Resetting demo data NEVER deletes real accounts or real orders.

alter table public.profiles
  add column if not exists is_demo boolean not null default false;

alter table public.drop_windows
  add column if not exists is_demo boolean not null default false;

alter table public.orders
  add column if not exists is_demo boolean not null default false;

-- Update get_window_manifest to expose is_demo on each bag (still NEVER reads order_pins).
create or replace function public.get_window_manifest(p_window_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_role text;
  v_window public.drop_windows%rowtype;
  v_gate_name text;
  v_bags jsonb;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_uid;

  if v_role is null or v_role not in ('rider', 'admin') then
    raise exception 'Only riders and admins can view window manifests' using errcode = '42501';
  end if;

  select *
  into v_window
  from public.drop_windows
  where id = p_window_id;

  if not found then
    raise exception 'Drop window not found' using errcode = 'P0002';
  end if;

  if v_window.status = 'open' and now() >= v_window.lock_at then
    perform public._lock_window_internal(p_window_id);
    select * into v_window from public.drop_windows where id = p_window_id;
  end if;

  select g.name into v_gate_name
  from public.gates g
  where g.id = v_window.gate_id;

  with ranked_orders as (
    select
      o.id,
      row_number() over (order by o.created_at asc, o.id asc)::integer as bag_number,
      coalesce(nullif(split_part(trim(p.name), ' ', 1), ''), 'Student') as student_first_name,
      o.status,
      o.food_total_paise,
      o.final_fee_paise,
      o.is_demo,
      o.created_at
    from public.orders o
    join public.profiles p on p.id = o.user_id
    where o.window_id = p_window_id
      and o.status <> 'cancelled'
    order by o.created_at asc, o.id asc
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'order_id', ro.id,
        'bag_number', ro.bag_number,
        'student_first_name', ro.student_first_name,
        'status', ro.status,
        'food_total_paise', ro.food_total_paise,
        'final_fee_paise', ro.final_fee_paise,
        'is_demo', ro.is_demo,
        'created_at', ro.created_at,
        'items', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'menu_item_id', oi.menu_item_id,
              'item_name', mi.name,
              'restaurant_id', r.id,
              'restaurant_name', r.name,
              'quantity', oi.quantity
            )
            order by r.name asc, mi.name asc
          )
          from public.order_items oi
          join public.menu_items mi on mi.id = oi.menu_item_id
          join public.restaurants r on r.id = mi.restaurant_id
          where oi.order_id = ro.id
        ), '[]'::jsonb)
      )
      order by ro.bag_number asc
    ),
    '[]'::jsonb
  )
  into v_bags
  from ranked_orders ro;

  return jsonb_build_object(
    'window_id', v_window.id,
    'gate_id', v_window.gate_id,
    'gate_name', coalesce(v_gate_name, 'Hostel Gate'),
    'cluster', v_window.cluster,
    'drop_at', v_window.drop_at,
    'lock_at', v_window.lock_at,
    'status', v_window.status,
    'last_arrival_alert_at', v_window.last_arrival_alert_at,
    'bags', v_bags
  );
end;
$$;

revoke all on function public.get_window_manifest(uuid) from public, anon;
grant execute on function public.get_window_manifest(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 1. admin_create_demo_window(p_gate_id)
--    Creates a demo drop window whose lock_at is 3 minutes from now.
-- ---------------------------------------------------------------------------

create or replace function public.admin_create_demo_window(p_gate_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_role text;
  v_gate public.gates%rowtype;
  v_cluster text;
  v_drop_at timestamptz := now() + interval '23 minutes';
  v_window public.drop_windows%rowtype;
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

  if p_gate_id is not null then
    select * into v_gate from public.gates where id = p_gate_id;
  else
    select * into v_gate from public.gates order by case when name = 'Hostel-J' then 0 else 1 end, name limit 1;
  end if;

  if not found then
    raise exception 'No gate found' using errcode = 'P0002';
  end if;

  select r.cluster into v_cluster
  from public.restaurants r
  order by r.cluster
  limit 1;

  if v_cluster is null then
    raise exception 'No restaurant cluster found' using errcode = 'P0002';
  end if;

  insert into public.drop_windows (gate_id, cluster, drop_at, status, is_demo)
  values (v_gate.id, v_cluster, v_drop_at, 'open', true)
  returning * into v_window;

  return jsonb_build_object(
    'window_id', v_window.id,
    'gate_id', v_gate.id,
    'gate_name', v_gate.name,
    'cluster', v_window.cluster,
    'drop_at', v_window.drop_at,
    'lock_at', v_window.lock_at,
    'status', v_window.status,
    'is_demo', v_window.is_demo
  );
end;
$$;

revoke all on function public.admin_create_demo_window(uuid) from public, anon;
grant execute on function public.admin_create_demo_window(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. admin_add_demo_student(p_window_id)
--    Creates ONE clearly flagged simulated student (is_demo = true) and places
--    an order in the given open window. Never returns the generated PIN.
-- ---------------------------------------------------------------------------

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
  v_sim_num integer;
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

  select count(*)::integer + 1 into v_sim_num
  from public.profiles p
  where p.is_demo = true;

  v_sim_name := 'DemoStudent-' || v_sim_num;

  -- Synthetic auth user flagged via .demo.invalid domain and metadata.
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

  -- Pick one deterministic-yet-varied available menu item from the window cluster.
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

-- ---------------------------------------------------------------------------
-- 3. admin_reset_demo_data()
--    Deletes ONLY is_demo = true orders, unused demo windows, and simulated
--    student accounts. Real accounts and real orders are NEVER touched.
-- ---------------------------------------------------------------------------

create or replace function public.admin_reset_demo_data()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_role text;
  v_deleted_orders integer := 0;
  v_deleted_windows integer := 0;
  v_deleted_students integer := 0;
  v_demo_user_ids uuid[];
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

  -- 1. Delete only demo orders (cascades order_items and order_pins).
  delete from public.orders
  where is_demo = true;
  get diagnostics v_deleted_orders = row_count;

  -- 2. Delete only demo windows that have NO real (non-demo) orders attached.
  delete from public.drop_windows dw
  where dw.is_demo = true
    and not exists (
      select 1
      from public.orders o
      where o.window_id = dw.id
        and o.is_demo = false
    );
  get diagnostics v_deleted_windows = row_count;

  -- 3. Delete only simulated student accounts (is_demo = true, role = 'student', no remaining orders).
  select coalesce(array_agg(p.id), array[]::uuid[])
  into v_demo_user_ids
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.is_demo = true
    and p.role = 'student'
    and u.email like 'sim-%@demo.invalid'
    and not exists (
      select 1
      from public.orders o
      where o.user_id = p.id
    );

  if array_length(v_demo_user_ids, 1) > 0 then
    delete from auth.users
    where id = any(v_demo_user_ids);
    get diagnostics v_deleted_students = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'deleted_orders', v_deleted_orders,
    'deleted_windows', v_deleted_windows,
    'deleted_demo_students', v_deleted_students
  );
end;
$$;

revoke all on function public.admin_reset_demo_data() from public, anon;
grant execute on function public.admin_reset_demo_data() to authenticated;
