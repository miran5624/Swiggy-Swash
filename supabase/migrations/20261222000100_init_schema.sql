-- Swiggy Swash: initial schema, constraints, functions, triggers, and RLS.
-- Concept prototype — demo data only, simulated payments, money stored in integer paise.

-- ---------------------------------------------------------------------------
-- Helper extensions
-- ---------------------------------------------------------------------------
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  role text not null default 'student' check (role in ('student', 'rider', 'admin')),
  created_at timestamptz not null default now()
);

create table public.gates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  cluster text not null check (char_length(trim(cluster)) > 0),
  is_demo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (name, cluster)
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  price_paise integer not null check (price_paise > 0),
  prep_minutes integer not null check (prep_minutes > 0),
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table public.drop_windows (
  id uuid primary key default gen_random_uuid(),
  gate_id uuid not null references public.gates (id) on delete restrict,
  cluster text not null check (char_length(trim(cluster)) > 0),
  drop_at timestamptz not null,
  -- Kept in sync with drop_at - 20 min by trigger below (timestamptz arithmetic is not immutable for generated columns).
  lock_at timestamptz not null,
  status text not null default 'open'
    check (status in ('open', 'locked', 'preparing', 'out_for_delivery', 'delivered', 'cancelled')),
  created_at timestamptz not null default now(),
  constraint drop_windows_lock_at_check check (lock_at = drop_at - interval '20 minutes'),
  constraint drop_windows_unique_slot unique (gate_id, cluster, drop_at)
);

create table public.fee_tiers (
  id uuid primary key default gen_random_uuid(),
  min_orders integer not null unique check (min_orders >= 1),
  fee_paise integer not null check (fee_paise >= 0),
  created_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  window_id uuid not null references public.drop_windows (id) on delete restrict,
  status text not null default 'placed'
    check (status in ('placed', 'locked', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled')),
  food_total_paise integer not null check (food_total_paise >= 0),
  final_fee_paise integer check (final_fee_paise is null or final_fee_paise >= 0),
  is_simulated_payment boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  menu_item_id uuid not null references public.menu_items (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unit_price_paise integer not null check (unit_price_paise > 0),
  created_at timestamptz not null default now(),
  unique (order_id, menu_item_id)
);

create table public.order_pins (
  order_id uuid primary key references public.orders (id) on delete cascade,
  pin text not null check (pin ~ '^[0-9]{4}$'),
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index menu_items_restaurant_id_idx on public.menu_items (restaurant_id);
create index drop_windows_gate_drop_at_idx on public.drop_windows (gate_id, drop_at);
create index drop_windows_status_lock_at_idx on public.drop_windows (status, lock_at);
create index orders_user_id_idx on public.orders (user_id);
create index orders_window_id_idx on public.orders (window_id);
create index orders_status_idx on public.orders (status);
create index order_items_order_id_idx on public.order_items (order_id);

-- ---------------------------------------------------------------------------
-- Trigger functions & helper functions
-- ---------------------------------------------------------------------------

create or replace function public.set_drop_window_lock_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.lock_at := new.drop_at - interval '20 minutes';
  return new;
end;
$$;

create trigger drop_windows_set_lock_at
  before insert or update of drop_at, lock_at on public.drop_windows
  for each row
  execute function public.set_drop_window_lock_at();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger orders_set_updated_at
  before update on public.orders
  for each row
  execute function public.set_updated_at();

-- Defense in depth: clients cannot change their own role (nor anyone else's).
create or replace function public.prevent_profile_role_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role is distinct from old.role
     and current_user not in ('postgres', 'supabase_admin', 'service_role')
  then
    raise exception 'Role changes are not permitted from client sessions';
  end if;
  return new;
end;
$$;

create trigger profiles_prevent_role_change
  before update on public.profiles
  for each row
  execute function public.prevent_profile_role_change();

-- Auto-create profile on auth sign-up; always assigns role = 'student'.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Student'
  );

  insert into public.profiles (id, name, role)
  values (new.id, v_name, 'student')
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- Helper for RLS policies to read the caller's role without recursive policy checks.
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = (select auth.uid());
$$;

revoke all on function public.current_user_role() from public, anon;
grant execute on function public.current_user_role() to authenticated;

-- Create 8:30 PM, 9:45 PM, and 11:00 PM IST (Asia/Kolkata) drop windows for today and tomorrow
-- across every gate and every distinct restaurant cluster. Idempotent.
create or replace function public.generate_drop_windows(p_reference_time timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today_ist date;
  v_inserted integer := 0;
begin
  v_today_ist := (timezone('Asia/Kolkata', p_reference_time))::date;

  insert into public.drop_windows (gate_id, cluster, drop_at, lock_at, status)
  select
    g.id,
    c.cluster,
    ((v_today_ist + d.day_offset) + s.slot_time) at time zone 'Asia/Kolkata' as drop_at,
    (((v_today_ist + d.day_offset) + s.slot_time) at time zone 'Asia/Kolkata') - interval '20 minutes' as lock_at,
    'open'
  from public.gates g
  cross join (select distinct r.cluster from public.restaurants r) c
  cross join (values (0), (1)) as d(day_offset)
  cross join (values (time '20:30'), (time '21:45'), (time '23:00')) as s(slot_time)
  on conflict (gate_id, cluster, drop_at) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.generate_drop_windows(timestamptz) from public, anon, authenticated;
grant execute on function public.generate_drop_windows(timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security (enabled on every table)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.gates enable row level security;
alter table public.restaurants enable row level security;
alter table public.menu_items enable row level security;
alter table public.drop_windows enable row level security;
alter table public.fee_tiers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_pins enable row level security;

-- Lock down default table privileges first (defense in depth alongside RLS).
revoke insert, update, delete on
  public.profiles,
  public.gates,
  public.restaurants,
  public.menu_items,
  public.drop_windows,
  public.fee_tiers,
  public.orders,
  public.order_items,
  public.order_pins
from anon, authenticated;

revoke select on
  public.profiles,
  public.orders,
  public.order_items,
  public.order_pins
from anon;

grant select on
  public.gates,
  public.restaurants,
  public.menu_items,
  public.drop_windows,
  public.fee_tiers
to anon, authenticated;

grant select on
  public.profiles,
  public.orders,
  public.order_items,
  public.order_pins
to authenticated;

-- Users may only update their own display name (never role).
grant update (name) on public.profiles to authenticated;

-- Catalog & schedule tables: read-only for clients.
create policy "gates_read_all"
  on public.gates for select
  to anon, authenticated
  using (true);

create policy "restaurants_read_all"
  on public.restaurants for select
  to anon, authenticated
  using (true);

create policy "menu_items_read_all"
  on public.menu_items for select
  to anon, authenticated
  using (true);

create policy "drop_windows_read_all"
  on public.drop_windows for select
  to anon, authenticated
  using (true);

create policy "fee_tiers_read_all"
  on public.fee_tiers for select
  to anon, authenticated
  using (true);

-- Profiles: users read own profile (admins can read all); users update only own name.
-- No INSERT policy: profiles are created strictly by the auth.users signup trigger.
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or (select public.current_user_role()) = 'admin'
  );

create policy "profiles_update_own_name"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Orders: students read only their own; riders and admins can read all.
-- No INSERT/UPDATE/DELETE policies: clients cannot mutate orders directly.
create policy "orders_select_own_or_ops"
  on public.orders for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.current_user_role()) in ('rider', 'admin')
  );

-- Order items: mirror order read visibility.
-- No INSERT/UPDATE/DELETE policies.
create policy "order_items_select_own_or_ops"
  on public.order_items for select
  to authenticated
  using (
    exists (
      select 1
      from public.orders o
      where o.id = order_items.order_id
        and (
          o.user_id = (select auth.uid())
          or (select public.current_user_role()) in ('rider', 'admin')
        )
    )
  );

-- Order PINs: students read ONLY their own order's PIN.
-- Riders and admins can NEVER read PINs.
-- No INSERT/UPDATE/DELETE policies.
create policy "order_pins_select_student_own_only"
  on public.order_pins for select
  to authenticated
  using (
    (select public.current_user_role()) = 'student'
    and exists (
      select 1
      from public.orders o
      where o.id = order_pins.order_id
        and o.user_id = (select auth.uid())
    )
  );
