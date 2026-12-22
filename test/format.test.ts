import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppInviteUrl,
  computeFeeStats,
  formatCountdown,
  formatRupees,
  resolvePublicSiteUrl,
} from '../src/lib/format';
import type { FeeTier } from '../src/lib/types';

const TIERS: FeeTier[] = [
  { id: 't1', min_orders: 1, fee_paise: 4500 },
  { id: 't2', min_orders: 5, fee_paise: 2500 },
  { id: 't3', min_orders: 10, fee_paise: 1000 },
];

describe('formatRupees', () => {
  it('formats integer paise without floating-point errors', () => {
    expect(formatRupees(4500)).toBe('Rs 45');
    expect(formatRupees(9900)).toBe('Rs 99');
    expect(formatRupees(18050)).toBe('Rs 180.50');
    expect(formatRupees(1005)).toBe('Rs 10.05');
    expect(formatRupees(0)).toBe('Rs 0');
  });
});

describe('computeFeeStats', () => {
  it('computes fee tiers and meter text accurately across thresholds', () => {
    expect(computeFeeStats(0, TIERS).meterText).toBe('0 joined, fee now Rs 45, 5 more for Rs 25');
    expect(computeFeeStats(4, TIERS)).toMatchObject({
      currentFeePaise: 4500,
      maxFeePaise: 4500,
      ordersNeededForNextTier: 1,
      meterText: '4 joined, fee now Rs 45, 1 more for Rs 25',
    });
    expect(computeFeeStats(5, TIERS)).toMatchObject({
      currentFeePaise: 2500,
      ordersNeededForNextTier: 5,
      meterText: '5 joined, fee now Rs 25, 5 more for Rs 10',
    });
    expect(computeFeeStats(6, TIERS).meterText).toBe('6 joined, fee now Rs 25, 4 more for Rs 10');
    expect(computeFeeStats(9, TIERS)).toMatchObject({
      currentFeePaise: 2500,
      ordersNeededForNextTier: 1,
    });
    expect(computeFeeStats(10, TIERS)).toMatchObject({
      currentFeePaise: 1000,
      ordersNeededForNextTier: 0,
      progressPercent: 100,
      meterText: '10 joined, lowest fee unlocked (Rs 10)',
    });
  });
});

describe('formatCountdown', () => {
  it('handles open, locksSoon, and closed states', () => {
    const now = Date.parse('2026-12-22T15:00:00Z');
    expect(formatCountdown('2026-12-22T14:59:59Z', now).isClosed).toBe(true);
    expect(formatCountdown('2026-12-22T15:05:30Z', now)).toMatchObject({
      label: 'Locks in 5m 30s',
      isClosed: false,
      locksSoon: true,
    });
    expect(formatCountdown('2026-12-22T17:15:00Z', now)).toMatchObject({
      label: 'Locks in 2h 15m',
      isClosed: false,
      locksSoon: false,
    });
  });
});

describe('resolvePublicSiteUrl', () => {
  it('prefers configured public Vercel URL and strips trailing slashes', () => {
    expect(
      resolvePublicSiteUrl('https://batch-drop.vercel.app/', 'http://localhost:5173'),
    ).toBe('https://batch-drop.vercel.app');
    expect(resolvePublicSiteUrl('', 'https://preview.vercel.app')).toBe(
      'https://preview.vercel.app',
    );
    expect(resolvePublicSiteUrl('not-a-url', 'https://fallback.vercel.app')).toBe(
      'https://fallback.vercel.app',
    );
  });
});

describe('buildWhatsAppInviteUrl', () => {
  it('encodes gate and window query params into a wa.me link', () => {
    const url = buildWhatsAppInviteUrl({
      gateName: 'Hostel-J',
      windowId: 'win-123',
      dropAtIso: '2026-12-22T15:00:00Z',
      origin: 'https://batchdrop.example',
      currentFeePaise: 2500,
    });
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    const decoded = decodeURIComponent(url.replace('https://wa.me/?text=', ''));
    expect(decoded).toContain('Hostel-J');
    expect(decoded).toContain('gate=Hostel-J');
    expect(decoded).toContain('window=win-123');
    expect(decoded).toContain('Rs 25');
  });
});
