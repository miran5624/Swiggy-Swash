-- Swiggy Swash: RPC functions with database-enforced business rules.
-- All functions are SECURITY DEFINER, use a fixed search_path, and verify auth inside.
-- Money is integer paise. No passcode hashes are stored in this repo.

-- ---------------------------------------------------------------------------
-- Supporting constraints & secret storage
-- ---------------------------------------------------------------------------

-- Enforce at most one active (non-cancelled) order per user per drop window.
create unique index if not exists orders_one_active_per_user_window_idx
  on public.orders (user_id, window_id)
  where status <> 'cancelled';

-- Stores bcrypt hashes for demo role passcodes. Configured manually by the DB owner in SQL.
-- RLS is enabled with NO policies and NO grants for anon/authenticated.
create table if not exists public.demo_role_secrets (
  role text primary key check (role in ('rider', 'admin')),
  passcode_hash text not null check (char_length(passcode_hash) > 0),
  updated_at timestamptz not null default now()
);

alter table public.demo_role_secrets enable row level security;
revoke all on public.demo_role_secrets from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Internal helper: atomic, idempotent window locking (NOT callable by clients)
-- ---------------------------------------------------------------------------

create or replace function public._lock_window_internal(p_window_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window public.drop_windows%rowtype;
  v_order_count integer;
  v_final_fee_paise integer;
begin
  select *
  into v_window
  from public.drop_windows
  where id = p_window_id
  for update;

  if not found then
    raise exception 'Drop window not found' using errcode = 'P0002';
  end if;

  if v_window.status <> 'open' then
    return false;
  end if;

  select count(*)::integer
  into v_order_count
  from public.orders
  where window_id = p_window_id
    and status <> 'cancelled';

  select ft.fee_paise
  into v_final_fee_paise
  from public.fee_tiers ft
  where ft.min_orders <= greatest(v_order_count, 1)
  order by ft.min_orders desc
  limit 1;

  if v_final_fee_paise is null then
    raise exception 'No fee tier configured' using errcode = 'P0001';
  end if;

  update public.drop_windows
  set status = 'locked'
  where id = p_window_id;

  update public.orders
  set status = 'locked',
      final_fee_paise = v_final_fee_paise
  where window_id = p_window_id
    and status = 'placed';

  return true;
end;
$$;

revoke all on function public._lock_window_internal(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. place_order(window_id, items)
--    p_items JSON array: [{ "menu_item_id": "<uuid>", "quantity": <int> }, ...]
--    Any client-supplied price/total fields are ignored.
-- ---------------------------------------------------------------------------

create or replace function public.place_order(p_window_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_role text;
  v_window public.drop_windows%rowtype;
  v_item_count integer;
  v_bad_qty_count integer;
  v_missing_or_wrong_cluster integer;
  v_food_total_paise integer;
  v_order_id uuid;
  v_pin_int integer;
  v_bytes bytea;
  v_pin text;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_uid;

  if v_role is distinct from 'student' then
    raise exception 'Only students can place orders' using errcode = '42501';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item' using errcode = '22023';
  end if;

  select *
  into v_window
  from public.drop_windows
  where id = p_window_id
  for update;

  if not found then
    raise exception 'Drop window not found' using errcode = 'P0002';
  end if;

  if v_window.status <> 'open' or now() >= v_window.lock_at then
    raise exception 'Drop window is locked and no longer accepting orders' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.orders o
    where o.user_id = v_uid
      and o.window_id = p_window_id
      and o.status <> 'cancelled'
  ) then
    raise exception 'You already have an active order in this drop window' using errcode = '23505';
  end if;

  -- Validate structure and positive integer quantities for every entry.
  select count(*)::integer
  into v_bad_qty_count
  from jsonb_array_elements(p_items) as elem
  where jsonb_typeof(elem) <> 'object'
     or not (elem ? 'menu_item_id')
     or not (elem ? 'quantity')
     or jsonb_typeof(elem -> 'quantity') <> 'number'
     or (elem ->> 'quantity') !~ '^[1-9][0-9]*$'
     or (elem ->> 'menu_item_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  if v_bad_qty_count > 0 then
    raise exception 'Each item must have a valid menu_item_id and positive integer quantity' using errcode = '22023';
  end if;

  -- Aggregate duplicate menu_item_id rows and validate availability + cluster match.
  with requested as (
    select
      (elem ->> 'menu_item_id')::uuid as menu_item_id,
      sum((elem ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as elem
    group by (elem ->> 'menu_item_id')::uuid
  )
  select
    count(*)::integer,
    count(*) filter (
      where mi.id is null
         or mi.is_available is not true
         or r.cluster <> v_window.cluster
    )::integer,
    coalesce(sum(mi.price_paise * req.quantity), 0)::integer
  into
    v_item_count,
    v_missing_or_wrong_cluster,
    v_food_total_paise
  from requested req
  left join public.menu_items mi on mi.id = req.menu_item_id
  left join public.restaurants r on r.id = mi.restaurant_id;

  if v_item_count = 0 then
    raise exception 'Order must contain at least one valid item' using errcode = '22023';
  end if;

  if v_missing_or_wrong_cluster > 0 then
    raise exception 'One or more items are unavailable or do not belong to this window cluster' using errcode = '22023';
  end if;

  insert into public.orders (
    user_id,
    window_id,
    status,
    food_total_paise,
    final_fee_paise,
    is_simulated_payment
  )
  values (
    v_uid,
    p_window_id,
    'placed',
    v_food_total_paise,
    null,
    true
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, menu_item_id, quantity, unit_price_paise)
  select
    v_order_id,
    req.menu_item_id,
    req.quantity,
    mi.price_paise
  from (
    select
      (elem ->> 'menu_item_id')::uuid as menu_item_id,
      sum((elem ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as elem
    group by (elem ->> 'menu_item_id')::uuid
  ) req
  join public.menu_items mi on mi.id = req.menu_item_id;

  -- Generate an unbiased random 4-digit delivery PIN (0000..9999) via CSPRNG.
  loop
    v_bytes := gen_random_bytes(2);
    v_pin_int := (get_byte(v_bytes, 0) * 256) + get_byte(v_bytes, 1);
    exit when v_pin_int < 60000;
  end loop;
  v_pin := lpad((v_pin_int % 10000)::text, 4, '0');

  insert into public.order_pins (order_id, pin, failed_attempts)
  values (v_order_id, v_pin, 0);

  return jsonb_build_object(
    'order_id', v_order_id,
    'window_id', p_window_id,
    'status', 'placed',
    'food_total_paise', v_food_total_paise,
    'final_fee_paise', null,
    'pin', v_pin
  );
end;
$$;

revoke all on function public.place_order(uuid, jsonb) from public, anon;
grant execute on function public.place_order(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. cancel_order(order_id)
--    Allowed only for the owning student and strictly before lock_at.
-- ---------------------------------------------------------------------------

create or replace function public.cancel_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_order public.orders%rowtype;
  v_window public.drop_windows%rowtype;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found or v_order.user_id <> v_uid then
    raise exception 'Order not found or not owned by caller' using errcode = '42501';
  end if;

  if v_order.status <> 'placed' then
    raise exception 'Only placed orders can be cancelled' using errcode = '22023';
  end if;

  select *
  into v_window
  from public.drop_windows
  where id = v_order.window_id
  for update;

  if v_window.status <> 'open' or now() >= v_window.lock_at then
    raise exception 'Orders cannot be cancelled after lock_at' using errcode = '22023';
  end if;

  update public.orders
  set status = 'cancelled'
  where id = p_order_id;

  return jsonb_build_object(
    'order_id', p_order_id,
    'window_id', v_order.window_id,
    'status', 'cancelled'
  );
end;
$$;

revoke all on function public.cancel_order(uuid) from public, anon;
grant execute on function public.cancel_order(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. window_stats(window_id)
--    Returns aggregate order count, current fee, and orders needed for next tier.
--    No personal data. Automatically locks the window on first access after lock_at.
-- ---------------------------------------------------------------------------

create or replace function public.window_stats(p_window_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_window public.drop_windows%rowtype;
  v_order_count integer;
  v_current_fee_paise integer;
  v_next_min_orders integer;
  v_next_fee_paise integer;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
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

  select count(*)::integer
  into v_order_count
  from public.orders
  where window_id = p_window_id
    and status <> 'cancelled';

  select ft.fee_paise
  into v_current_fee_paise
  from public.fee_tiers ft
  where ft.min_orders <= greatest(v_order_count, 1)
  order by ft.min_orders desc
  limit 1;

  select ft.min_orders, ft.fee_paise
  into v_next_min_orders, v_next_fee_paise
  from public.fee_tiers ft
  where ft.min_orders > v_order_count
  order by ft.min_orders asc
  limit 1;

  return jsonb_build_object(
    'window_id', v_window.id,
    'status', v_window.status,
    'drop_at', v_window.drop_at,
    'lock_at', v_window.lock_at,
    'order_count', v_order_count,
    'current_fee_paise', v_current_fee_paise,
    'next_tier_min_orders', v_next_min_orders,
    'next_fee_paise', v_next_fee_paise,
    'orders_needed_for_next_tier',
      case when v_next_min_orders is not null then v_next_min_orders - v_order_count else 0 end
  );
end;
$$;

revoke all on function public.window_stats(uuid) from public, anon;
grant execute on function public.window_stats(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. lock_window(window_id)
--    Callable by admin anytime, or by any authenticated user once lock_at has passed.
-- ---------------------------------------------------------------------------

create or replace function public.lock_window(p_window_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_role text;
  v_window public.drop_windows%rowtype;
  v_locked_now boolean;
  v_order_count integer;
  v_final_fee_paise integer;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_uid;

  select *
  into v_window
  from public.drop_windows
  where id = p_window_id
  for update;

  if not found then
    raise exception 'Drop window not found' using errcode = 'P0002';
  end if;

  if v_role is distinct from 'admin' and now() < v_window.lock_at then
    raise exception 'Only admins can lock a drop window before lock_at' using errcode = '42501';
  end if;

  v_locked_now := public._lock_window_internal(p_window_id);

  select * into v_window from public.drop_windows where id = p_window_id;

  select count(*)::integer, min(o.final_fee_paise)
  into v_order_count, v_final_fee_paise
  from public.orders o
  where o.window_id = p_window_id
    and o.status <> 'cancelled';

  if v_final_fee_paise is null then
    select ft.fee_paise
    into v_final_fee_paise
    from public.fee_tiers ft
    where ft.min_orders <= greatest(v_order_count, 1)
    order by ft.min_orders desc
    limit 1;
  end if;

  return jsonb_build_object(
    'window_id', p_window_id,
    'status', v_window.status,
    'locked_now', v_locked_now,
    'order_count', v_order_count,
    'final_fee_paise', v_final_fee_paise
  );
end;
$$;

revoke all on function public.lock_window(uuid) from public, anon;
grant execute on function public.lock_window(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. verify_pin(order_id, pin)
--    Rider only. Window must be locked (auto-locks if past lock_at).
--    Marks order delivered on match. Blocks permanently after 5 wrong attempts.
--    Wrong PINs return ok=false (no exception) so failed_attempts commits.
-- ---------------------------------------------------------------------------

create or replace function public.verify_pin(p_order_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_role text;
  v_order public.orders%rowtype;
  v_window public.drop_windows%rowtype;
  v_pin_row public.order_pins%rowtype;
  v_new_attempts integer;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_uid;

  if v_role is distinct from 'rider' then
    raise exception 'Only riders can verify delivery PINs' using errcode = '42501';
  end if;

  select *
  into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  select *
  into v_window
  from public.drop_windows
  where id = v_order.window_id
  for update;

  if v_window.status = 'open' and now() >= v_window.lock_at then
    perform public._lock_window_internal(v_window.id);
    select * into v_window from public.drop_windows where id = v_order.window_id;
    select * into v_order from public.orders where id = p_order_id;
  end if;

  if v_window.status not in ('locked', 'preparing', 'out_for_delivery', 'delivered') then
    raise exception 'Drop window must be locked before verifying PINs' using errcode = '22023';
  end if;

  if v_order.status = 'cancelled' then
    raise exception 'Cannot verify PIN for a cancelled order' using errcode = '22023';
  end if;

  if v_order.status = 'delivered' then
    return jsonb_build_object(
      'ok', false,
      'error', 'already_delivered',
      'order_id', p_order_id,
      'status', v_order.status
    );
  end if;

  select *
  into v_pin_row
  from public.order_pins
  where order_id = p_order_id
  for update;

  if not found then
    raise exception 'Order PIN not found' using errcode = 'P0002';
  end if;

  if v_pin_row.failed_attempts >= 5 then
    return jsonb_build_object(
      'ok', false,
      'error', 'locked_out',
      'order_id', p_order_id,
      'failed_attempts', v_pin_row.failed_attempts
    );
  end if;

  if p_pin is null or p_pin !~ '^[0-9]{4}$' or p_pin <> v_pin_row.pin then
    v_new_attempts := v_pin_row.failed_attempts + 1;

    update public.order_pins
    set failed_attempts = v_new_attempts
    where order_id = p_order_id;

    return jsonb_build_object(
      'ok', false,
      'error', case when v_new_attempts >= 5 then 'locked_out' else 'invalid_pin' end,
      'order_id', p_order_id,
      'failed_attempts', v_new_attempts
    );
  end if;

  update public.orders
  set status = 'delivered'
  where id = p_order_id;

  -- If all active orders in the window are now delivered, mark the window delivered.
  if not exists (
    select 1
    from public.orders o
    where o.window_id = v_window.id
      and o.status not in ('delivered', 'cancelled')
  ) then
    update public.drop_windows
    set status = 'delivered'
    where id = v_window.id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'status', 'delivered'
  );
end;
$$;

revoke all on function public.verify_pin(uuid, text) from public, anon;
grant execute on function public.verify_pin(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. claim_demo_role(passcode, role)
--    Grants 'rider' or 'admin' when passcode matches the hash configured by the DB owner.
--    No passcode or hash is stored in this repository.
-- ---------------------------------------------------------------------------

create or replace function public.claim_demo_role(p_passcode text, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_hash text;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_role is null or p_role not in ('rider', 'admin') then
    raise exception 'Role must be rider or admin' using errcode = '22023';
  end if;

  if p_passcode is null or char_length(p_passcode) = 0 then
    raise exception 'Passcode is required' using errcode = '22023';
  end if;

  select s.passcode_hash
  into v_hash
  from public.demo_role_secrets s
  where s.role = p_role;

  if v_hash is null then
    raise exception 'Demo role passcode is not configured' using errcode = '42501';
  end if;

  if crypt(p_passcode, v_hash) <> v_hash then
    raise exception 'Invalid passcode' using errcode = '42501';
  end if;

  update public.profiles
  set role = p_role
  where id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'user_id', v_uid,
    'role', p_role
  );
end;
$$;

revoke all on function public.claim_demo_role(text, text) from public, anon;
grant execute on function public.claim_demo_role(text, text) to authenticated;
