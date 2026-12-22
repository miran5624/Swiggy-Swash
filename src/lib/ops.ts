import type { OrderStatus, WindowStatus } from './types';

export interface ManifestItem {
  menu_item_id: string;
  item_name: string;
  restaurant_id: string;
  restaurant_name: string;
  quantity: number;
}

export interface ManifestBag {
  order_id: string;
  bag_number: number;
  student_first_name: string;
  status: OrderStatus;
  food_total_paise: number;
  final_fee_paise: number | null;
  is_demo?: boolean;
  created_at: string;
  items: ManifestItem[];
}

export interface WindowManifest {
  window_id: string;
  gate_id: string;
  gate_name: string;
  cluster: string;
  drop_at: string;
  lock_at: string;
  status: WindowStatus;
  last_arrival_alert_at: string | null;
  bags: ManifestBag[];
}

export interface RestaurantTicket {
  restaurant_id: string;
  restaurant_name: string;
  total_quantity: number;
  items: Array<{
    menu_item_id: string;
    item_name: string;
    quantity: number;
  }>;
}

/** Aggregates all bags in a window into one combined kitchen ticket per restaurant. */
export function aggregateByRestaurant(bags: ManifestBag[]): RestaurantTicket[] {
  const byRestaurant = new Map<
    string,
    {
      restaurant_id: string;
      restaurant_name: string;
      total_quantity: number;
      itemsMap: Map<string, { menu_item_id: string; item_name: string; quantity: number }>;
    }
  >();

  for (const bag of bags) {
    if (bag.status === 'cancelled') continue;
    for (const item of bag.items) {
      let rest = byRestaurant.get(item.restaurant_id);
      if (!rest) {
        rest = {
          restaurant_id: item.restaurant_id,
          restaurant_name: item.restaurant_name,
          total_quantity: 0,
          itemsMap: new Map(),
        };
        byRestaurant.set(item.restaurant_id, rest);
      }
      rest.total_quantity += item.quantity;
      const existing = rest.itemsMap.get(item.menu_item_id);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        rest.itemsMap.set(item.menu_item_id, {
          menu_item_id: item.menu_item_id,
          item_name: item.item_name,
          quantity: item.quantity,
        });
      }
    }
  }

  return [...byRestaurant.values()]
    .sort((a, b) => a.restaurant_name.localeCompare(b.restaurant_name))
    .map((rest) => ({
      restaurant_id: rest.restaurant_id,
      restaurant_name: rest.restaurant_name,
      total_quantity: rest.total_quantity,
      items: [...rest.itemsMap.values()].sort((a, b) => a.item_name.localeCompare(b.item_name)),
    }));
}

export interface HandoverProgress {
  delivered: number;
  total: number;
  percent: number;
  label: string;
}

/** Computes rider handover progress such as "6 of 10 handed over". */
export function computeHandoverProgress(bags: ManifestBag[]): HandoverProgress {
  const activeBags = bags.filter((b) => b.status !== 'cancelled');
  const total = activeBags.length;
  const delivered = activeBags.filter((b) => b.status === 'delivered').length;
  const percent = total > 0 ? Math.round((delivered / total) * 100) : 0;
  return {
    delivered,
    total,
    percent,
    label: `${delivered} of ${total} handed over`,
  };
}
