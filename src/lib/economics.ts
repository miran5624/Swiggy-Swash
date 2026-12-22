export interface EconomicsTier {
  minOrders: number;
  feePaise: number;
}

export interface EconomicsInputs {
  /** Number of pooled orders in one wave (1..20). */
  ordersPerWave: number;
  /** Average order value in integer paise. Default: 14000 (Rs 140) — assumption. */
  avgOrderValuePaise: number;
  /** Standard solo rider payout per trip in integer paise. Default: 3500 (Rs 35) — assumption. */
  soloRiderPayoutPaise: number;
  /** Swiggy Swash rider payout per wave trip in integer paise. Default: 6500 (Rs 65) — assumption. */
  batchPayoutPaise: number;
  /** Restaurant commission percentage (0..100). Default: 20 — assumption. */
  commissionPercent: number;
  /** Average orders per rider trip in standard delivery. Default: 1.5 — assumption. */
  standardOrdersPerTrip: number;
  /** Student delivery fee per tier (integer paise). Defaults match demo seed — assumptions. */
  feeTiers: [EconomicsTier, EconomicsTier, EconomicsTier];
}

export interface UnitEconomicsSide {
  riderCostPerOrderPaise: number;
  feeRevenuePerOrderPaise: number;
  commissionPerOrderPaise: number;
  contributionPerOrderPaise: number;
}

export interface EconomicsResult {
  ordersPerWave: number;
  standard: UnitEconomicsSide;
  batch: UnitEconomicsSide;
  /** Smallest n in 1..20 with batch contribution >= 0, or null if negative across 1..20. */
  contributionBreakEven: number | null;
  /** Smallest n in 1..20 where batch rider cost/order <= standard rider cost/order, or null. */
  riderCostBreakEven: number | null;
  /** Smallest n in 1..20 where batch contribution/order >= standard contribution/order, or null. */
  standardParityBatchSize: number | null;
  /** Contribution delta (batch - standard) per order in integer paise. */
  contributionDeltaPaise: number;
  /** Rider cost savings (standard - batch) per order in integer paise. */
  riderCostSavingsPaise: number;
}

export const DEFAULT_ECONOMICS_INPUTS: EconomicsInputs = {
  ordersPerWave: 6,
  avgOrderValuePaise: 14000,
  soloRiderPayoutPaise: 3500,
  batchPayoutPaise: 6500,
  commissionPercent: 20,
  standardOrdersPerTrip: 1.5,
  feeTiers: [
    { minOrders: 1, feePaise: 4500 },
    { minOrders: 5, feePaise: 2500 },
    { minOrders: 10, feePaise: 1000 },
  ],
};

/** Returns the active student fee per order (integer paise) for a given order count. */
export function getBatchTierFeePaise(orderCount: number, feeTiers: EconomicsTier[]): number {
  const safeCount = Math.max(1, Math.trunc(orderCount));
  const sorted = [...feeTiers].sort((a, b) => a.minOrders - b.minOrders);
  let fee = sorted[0]?.feePaise ?? 0;
  for (const tier of sorted) {
    if (tier.minOrders <= safeCount) {
      fee = tier.feePaise;
    }
  }
  return fee;
}

function calcCommissionPaise(avgOrderValuePaise: number, commissionPercent: number): number {
  return Math.round((avgOrderValuePaise * commissionPercent) / 100);
}

function calcStandardSide(inputs: EconomicsInputs): UnitEconomicsSide {
  const safeOrdersPerTrip = Math.max(0.1, inputs.standardOrdersPerTrip);
  const riderCostPerOrderPaise = Math.round(inputs.soloRiderPayoutPaise / safeOrdersPerTrip);
  const sortedTiers = [...inputs.feeTiers].sort((a, b) => a.minOrders - b.minOrders);
  const feeRevenuePerOrderPaise = sortedTiers[0]?.feePaise ?? 0;
  const commissionPerOrderPaise = calcCommissionPaise(
    inputs.avgOrderValuePaise,
    inputs.commissionPercent,
  );
  const contributionPerOrderPaise =
    commissionPerOrderPaise + feeRevenuePerOrderPaise - riderCostPerOrderPaise;

  return {
    riderCostPerOrderPaise,
    feeRevenuePerOrderPaise,
    commissionPerOrderPaise,
    contributionPerOrderPaise,
  };
}

function calcBatchSideAt(orderCount: number, inputs: EconomicsInputs): UnitEconomicsSide {
  const safeN = Math.max(1, Math.trunc(orderCount));
  const riderCostPerOrderPaise = Math.round(inputs.batchPayoutPaise / safeN);
  const feeRevenuePerOrderPaise = getBatchTierFeePaise(safeN, inputs.feeTiers);
  const commissionPerOrderPaise = calcCommissionPaise(
    inputs.avgOrderValuePaise,
    inputs.commissionPercent,
  );
  const contributionPerOrderPaise =
    commissionPerOrderPaise + feeRevenuePerOrderPaise - riderCostPerOrderPaise;

  return {
    riderCostPerOrderPaise,
    feeRevenuePerOrderPaise,
    commissionPerOrderPaise,
    contributionPerOrderPaise,
  };
}

/** Smallest batch size (1..maxN) where Swiggy Swash contribution per order is >= 0. */
export function findBreakEvenBatchSize(inputs: EconomicsInputs, maxN = 20): number | null {
  for (let n = 1; n <= maxN; n += 1) {
    if (calcBatchSideAt(n, inputs).contributionPerOrderPaise >= 0) {
      return n;
    }
  }
  return null;
}

/** Smallest batch size (1..maxN) where Swiggy Swash rider cost/order <= standard rider cost/order. */
export function findRiderCostBreakEven(inputs: EconomicsInputs, maxN = 20): number | null {
  const standardRiderCost = calcStandardSide(inputs).riderCostPerOrderPaise;
  for (let n = 1; n <= maxN; n += 1) {
    if (calcBatchSideAt(n, inputs).riderCostPerOrderPaise <= standardRiderCost) {
      return n;
    }
  }
  return null;
}

/** Smallest batch size (1..maxN) where Swiggy Swash contribution/order >= standard contribution/order. */
export function findStandardParityBatchSize(inputs: EconomicsInputs, maxN = 20): number | null {
  const standardContribution = calcStandardSide(inputs).contributionPerOrderPaise;
  for (let n = 1; n <= maxN; n += 1) {
    if (calcBatchSideAt(n, inputs).contributionPerOrderPaise >= standardContribution) {
      return n;
    }
  }
  return null;
}

export function calculateEconomics(inputs: EconomicsInputs): EconomicsResult {
  const safeOrders = Math.max(1, Math.min(20, Math.trunc(inputs.ordersPerWave)));
  const standard = calcStandardSide(inputs);
  const batch = calcBatchSideAt(safeOrders, inputs);

  return {
    ordersPerWave: safeOrders,
    standard,
    batch,
    contributionBreakEven: findBreakEvenBatchSize(inputs, 20),
    riderCostBreakEven: findRiderCostBreakEven(inputs, 20),
    standardParityBatchSize: findStandardParityBatchSize(inputs, 20),
    contributionDeltaPaise: batch.contributionPerOrderPaise - standard.contributionPerOrderPaise,
    riderCostSavingsPaise: standard.riderCostPerOrderPaise - batch.riderCostPerOrderPaise,
  };
}
