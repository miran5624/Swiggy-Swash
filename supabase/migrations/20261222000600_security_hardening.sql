-- Swiggy Swash: pre-deployment security hardening.
-- Fixes found during audit:
--   1. Adds persistent per-user + global-per-role rate limiting on claim_demo_role
--      (returns ok=false instead of raising so failed counts commit!).
--   2. Fixes window_stats next-tier lookup when order_count = 0.
--   3. Caps place_order per-item quantity (1..20) and max distinct items (25) to prevent overflow/abuse.
--   4. Adds max length check (80 chars) on profiles.name.

-- ---------------------------------------------------------------------------
-- 1. Profile display name length bound
-- ---------------------------------------------------------------------------
alter table public.profiles
  drop constraint if exists profiles_name_length_check;

alter table public.profiles
  add constraint profiles_name_length_check
  check (char_length(name) <= 80);

-- ---------------------------------------------------------------------------
-- 2. Rate limiting table for claim_demo_role (no client access)
-- ---------------------------------------------------------------------------
create table if not exists public.demo_role_rate_limits (
  bucket_key text primary key,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz
);

alter table public.demo_role_rate_limits enable row level security;
revoke all on public.demo_role_rate_limits from public, anon, authenticated;

-- Replace claim_demo_role with per-user (5 / 15m) + global-per-role (25 / 15m) rate limits.
-- Returns JSON { ok, error, failed_attempts, locked_until } instead of raising on wrong passcode
-- so attempt counters persist and commit.
create or replace function public.claim_demo_role(p_passcode text, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_hash text;
  v_user_key text;
  v_global_key text;
  v_user_row public.demo_role_rate_limits%rowtype;
  v_global_row public.demo_role_rate_limits%rowtype;
  v_now timestamptz := now();
  v_window interval := interval '15 minutes';
  v_lock_duration interval := interval '15 minutes';
  v_user_limit integer := 5;
  v_global_limit integer := 25;
  v_new_user_attempts integer;
  v_new_global_attempts integer;
  v_locked_until timestamptz;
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

  v_user_key := 'user:' || v_uid::text;
  v_global_key := 'global:' || p_role;

  insert into public.demo_role_rate_limits (bucket_key)
  values (v_user_key), (v_global_key)
  on conflict (bucket_key) do nothing;

  select * into v_user_row
  from public.demo_role_rate_limits
  where bucket_key = v_user_key
  for update;

  select * into v_global_row
  from public.demo_role_rate_limits
  where bucket_key = v_global_key
  for update;

  -- Reject immediately if either per-user or global role bucket is locked out.
  if v_user_row.locked_until is not null and v_now < v_user_row.locked_until then
    return jsonb_build_object(
      'ok', false,
      'error', 'rate_limited',
      'failed_attempts', v_user_row.failed_attempts,
      'locked_until', v_user_row.locked_until
    );
  end if;

  if v_global_row.locked_until is not null and v_now < v_global_row.locked_until then
    return jsonb_build_object(
      'ok', false,
      'error', 'rate_limited',
      'locked_until', v_global_row.locked_until
    );
  end if;

  -- Reset expired rolling windows.
  if v_user_row.window_started_at < v_now - v_window then
    v_user_row.failed_attempts := 0;
    v_user_row.window_started_at := v_now;
    v_user_row.locked_until := null;
  end if;

  if v_global_row.window_started_at < v_now - v_window then
    v_global_row.failed_attempts := 0;
    v_global_row.window_started_at := v_now;
    v_global_row.locked_until := null;
  end if;

  select s.passcode_hash
  into v_hash
  from public.demo_role_secrets s
  where s.role = p_role;

  if v_hash is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'not_configured'
    );
  end if;

  if crypt(p_passcode, v_hash) <> v_hash then
    v_new_user_attempts := v_user_row.failed_attempts + 1;
    v_new_global_attempts := v_global_row.failed_attempts + 1;
    v_locked_until := case
      when v_new_user_attempts >= v_user_limit then v_now + v_lock_duration
      else null
    end;

    update public.demo_role_rate_limits
    set failed_attempts = v_new_user_attempts,
        window_started_at = v_user_row.window_started_at,
        locked_until = v_locked_until
    where bucket_key = v_user_key;

    update public.demo_role_rate_limits
    set failed_attempts = v_new_global_attempts,
        window_started_at = v_global_row.window_started_at,
        locked_until = case
          when v_new_global_attempts >= v_global_limit then v_now + v_lock_duration
          else null
        end
    where bucket_key = v_global_key;

    return jsonb_build_object(
      'ok', false,
      'error', case when v_locked_until is not null then 'rate_limited' else 'invalid_passcode' end,
      'failed_attempts', v_new_user_attempts,
      'locked_until', v_locked_until
    );
  end if;

  -- Successful claim: clear caller's failed attempt counter.
  update public.demo_role_rate_limits
  set failed_attempts = 0,
      window_started_at = v_now,
      locked_until = null
  where bucket_key = v_user_key;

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

-- ---------------------------------------------------------------------------
-- 3. Fix window_stats next-tier lookup when order_count = 0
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
    and ft.fee_paise < v_current_fee_paise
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
-- 4. Cap place_order quantity (1..20) and item count (<= 25) to prevent overflow/DoS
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

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 25 then
    raise exception 'Order must contain between 1 and 25 item entries' using errcode = '22023';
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

  select count(*)::integer
  into v_bad_qty_count
  from jsonb_array_elements(p_items) as elem
  where jsonb_typeof(elem) <> 'object'
     or not (elem ? 'menu_item_id')
     or not (elem ? 'quantity')
     or jsonb_typeof(elem -> 'quantity') <> 'number'
     or (elem ->> 'quantity') !~ '^([1-9]|1[0-9]|20)$'
     or (elem ->> 'menu_item_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  if v_bad_qty_count > 0 then
    raise exception 'Each item must have a valid menu_item_id and integer quantity between 1 and 20' using errcode = '22023';
  end if;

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
         or req.quantity > 20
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
    raise exception 'One or more items are unavailable, exceed max qty 20, or belong to another cluster' using errcode = '22023';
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
