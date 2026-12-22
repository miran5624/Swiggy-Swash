import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export interface ArrivalAlert {
  window_id: string;
  gate_name: string;
  eta_minutes: number;
  sent_at: string;
}

const ALERT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Listens for Realtime 'arriving_soon' broadcast events on 'window-alerts'
 * (zero personal data) and tracks active alerts for the given window IDs.
 */
export function useArrivalAlerts(windowIds: string[]) {
  const [alertsByWindow, setAlertsByWindow] = useState<Record<string, ArrivalAlert>>({});
  const key = [...windowIds].sort().join(',');

  // Hydrate recent alerts (<= 15 min old) from drop_windows in case student opened page after tap.
  useEffect(() => {
    if (!supabase || !key) return;
    let active = true;
    const ids = key.split(',');

    void supabase
      .from('drop_windows')
      .select('id, gate_id, last_arrival_alert_at, gates(name)')
      .in('id', ids)
      .not('last_arrival_alert_at', 'is', null)
      .then(({ data }) => {
        if (!active || !data) return;
        const cutoff = Date.now() - ALERT_WINDOW_MS;
        const hydrated: Record<string, ArrivalAlert> = {};
        for (const row of data as Array<{
          id: string;
          last_arrival_alert_at: string | null;
          gates: { name: string } | { name: string }[] | null;
        }>) {
          if (!row.last_arrival_alert_at) continue;
          if (Date.parse(row.last_arrival_alert_at) < cutoff) continue;
          const gateName = Array.isArray(row.gates)
            ? (row.gates[0]?.name ?? 'Hostel Gate')
            : (row.gates?.name ?? 'Hostel Gate');
          hydrated[row.id] = {
            window_id: row.id,
            gate_name: gateName,
            eta_minutes: 5,
            sent_at: row.last_arrival_alert_at,
          };
        }
        if (Object.keys(hydrated).length > 0) {
          setAlertsByWindow((prev) => ({ ...hydrated, ...prev }));
        }
      });

    return () => {
      active = false;
    };
  }, [key]);

  // Subscribe to live Realtime broadcasts
  useEffect(() => {
    if (!supabase || !key) return;
    const wanted = new Set(key.split(','));

    const channel = supabase
      .channel('window-alerts', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'arriving_soon' }, (message) => {
        const payload = message.payload as Partial<ArrivalAlert> | undefined;
        if (!payload?.window_id || !wanted.has(payload.window_id)) return;
        setAlertsByWindow((prev) => ({
          ...prev,
          [payload.window_id!]: {
            window_id: payload.window_id!,
            gate_name: payload.gate_name ?? 'Hostel Gate',
            eta_minutes: payload.eta_minutes ?? 5,
            sent_at: payload.sent_at ?? new Date().toISOString(),
          },
        }));
      })
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [key]);

  return alertsByWindow;
}
