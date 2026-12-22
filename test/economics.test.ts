import { describe, expect, it } from 'vitest';
import {
  calculateEconomics,
  DEFAULT_ECONOMICS_INPUTS,
  findBreakEvenBatchSize,
  findRiderCostBreakEven,
  findStandardParityBatchSize,
  getBatchTierFeePaise,
  type EconomicsInputs,
} from '../src/lib/economics';

describe('getBatchTierFeePaise', () => {
  it('picks the right tier fee across 1/4/5/9/10+ orders', () => {
    const tiers = DEFAULT_ECONOMICS_INPUTS.feeTiers;
    expect(getBatchTierFeePaise(1, tiers)).toBe(4500);
    expect(getBatchTierFeePaise(4, tiers)).toBe(4500);
    expect(getBatchTierFeePaise(5, tiers)).toBe(2500);
    expect(getBatchTierFeePaise(9, tiers)).toBe(2500);
    expect(getBatchTierFeePaise(10, tiers)).toBe(1000);
    expect(getBatchTierFeePaise(18, tiers)).toBe(1000);
  });
});

describe('calculateEconomics', () => {
  it('computes exact integer-paise outputs with default assumptions at 10 orders', () => {
    const res = calculateEconomics({ ...DEFAULT_ECONOMICS_INPUTS, ordersPerWave: 10 });

    // Standard: commission 2800 + fee 4500 - (3500 / 1.5 = 2333) = 4967
    expect(res.standard).toEqual({
      riderCostPerOrderPaise: 2333,
      feeRevenuePerOrderPaise: 4500,
      commissionPerOrderPaise: 2800,
      contributionPerOrderPaise: 4967,
    });

    // Batch @ 10: commission 2800 + fee 1000 - (6500 / 10 = 650) = 3150
    expect(res.batch).toEqual({
      riderCostPerOrderPaise: 650,
      feeRevenuePerOrderPaise: 1000,
      commissionPerOrderPaise: 2800,
      contributionPerOrderPaise: 3150,
    });

    // Rider cost break-even: 65/3 = 21.67 <= 23.33 -> 3 orders
    expect(res.riderCostBreakEven).toBe(3);
    expect(res.contributionBreakEven).toBe(1);
    expect(res.riderCostSavingsPaise).toBe(2333 - 650);
    expect(res.contributionDeltaPaise).toBe(3150 - 4967);
  });

  it('reports negative contribution honestly without clamping to zero', () => {
    const lossInputs: EconomicsInputs = {
      ...DEFAULT_ECONOMICS_INPUTS,
      ordersPerWave: 1,
      avgOrderValuePaise: 10000,
      commissionPercent: 10, // Rs 10
      batchPayoutPaise: 9000, // Rs 90
      feeTiers: [
        { minOrders: 1, feePaise: 2000 },
        { minOrders: 5, feePaise: 1000 },
        { minOrders: 10, feePaise: 0 },
      ],
    };

    const res = calculateEconomics(lossInputs);
    // 1000 + 2000 - 9000 = -6000 paise (-Rs 60)
    expect(res.batch.contributionPerOrderPaise).toBe(-6000);
    // At 2 orders: 1000 + 2000 - 4500 = -1500
    // At 3 orders: 1000 + 2000 - 3000 = 0
    expect(findBreakEvenBatchSize(lossInputs)).toBe(3);
  });

  it('returns null when break-even or parity is never reached in 1..20', () => {
    const underwater: EconomicsInputs = {
      ...DEFAULT_ECONOMICS_INPUTS,
      avgOrderValuePaise: 6000,
      commissionPercent: 5, // Rs 3
      soloRiderPayoutPaise: 1000, // Rs 6.67 / order at 1.5 orders/trip
      batchPayoutPaise: 20000, // Rs 200 (still Rs 10/order at 20 orders)
      feeTiers: [
        { minOrders: 1, feePaise: 0 },
        { minOrders: 5, feePaise: 0 },
        { minOrders: 10, feePaise: 0 },
      ],
    };
    expect(findBreakEvenBatchSize(underwater)).toBeNull();
    expect(findRiderCostBreakEven(underwater)).toBeNull();
    expect(findStandardParityBatchSize(DEFAULT_ECONOMICS_INPUTS)).toBe(3);
  });
});

