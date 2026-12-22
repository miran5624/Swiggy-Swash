import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { WindowStats } from './types';

export type RealtimeMode = 'connecting' | 'live' | 'polling';

/**
 * Loads aggregate window_stats for the given window IDs (requires auth session),
 * updates live via Supabase Realtime broadcast ('window-counts' / 'counts_updated'),
 * and falls back to polling so meters stay current even if WebSockets drop.
 */
export function useWindowStats(windowIds: string[], enabled: boolean) {
  const [statsByWindow, setStatsByWindow] = useState<Record<string, WindowStats>>({});
  const [realtimeMode, setRealtimeMode] = useState<RealtimeMode>('connecting');
  const [error, setError] = useState<string | null>(null);

  const key = [...windowIds].sort().join(',');

  const fetchAll = useCallback(async () => {
    if (!supabase || !enabled || !key) return;
    const ids = key.split(',');

    const results = await Promise.all(
      ids.map(async (id) => {
        const { data, error: rpcErr } = await supabase!.rpc('window_stats', {
          p_window_id: id,
        });
        if (rpcErr) {
          return { id, data: null as WindowStats | null, error: rpcErr.message };
        }
        return { id, data: data as WindowStats, error: null };
      }),
    );

    const next: Record<string, WindowStats> = {};
    let firstError: string | null = null;
    for (const r of results) {
      if (r.data) next[r.id] = r.data;
      if (r.error && !firstError) firstError = r.error;
    }

    if (Object.keys(next).length > 0) {
      setStatsByWindow((prev) => ({ ...prev, ...next }));
    }
    setError(firstError);
  }, [enabled, key]);

  // Initial fetch
  useEffect(() => {
    if (!enabled || !key) return;
    void fetchAll();
  }, [enabled, fetchAll, key]);

  // Realtime broadcast listener (zero PII payload)
  useEffect(() => {
    if (!supabase || !key) {
      setRealtimeMode('polling');
      return;
    }

    const wantedIds = new Set(key.split(','));
    setRealtimeMode('connecting');

    const channel = supabase
      .channel('window-counts', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'counts_updated' }, (message) => {
        const payload = message.payload as Partial<WindowStats> | undefined;
        if (!payload?.window_id || !wantedIds.has(payload.window_id)) return;
        if (typeof payload.order_count !== 'number') return;

        setStatsByWindow((prev) => ({
          ...prev,
          [payload.window_id!]: {
            window_id: payload.window_id!,
            status: payload.status ?? prev[payload.window_id!]?.status ?? 'open',
            drop_at: payload.drop_at ?? prev[payload.window_id!]?.drop_at ?? '',
            lock_at: payload.lock_at ?? prev[payload.window_id!]?.lock_at ?? '',
            order_count: payload.order_count!,
            current_fee_paise:
              payload.current_fee_paise ?? prev[payload.window_id!]?.current_fee_paise ?? 4500,
            next_tier_min_orders:
              payload.next_tier_min_orders !== undefined ? payload.next_tier_min_orders : null,
            next_fee_paise: payload.next_fee_paise !== undefined ? payload.next_fee_paise : null,
            orders_needed_for_next_tier: payload.orders_needed_for_next_tier ?? 0,
          },
        }));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeMode('live');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeMode('polling');
        }
      });

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [key]);

  // Polling fallback (faster while not subscribed, gentle safety net while live)
  useEffect(() => {
    if (!enabled || !key) return;
    const intervalMs = realtimeMode === 'live' ? 20000 : 10000;
    const timer = window.setInterval(() => {
      void fetchAll();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, fetchAll, key, realtimeMode]);

  return { statsByWindow, realtimeMode, error, refresh: fetchAll };
}
