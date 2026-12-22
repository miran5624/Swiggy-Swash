import { useMemo, useState } from 'react';
import {
  BottomNav,
  BrutalButton,
  BrutalCard,
  MobileShell,
  SectionHeaderBox,
  TopBar,
} from '../components/ui';
import {
  calculateEconomics,
  DEFAULT_ECONOMICS_INPUTS,
  type EconomicsInputs,
} from '../lib/economics';
import { formatRupees } from '../lib/format';

interface SliderRowProps {
  id: string;
  label: string;
  valueLabel: string;
  assumptionLabel?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (next: number) => void;
}

function SliderRow({
  id,
  label,
  valueLabel,
  assumptionLabel = 'Assumption',
  min,
  max,
  step = 1,
  value,
  onChange,
}: SliderRowProps) {
  return (
    <div className="bd-slider-row">
      <div className="bd-slider-head">
        <label htmlFor={id} className="bd-slider-label">
          {label}{' '}
          <span className="bd-assumption-tag">{assumptionLabel}</span>
        </label>
        <strong className="bd-slider-val">{valueLabel}</strong>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="bd-range"
      />
    </div>
  );
}

function formatSignedPaise(paise: number): string {
  if (paise > 0) return `+${formatRupees(paise)}`;
  return formatRupees(paise);
}

export function EconomicsPage() {
  const [inputs, setInputs] = useState<EconomicsInputs>(DEFAULT_ECONOMICS_INPUTS);

  const result = useMemo(() => calculateEconomics(inputs), [inputs]);

  function updateField<K extends keyof EconomicsInputs>(key: K, value: EconomicsInputs[K]) {
    setInputs((prev) => ({ ...prev, [key]: value }));
  }

  function updateTierFee(index: 0 | 1 | 2, feeRupees: number) {
    setInputs((prev) => {
      const next: EconomicsInputs['feeTiers'] = [
        { ...prev.feeTiers[0] },
        { ...prev.feeTiers[1] },
        { ...prev.feeTiers[2] },
      ];
      next[index].feePaise = Math.round(feeRupees * 100);
      return { ...prev, feeTiers: next };
    });
  }

  return (
    <MobileShell hasBottomNav>
      <TopBar badgeLabel="Concept prototype" />

      <main className="bd-page">
        <div className="bd-notice" role="note">
          <strong>Judge mode</strong> · Every default below is an{' '}
          <strong>illustrative assumption, NOT Swiggy data</strong>. Negative results are shown
          honestly.
        </div>

        <SectionHeaderBox>Judge Mode · Unit Economics</SectionHeaderBox>

        {/* Side-by-side comparison */}
        <section aria-label="Standard vs Swiggy Swash comparison" className="bd-econ-grid">
          <BrutalCard variant="parchment" className="bd-stack">
            <div className="bd-status-bar">
              <h2 style={{ margin: 0 }}>Standard delivery</h2>
              <span className="nb-chip">{inputs.standardOrdersPerTrip.toFixed(1)} ord/trip</span>
            </div>

            <div className="bd-summary-row">
              <span>Rider cost / order</span>
              <strong>{formatRupees(result.standard.riderCostPerOrderPaise)}</strong>
            </div>
            <div className="bd-summary-row">
              <span>Fee revenue / order</span>
              <strong>{formatRupees(result.standard.feeRevenuePerOrderPaise)}</strong>
            </div>
            <div className="bd-summary-row">
              <span>Commission / order</span>
              <strong>{formatRupees(result.standard.commissionPerOrderPaise)}</strong>
            </div>
            <div className="bd-summary-row bd-summary-row--total">
              <span>Contribution / order</span>
              <span
                className={
                  result.standard.contributionPerOrderPaise < 0 ? 'bd-econ-neg' : 'bd-econ-pos'
                }
              >
                {formatSignedPaise(result.standard.contributionPerOrderPaise)}
              </span>
            </div>
            {result.standard.contributionPerOrderPaise < 0 && (
              <span className="nb-pill nb-pill--orange">Negative contribution</span>
            )}
          </BrutalCard>

          <BrutalCard className="bd-stack">
            <div className="bd-status-bar">
              <h2 style={{ margin: 0 }}>Swiggy Swash</h2>
              <span className="nb-pill nb-pill--orange">{result.ordersPerWave} orders / wave</span>
            </div>

            <div className="bd-summary-row">
              <span>Rider cost / order</span>
              <strong>{formatRupees(result.batch.riderCostPerOrderPaise)}</strong>
            </div>
            <div className="bd-summary-row">
              <span>Fee revenue / order</span>
              <strong>{formatRupees(result.batch.feeRevenuePerOrderPaise)}</strong>
            </div>
            <div className="bd-summary-row">
              <span>Commission / order</span>
              <strong>{formatRupees(result.batch.commissionPerOrderPaise)}</strong>
            </div>
            <div className="bd-summary-row bd-summary-row--total">
              <span>Contribution / order</span>
              <span
                className={
                  result.batch.contributionPerOrderPaise < 0 ? 'bd-econ-neg' : 'bd-econ-pos'
                }
              >
                {formatSignedPaise(result.batch.contributionPerOrderPaise)}
              </span>
            </div>
            {result.batch.contributionPerOrderPaise < 0 && (
              <span className="nb-pill nb-pill--orange">Negative contribution</span>
            )}
          </BrutalCard>
        </section>

        {/* Break-even summary */}
        <BrutalCard className="bd-stack">
          <p className="nb-eyebrow">Break-even batch size (1–20 orders)</p>
          <div className="bd-breakeven-grid">
            <div className="bd-stat-box">
              <span className="nb-muted">Contribution ≥ Rs 0</span>
              <strong
                className={result.contributionBreakEven === null ? 'bd-econ-neg' : undefined}
              >
                {result.contributionBreakEven !== null
                  ? `${result.contributionBreakEven} orders`
                  : 'None in 1–20'}
              </strong>
            </div>
            <div className="bd-stat-box">
              <span className="nb-muted">Rider cost ≤ Standard</span>
              <strong className={result.riderCostBreakEven === null ? 'bd-econ-neg' : undefined}>
                {result.riderCostBreakEven !== null
                  ? `${result.riderCostBreakEven} orders`
                  : 'None in 1–20'}
              </strong>
            </div>
            <div className="bd-stat-box">
              <span className="nb-muted">Margin ≥ Standard</span>
              <strong
                className={result.standardParityBatchSize === null ? 'bd-econ-neg' : undefined}
              >
                {result.standardParityBatchSize !== null
                  ? `${result.standardParityBatchSize} orders`
                  : 'None in 1–20'}
              </strong>
            </div>
          </div>

          <div className="bd-summary-row">
            <span>Rider cost delta vs standard</span>
            <strong className={result.riderCostSavingsPaise < 0 ? 'bd-econ-neg' : 'bd-econ-pos'}>
              {result.riderCostSavingsPaise >= 0
                ? `Saves ${formatRupees(result.riderCostSavingsPaise)}/order`
                : `Costs ${formatRupees(Math.abs(result.riderCostSavingsPaise))}/order more`}
            </strong>
          </div>
          <div className="bd-summary-row">
            <span>Contribution delta (Batch − Standard)</span>
            <strong
              className={result.contributionDeltaPaise < 0 ? 'bd-econ-neg' : 'bd-econ-pos'}
            >
              {formatSignedPaise(result.contributionDeltaPaise)}/order
            </strong>
          </div>
        </BrutalCard>

        {/* Editable sliders */}
        <BrutalCard variant="parchment" className="bd-stack">
          <div className="bd-status-bar">
            <h2 style={{ margin: 0 }}>Assumptions (editable)</h2>
            <BrutalButton
              variant="secondary"
              onClick={() => setInputs(DEFAULT_ECONOMICS_INPUTS)}
              style={{ minHeight: 36, padding: '6px 12px', fontSize: 12 }}
            >
              Reset defaults
            </BrutalButton>
          </div>

          <p className="nb-muted" style={{ margin: 0 }}>
            All default values are case-competition assumptions, not Swiggy data.
          </p>

          <div className="bd-sliders-grid">
            <SliderRow
              id="orders-per-wave"
              label="Orders per wave"
              valueLabel={`${inputs.ordersPerWave} orders`}
              assumptionLabel="Scenario"
              min={1}
              max={20}
              value={inputs.ordersPerWave}
              onChange={(v) => updateField('ordersPerWave', v)}
            />
            <SliderRow
              id="aov"
              label="Average order value"
              valueLabel={formatRupees(inputs.avgOrderValuePaise)}
              assumptionLabel="Default assumption"
              min={60}
              max={500}
              step={5}
              value={Math.round(inputs.avgOrderValuePaise / 100)}
              onChange={(v) => updateField('avgOrderValuePaise', v * 100)}
            />
            <SliderRow
              id="solo-payout"
              label="Solo rider payout"
              valueLabel={formatRupees(inputs.soloRiderPayoutPaise)}
              assumptionLabel="Default assumption"
              min={15}
              max={100}
              step={1}
              value={Math.round(inputs.soloRiderPayoutPaise / 100)}
              onChange={(v) => updateField('soloRiderPayoutPaise', v * 100)}
            />
            <SliderRow
              id="batch-payout"
              label="Batch rider payout"
              valueLabel={formatRupees(inputs.batchPayoutPaise)}
              assumptionLabel="Default assumption"
              min={25}
              max={200}
              step={5}
              value={Math.round(inputs.batchPayoutPaise / 100)}
              onChange={(v) => updateField('batchPayoutPaise', v * 100)}
            />
            <SliderRow
              id="commission-pct"
              label="Commission %"
              valueLabel={`${inputs.commissionPercent}%`}
              assumptionLabel="Default assumption"
              min={0}
              max={40}
              step={1}
              value={inputs.commissionPercent}
              onChange={(v) => updateField('commissionPercent', v)}
            />
            <SliderRow
              id="std-orders-per-trip"
              label="Orders per rider trip (standard)"
              valueLabel={inputs.standardOrdersPerTrip.toFixed(1)}
              assumptionLabel="Default assumption"
              min={1.0}
              max={3.0}
              step={0.1}
              value={inputs.standardOrdersPerTrip}
              onChange={(v) => updateField('standardOrdersPerTrip', v)}
            />
            <SliderRow
              id="tier-1-fee"
              label="Student fee · Tier 1 (1+ orders)"
              valueLabel={formatRupees(inputs.feeTiers[0].feePaise)}
              assumptionLabel="Default assumption"
              min={0}
              max={80}
              step={1}
              value={Math.round(inputs.feeTiers[0].feePaise / 100)}
              onChange={(v) => updateTierFee(0, v)}
            />
            <SliderRow
              id="tier-2-fee"
              label="Student fee · Tier 2 (5+ orders)"
              valueLabel={formatRupees(inputs.feeTiers[1].feePaise)}
              assumptionLabel="Default assumption"
              min={0}
              max={80}
              step={1}
              value={Math.round(inputs.feeTiers[1].feePaise / 100)}
              onChange={(v) => updateTierFee(1, v)}
            />
            <SliderRow
              id="tier-3-fee"
              label="Student fee · Tier 3 (10+ orders)"
              valueLabel={formatRupees(inputs.feeTiers[2].feePaise)}
              assumptionLabel="Default assumption"
              min={0}
              max={80}
              step={1}
              value={Math.round(inputs.feeTiers[2].feePaise / 100)}
              onChange={(v) => updateTierFee(2, v)}
            />
          </div>
        </BrutalCard>
      </main>

      <footer className="bd-footer-note">
        Swiggy Swash — Judge mode · Illustrative assumptions, not Swiggy data
      </footer>

      <BottomNav activeId="economics" />
    </MobileShell>
  );
}

