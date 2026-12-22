-- Swiggy Swash: Realtime broadcast trigger carrying ONLY aggregate window counts.
-- Zero personal data (no user_id, order_id, name, or PIN) is ever broadcast.

create or replace function public.broadcast_window_counts()
returns trigger
language plpgsql
security definer
set search_path = public, realtime, pg_temp
as $$
declare
  v_window_id uuid;
  v_window public.drop_windows%rowtype;
  v_order_count integer;
  v_current_fee_paise integer;
  v_next_min_orders integer;
  v_next_fee_paise integer;
  v_payload jsonb;
begin
  if tg_table_name = 'orders' then
    v_window_id := coalesce(new.window_id, old.window_id);
  else
    v_window_id := coalesce(new.id, old.id);
  end if;

  if v_window_id is null then
    return coalesce(new, old);
  end if;

  select *
  into v_window
  from public.drop_windows
  where id = v_window_id;

  if not found then
    return coalesce(new, old);
  end if;

  select count(*)::integer
  into v_order_count
  from public.orders
  where window_id = v_window_id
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

  v_payload := jsonb_build_object(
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

  -- Public channel carrying strictly aggregate counts (no PII).
  begin
    perform realtime.send(
      v_payload,
      'counts_updated',
      'window-counts',
      false
    );
  exception
    when undefined_function or invalid_schema_name then
      -- Safe no-op on plain Postgres environments without Supabase Realtime.
      null;
  end;

  return coalesce(new, old);
end;
$$;

revoke all on function public.broadcast_window_counts() from public, anon, authenticated;

drop trigger if exists orders_broadcast_window_counts on public.orders;
create trigger orders_broadcast_window_counts
  after insert or update of status or delete on public.orders
  for each row
  execute function public.broadcast_window_counts();

drop trigger if exists drop_windows_broadcast_counts on public.drop_windows;
create trigger drop_windows_broadcast_counts
  after update of status on public.drop_windows
  for each row
  execute function public.broadcast_window_counts();
