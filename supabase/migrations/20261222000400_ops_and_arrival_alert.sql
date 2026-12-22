-- Swiggy Swash: ops manifest RPC (no PINs!) and "Arriving in 5 minutes" Realtime alert.
-- All functions are SECURITY DEFINER with a fixed search_path and explicit auth + role checks.

alter table public.drop_windows
  add column if not exists last_arrival_alert_at timestamptz;

-- ---------------------------------------------------------------------------
-- 1. get_window_manifest(window_id)
--    Rider & admin only. Returns deterministic bag numbers (1..N), student first name,
--    order status/totals, and items (with restaurant name). NEVER reads order_pins.
-- ---------------------------------------------------------------------------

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

  -- Auto-lock once lock_at has passed so ops always see finalized state & fees.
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
-- 2. send_arrival_alert(window_id, eta_minutes)
--    Rider & admin only. Stores timestamp and broadcasts a non-PII Realtime event
--    so students in that window see "Arriving in 5 minutes".
-- ---------------------------------------------------------------------------

create or replace function public.send_arrival_alert(
  p_window_id uuid,
  p_eta_minutes integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = public, realtime, pg_temp
as $$
declare
  v_uid uuid;
  v_role text;
  v_window public.drop_windows%rowtype;
  v_gate_name text;
  v_eta integer;
  v_sent_at timestamptz := now();
  v_payload jsonb;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_uid;

  if v_role is null or v_role not in ('rider', 'admin') then
    raise exception 'Only riders and admins can send arrival alerts' using errcode = '42501';
  end if;

  select *
  into v_window
  from public.drop_windows
  where id = p_window_id
  for update;

  if not found then
    raise exception 'Drop window not found' using errcode = 'P0002';
  end if;

  if v_window.status = 'cancelled' then
    raise exception 'Cannot send arrival alert for a cancelled window' using errcode = '22023';
  end if;

  v_eta := greatest(1, least(coalesce(p_eta_minutes, 5), 60));

  update public.drop_windows
  set last_arrival_alert_at = v_sent_at
  where id = p_window_id;

  select g.name into v_gate_name
  from public.gates g
  where g.id = v_window.gate_id;

  v_payload := jsonb_build_object(
    'window_id', v_window.id,
    'gate_name', coalesce(v_gate_name, 'Hostel Gate'),
    'eta_minutes', v_eta,
    'sent_at', v_sent_at
  );

  begin
    perform realtime.send(
      v_payload,
      'arriving_soon',
      'window-alerts',
      false
    );
  exception
    when undefined_function or invalid_schema_name then
      null;
  end;

  return jsonb_build_object(
    'ok', true,
    'window_id', v_window.id,
    'gate_name', coalesce(v_gate_name, 'Hostel Gate'),
    'eta_minutes', v_eta,
    'sent_at', v_sent_at
  );
end;
$$;

revoke all on function public.send_arrival_alert(uuid, integer) from public, anon;
grant execute on function public.send_arrival_alert(uuid, integer) to authenticated;
