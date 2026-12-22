import type { FeeTier } from './types';

/** Format integer paise as Indian Rupees (no floating-point math). */
export function formatRupees(paise: number): string {
  const safe = Math.trunc(paise);
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const sign = safe < 0 ? '-' : '';
  if (rem === 0) {
    return `${sign}Rs ${rupees}`;
  }
  return `${sign}Rs ${rupees}.${String(rem).padStart(2, '0')}`;
}

export interface ComputedFeeStats {
  orderCount: number;
  currentFeePaise: number;
  maxFeePaise: number;
  nextTierMinOrders: number | null;
  nextFeePaise: number | null;
  ordersNeededForNextTier: number;
  progressPercent: number;
  meterText: string;
}

/** Pure fee-tier calculator mirroring public.window_stats & public._lock_window_internal. */
export function computeFeeStats(orderCount: number, tiers: FeeTier[]): ComputedFeeStats {
  const safeCount = Math.max(0, Math.trunc(orderCount));
  const sorted = [...tiers].sort((a, b) => a.min_orders - b.min_orders);

  const fallbackFee = 4500;
  const maxFeePaise =
    sorted.length > 0 ? Math.max(...sorted.map((t) => t.fee_paise)) : fallbackFee;

  let currentFeePaise = sorted[0]?.fee_paise ?? fallbackFee;
  for (const tier of sorted) {
    if (tier.min_orders <= Math.max(safeCount, 1)) {
      currentFeePaise = tier.fee_paise;
    }
  }

  const nextTier =
    sorted.find((t) => t.min_orders > safeCount && t.fee_paise < currentFeePaise) ?? null;
  const highestMin = sorted[sorted.length - 1]?.min_orders ?? 10;
  const ordersNeededForNextTier = nextTier ? nextTier.min_orders - safeCount : 0;
  const progressPercent = Math.min(100, Math.round((safeCount / Math.max(highestMin, 1)) * 100));

  const feeLabel = formatRupees(currentFeePaise);
  const meterText = nextTier
    ? `${safeCount} joined, fee now ${feeLabel}, ${ordersNeededForNextTier} more for ${formatRupees(nextTier.fee_paise)}`
    : `${safeCount} joined, lowest fee unlocked (${feeLabel})`;

  return {
    orderCount: safeCount,
    currentFeePaise,
    maxFeePaise,
    nextTierMinOrders: nextTier?.min_orders ?? null,
    nextFeePaise: nextTier?.fee_paise ?? null,
    ordersNeededForNextTier,
    progressPercent,
    meterText,
  };
}

export interface CountdownInfo {
  label: string;
  isClosed: boolean;
  locksSoon: boolean;
  remainingMs: number;
}

export function formatCountdown(lockAtIso: string, nowMs: number): CountdownInfo {
  const targetMs = Date.parse(lockAtIso);
  if (Number.isNaN(targetMs)) {
    return { label: 'Closed', isClosed: true, locksSoon: false, remainingMs: 0 };
  }
  const remainingMs = targetMs - nowMs;
  if (remainingMs <= 0) {
    return { label: 'Closed', isClosed: true, locksSoon: false, remainingMs: 0 };
  }

  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  let label: string;
  if (hours > 0) {
    label = `Locks in ${hours}h ${minutes}m`;
  } else if (minutes > 0) {
    label = `Locks in ${minutes}m ${String(seconds).padStart(2, '0')}s`;
  } else {
    label = `Locks in ${seconds}s`;
  }

  return {
    label,
    isClosed: false,
    locksSoon: remainingMs <= 10 * 60 * 1000,
    remainingMs,
  };
}

/** Format a timestamptz in Asia/Kolkata with day context. */
export function formatDropTimeIst(iso: string, nowMs = Date.now()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';

  const dayFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const shortDayFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const targetDay = dayFmt.format(date);
  const today = dayFmt.format(new Date(nowMs));
  const tomorrow = dayFmt.format(new Date(nowMs + 24 * 60 * 60 * 1000));

  const dayPrefix =
    targetDay === today ? 'Today' : targetDay === tomorrow ? 'Tomorrow' : shortDayFmt.format(date);

  return `${dayPrefix} · ${timeFmt.format(date).toUpperCase()} IST`;
}

export function resolvePublicSiteUrl(configured?: string, fallbackOrigin?: string): string {
  const cleaned = configured?.trim().replace(/\/+$/, '');
  if (cleaned) {
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Fall through to fallbackOrigin if env var is malformed.
    }
  }
  return fallbackOrigin?.trim().replace(/\/+$/, '') || 'https://batchdrop.vercel.app';
}

export function buildWhatsAppInviteUrl(params: {
  gateName: string;
  windowId: string;
  dropAtIso: string;
  origin: string;
  currentFeePaise?: number;
}): string {
  const url = new URL('/', params.origin);
  url.searchParams.set('gate', params.gateName);
  url.searchParams.set('window', params.windowId);

  const when = formatDropTimeIst(params.dropAtIso);
  const feeBit =
    typeof params.currentFeePaise === 'number'
      ? ` Fee is ${formatRupees(params.currentFeePaise)} right now and drops as more join.`
      : '';
  const text = `Join my Swiggy Swash pool at ${params.gateName} (${when})!${feeBit} Order here: ${url.toString()}`;

  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function formatOrderStatusLabel(status: string): string {
  switch (status) {
    case 'placed':
      return 'Placed';
    case 'locked':
      return 'Locked';
    case 'preparing':
      return 'Preparing';
    case 'ready':
      return 'Ready';
    case 'out_for_delivery':
      return 'Out for delivery';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
    case 'open':
      return 'Open';
    default:
      return status;
  }
}
