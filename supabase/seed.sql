-- Swiggy Swash: idempotent demo seed data (NIT Jamshedpur concept prototype).
-- All restaurants and menu items are fake demo data. Prices are integer paise.

-- ---------------------------------------------------------------------------
-- Hostel gates
-- ---------------------------------------------------------------------------
insert into public.gates (name)
values
  ('Hostel-J'),
  ('Hostel-I'),
  ('Main Gate')
on conflict (name) do nothing;

-- ---------------------------------------------------------------------------
-- Fee tiers (pooled delivery fee per order in integer paise)
--   1+ orders  -> Rs 45 (4500 paise)
--   5+ orders  -> Rs 25 (2500 paise)
--   10+ orders -> Rs 10 (1000 paise)
-- ---------------------------------------------------------------------------
insert into public.fee_tiers (min_orders, fee_paise)
values
  (1, 4500),
  (5, 2500),
  (10, 1000)
on conflict (min_orders) do update
set fee_paise = excluded.fee_paise;

-- ---------------------------------------------------------------------------
-- 3 fake Adityapur restaurants in one shared cluster (demo data)
-- ---------------------------------------------------------------------------
insert into public.restaurants (name, cluster, is_demo)
values
  ('Adityapur Tadka House (Demo)', 'adityapur-main', true),
  ('Steel City Rolls & Bowls (Demo)', 'adityapur-main', true),
  ('Subarnarekha Spice Kitchen (Demo)', 'adityapur-main', true)
on conflict (name, cluster) do update
set is_demo = excluded.is_demo;

-- ---------------------------------------------------------------------------
-- 15 demo menu items (5 per restaurant), priced Rs 99 to Rs 180 (9900..18000 paise)
-- ---------------------------------------------------------------------------
with seed_items (restaurant_name, item_name, price_paise, prep_minutes) as (
  values
    -- Adityapur Tadka House (Demo)
    ('Adityapur Tadka House (Demo)', 'Dal Khichdi Bowl', 9900, 12),
    ('Adityapur Tadka House (Demo)', 'Rajma Chawal Combo', 12000, 15),
    ('Adityapur Tadka House (Demo)', 'Chole Kulche Plate', 13500, 14),
    ('Adityapur Tadka House (Demo)', 'Paneer Butter Masala Meal', 16500, 20),
    ('Adityapur Tadka House (Demo)', 'Desi Chicken Curry Rice', 18000, 22),

    -- Steel City Rolls & Bowls (Demo)
    ('Steel City Rolls & Bowls (Demo)', 'Double Egg Roll', 9900, 10),
    ('Steel City Rolls & Bowls (Demo)', 'Aloo Tikki Wrap', 11000, 10),
    ('Steel City Rolls & Bowls (Demo)', 'Paneer Tikka Roll', 14000, 14),
    ('Steel City Rolls & Bowls (Demo)', 'Veg Fried Rice & Manchurian', 15000, 16),
    ('Steel City Rolls & Bowls (Demo)', 'Chicken Kathi Roll Meal', 17500, 18),

    -- Subarnarekha Spice Kitchen (Demo)
    ('Subarnarekha Spice Kitchen (Demo)', 'Masala Maggi & Chai Combo', 9900, 10),
    ('Subarnarekha Spice Kitchen (Demo)', 'Veg Momos & Soup', 12500, 12),
    ('Subarnarekha Spice Kitchen (Demo)', 'Crispy Chilli Paneer Bowl', 15500, 16),
    ('Subarnarekha Spice Kitchen (Demo)', 'Veg Biryani & Raita', 16000, 18),
    ('Subarnarekha Spice Kitchen (Demo)', 'Hyderabadi Chicken Biryani', 18000, 22)
)
insert into public.menu_items (restaurant_id, name, price_paise, prep_minutes, is_available)
select
  r.id,
  s.item_name,
  s.price_paise,
  s.prep_minutes,
  true
from seed_items s
join public.restaurants r
  on r.name = s.restaurant_name
 and r.cluster = 'adityapur-main'
on conflict (restaurant_id, name) do update
set
  price_paise = excluded.price_paise,
  prep_minutes = excluded.prep_minutes,
  is_available = excluded.is_available;

-- ---------------------------------------------------------------------------
-- Create today's & tomorrow's 8:30 PM, 9:45 PM, and 11:00 PM IST drop windows
-- ---------------------------------------------------------------------------
select public.generate_drop_windows(now());
