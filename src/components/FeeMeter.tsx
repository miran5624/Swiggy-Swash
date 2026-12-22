import { computeFeeStats, formatRupees } from '../lib/format';
import type { FeeTier } from '../lib/types';

export interface FeeMeterProps {
  orderCount: number;
  tiers: FeeTier[];
  compact?: boolean;
  isLocked?: boolean;
  finalFeePaise?: number | null;
}

export function FeeMeter({
  orderCount,
  tiers,
  compact = false,
  isLocked = false,
  finalFeePaise = null,
}: FeeMeterProps) {
  const stats = computeFeeStats(orderCount, tiers);
  const maxFeeLabel = formatRupees(stats.maxFeePaise);
  const displayFee =
    isLocked && finalFeePaise !== null ? formatRupees(finalFeePaise) : formatRupees(stats.currentFeePaise);

  return (
    <div className="bd-meter" aria-label="Pooled delivery fee meter">
      <div className="bd-meter-head">
        <span className="bd-meter-text">
          {isLocked && finalFeePaise !== null
            ? `${stats.orderCount} joined · Final fee ${displayFee}`
            : stats.meterText}
        </span>
      </div>

      <div
        className="bd-meter-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={stats.progressPercent}
      >
        <div className="bd-meter-fill" style={{ width: `${stats.progressPercent}%` }} />
      </div>

      {!compact && (
        <div className="bd-meter-foot">
          <span>
            {tiers.length > 0
              ? [...tiers]
                  .sort((a, b) => a.min_orders - b.min_orders)
                  .map((t) => `${t.min_orders}+: ${formatRupees(t.fee_paise)}`)
                  .join(' · ')
              : '1+: Rs 45 · 5+: Rs 25 · 10+: Rs 10'}
          </span>
          <span className="bd-meter-cap">
            Final fee is set at lock ({maxFeeLabel} or lower)
          </span>
        </div>
      )}
    </div>
  );
}
