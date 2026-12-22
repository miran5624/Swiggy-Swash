import { describe, expect, it } from 'vitest';
import { aggregateByRestaurant, computeHandoverProgress, type ManifestBag } from '../src/lib/ops';

const SAMPLE_BAGS: ManifestBag[] = [
  {
    order_id: 'o1',
    bag_number: 1,
    student_first_name: 'Aarav',
    status: 'delivered',
    food_total_paise: 19800,
    final_fee_paise: 2500,
    created_at: '2026-12-22T14:00:00Z',
    items: [
      {
        menu_item_id: 'm1',
        item_name: 'Double Egg Roll',
        restaurant_id: 'r1',
        restaurant_name: 'Steel City Rolls & Bowls (Demo)',
        quantity: 2,
      },
      {
        menu_item_id: 'm2',
        item_name: 'Dal Khichdi Bowl',
        restaurant_id: 'r2',
        restaurant_name: 'Adityapur Tadka House (Demo)',
        quantity: 1,
      },
    ],
  },
  {
    order_id: 'o2',
    bag_number: 2,
    student_first_name: 'Priya',
    status: 'locked',
    food_total_paise: 9900,
    final_fee_paise: 2500,
    created_at: '2026-12-22T14:01:00Z',
    items: [
      {
        menu_item_id: 'm1',
        item_name: 'Double Egg Roll',
        restaurant_id: 'r1',
        restaurant_name: 'Steel City Rolls & Bowls (Demo)',
        quantity: 3,
      },
    ],
  },
  {
    order_id: 'o3',
    bag_number: 3,
    student_first_name: 'Cancelled',
    status: 'cancelled',
    food_total_paise: 9900,
    final_fee_paise: null,
    created_at: '2026-12-22T14:02:00Z',
    items: [
      {
        menu_item_id: 'm2',
        item_name: 'Dal Khichdi Bowl',
        restaurant_id: 'r2',
        restaurant_name: 'Adityapur Tadka House (Demo)',
        quantity: 5,
      },
    ],
  },
];

describe('aggregateByRestaurant', () => {
  it('groups active items by restaurant and ignores cancelled bags', () => {
    const tickets = aggregateByRestaurant(SAMPLE_BAGS);
    expect(tickets).toHaveLength(2);
    expect(tickets[0]).toEqual({
      restaurant_id: 'r2',
      restaurant_name: 'Adityapur Tadka House (Demo)',
      total_quantity: 1,
      items: [{ menu_item_id: 'm2', item_name: 'Dal Khichdi Bowl', quantity: 1 }],
    });
    expect(tickets[1]).toEqual({
      restaurant_id: 'r1',
      restaurant_name: 'Steel City Rolls & Bowls (Demo)',
      total_quantity: 5,
      items: [{ menu_item_id: 'm1', item_name: 'Double Egg Roll', quantity: 5 }],
    });
  });
});

describe('computeHandoverProgress', () => {
  it('counts delivered active bags accurately', () => {
    expect(computeHandoverProgress(SAMPLE_BAGS)).toEqual({
      delivered: 1,
      total: 2,
      percent: 50,
      label: '1 of 2 handed over',
    });

    const tenBags: ManifestBag[] = Array.from({ length: 10 }, (_, i) => ({
      ...SAMPLE_BAGS[0]!,
      order_id: `o-${i}`,
      bag_number: i + 1,
      status: i < 6 ? 'delivered' : 'locked',
    }));
    expect(computeHandoverProgress(tenBags).label).toBe('6 of 10 handed over');
  });
});
