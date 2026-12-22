export type UserRole = 'student' | 'rider' | 'admin';

export interface Profile {
  id: string;
  name: string;
  role: UserRole;
}

export interface Gate {
  id: string;
  name: string;
}

export interface Restaurant {
  id: string;
  name: string;
  cluster: string;
  is_demo: boolean;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  name: string;
  price_paise: number;
  prep_minutes: number;
  is_available: boolean;
}

export type WindowStatus =
  | 'open'
  | 'locked'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface DropWindow {
  id: string;
  gate_id: string;
  cluster: string;
  drop_at: string;
  lock_at: string;
  status: WindowStatus;
}

export interface FeeTier {
  id: string;
  min_orders: number;
  fee_paise: number;
}

export interface WindowStats {
  window_id: string;
  status: WindowStatus;
  drop_at: string;
  lock_at: string;
  order_count: number;
  current_fee_paise: number;
  next_tier_min_orders: number | null;
  next_fee_paise: number | null;
  orders_needed_for_next_tier: number;
}

export type OrderStatus =
  | 'placed'
  | 'locked'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface OrderRecord {
  id: string;
  user_id: string;
  window_id: string;
  status: OrderStatus;
  food_total_paise: number;
  final_fee_paise: number | null;
  is_simulated_payment: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderItemRow {
  id: string;
  order_id: string;
  menu_item_id: string;
  quantity: number;
  unit_price_paise: number;
  menu_items: { name: string } | { name: string }[] | null;
}

export interface PlaceOrderResult {
  order_id: string;
  window_id: string;
  status: OrderStatus;
  food_total_paise: number;
  final_fee_paise: number | null;
  pin: string;
}
