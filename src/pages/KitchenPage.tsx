import { useCallback, useEffect, useMemo, useState } from 'react';
import { DemoPanel } from '../components/DemoPanel';
import { DemoRoleGate } from '../components/DemoRoleGate';
import {
  BottomNav,
  BrutalButton,
  BrutalCard,
  BrutalSelect,
  BrutalSkeleton,
  BrutalToast,
  MobileShell,
  SectionHeaderBox,
  TopBar,
} from '../components/ui';
import {
  formatCountdown,
  formatDropTimeIst,
  formatOrderStatusLabel,
  formatRupees,
} from '../lib/format';
import { aggregateByRestaurant, type WindowManifest } from '../lib/ops';
import { supabase } from '../lib/supabase';
import type { DropWindow, Gate } from '../lib/types';

function KitchenConsole() {
  const [gates, setGates] = useState<Gate[]>([]);
  const [windows, setWindows] = useState<DropWindow[]>([]);
  const [selectedWindowId, setSelectedWindowId] = useState<string>('');
  const [manifest, setManifest] = useState<WindowManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [locking, setLocking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'neutral' | 'success' | 'error' } | null>(
    null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadWindows = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [gatesRes, winRes] = await Promise.all([
      supabase.from('gates').select('id, name').order('name'),
      supabase
        .from('drop_windows')
        .select('id, gate_id, cluster, drop_at, lock_at, status')
        .order('drop_at', { ascending: true }),
    ]);

    if (gatesRes.error || winRes.error) {
      setError(gatesRes.error?.message ?? winRes.error?.message ?? 'Failed to load windows.');
      setLoading(false);
      return;
    }

    const loadedGates = (gatesRes.data ?? []) as Gate[];
    const loadedWindows = (winRes.data ?? []) as DropWindow[];
    setGates(loadedGates);
    setWindows(loadedWindows);
    setSelectedWindowId((prev) => {
      if (prev && loadedWindows.some((w) => w.id === prev)) return prev;
      return loadedWindows[0]?.id ?? '';
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadWindows();
  }, [loadWindows]);

  const loadManifest = useCallback(async (windowId: string) => {
    if (!supabase || !windowId) {
      setManifest(null);
      return;
    }
    setManifestLoading(true);
    setError(null);

    const { data, error: rpcErr } = await supabase.rpc('get_window_manifest', {
      p_window_id: windowId,
    });

    if (rpcErr) {
      setError(rpcErr.message);
      setManifestLoading(false);
      return;
    }

    setManifest(data as WindowManifest);
    setManifestLoading(false);
  }, []);

  useEffect(() => {
    if (selectedWindowId) {
      void loadManifest(selectedWindowId);
    }
  }, [loadManifest, selectedWindowId]);

  const gateNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const g of gates) map[g.id] = g.name;
    return map;
  }, [gates]);

  const restaurantTickets = useMemo(
    () => (manifest ? aggregateByRestaurant(manifest.bags) : []),
    [manifest],
  );

  const countdown = manifest ? formatCountdown(manifest.lock_at, nowMs) : null;
  const isOpen = manifest?.status === 'open';
  const uniformFinalFee = manifest?.bags.find((b) => b.final_fee_paise !== null)?.final_fee_paise ?? null;

  async function handleLockWindow() {
    if (!supabase || !manifest) return;
    setLocking(true);
    const { data, error: rpcErr } = await supabase.rpc('lock_window', {
      p_window_id: manifest.window_id,
    });
    setLocking(false);

    if (rpcErr) {
      setToast({ message: rpcErr.message, tone: 'error' });
      return;
    }

    const res = data as { final_fee_paise: number; order_count: number };
    setToast({
      message: `Window locked (${res.order_count} orders, final fee ${formatRupees(res.final_fee_paise)}).`,
      tone: 'success',
    });
    await loadManifest(manifest.window_id);
  }

  return (
    <>
      <BrutalToast
        message={toast?.message ?? null}
        tone={toast?.tone ?? 'neutral'}
        onDismiss={() => setToast(null)}
      />

      {error ? (
        <BrutalCard className="bd-stack">
          <p className="nb-eyebrow">Error</p>
          <p style={{ margin: 0, fontWeight: 700 }}>{error}</p>
          <BrutalButton
            variant="primary"
            onClick={() =>
              selectedWindowId ? void loadManifest(selectedWindowId) : void loadWindows()
            }
          >
            Retry
          </BrutalButton>
        </BrutalCard>
      ) : loading ? (
        <div className="bd-stack">
          <BrutalSkeleton height={80} />
          <BrutalSkeleton height={160} />
        </div>
      ) : (
        <>
          {windows.length === 0 ? (
            <BrutalCard variant="parchment">
              <p className="nb-muted" style={{ margin: 0 }}>
                No drop windows scheduled yet. Use the Demo panel below to create one.
              </p>
            </BrutalCard>
          ) : (
            <>
              <BrutalCard className="bd-stack">
                <BrutalSelect
                  label="Select gate & drop window"
                  value={selectedWindowId}
                  onChange={(e) => setSelectedWindowId(e.target.value)}
                >
                  {windows.map((w) => (
                    <option key={w.id} value={w.id}>
                      {gateNameById[w.gate_id] ?? 'Gate'} · {formatDropTimeIst(w.drop_at, nowMs)} (
                      {formatOrderStatusLabel(w.status)})
                    </option>
                  ))}
                </BrutalSelect>

                {manifest && (
                  <>
                    <div className="bd-status-bar">
                      <span
                        className={`nb-pill ${
                          manifest.status === 'open'
                            ? 'nb-pill--emerald'
                            : manifest.status === 'delivered'
                              ? 'nb-pill--pine'
                              : 'nb-pill--sand'
                        }`}
                      >
                        {formatOrderStatusLabel(manifest.status)}
                      </span>
                      <span className="bd-window-meta">
                        {manifest.bags.length} {manifest.bags.length === 1 ? 'bag' : 'bags'}
                        {isOpen && countdown ? ` · ${countdown.label}` : ''}
                        {uniformFinalFee !== null ? ` · Fee ${formatRupees(uniformFinalFee)}` : ''}
                      </span>
                    </div>

                    <div className="bd-actions-row">
                      <BrutalButton
                        variant={isOpen ? 'primary' : 'secondary'}
                        disabled={!isOpen || locking}
                        onClick={() => void handleLockWindow()}
                      >
                        {locking ? 'Locking...' : isOpen ? 'Lock window' : 'Window locked'}
                      </BrutalButton>
                      <BrutalButton
                        variant="secondary"
                        disabled={manifestLoading}
                        onClick={() => void loadManifest(manifest.window_id)}
                      >
                        Refresh
                      </BrutalButton>
                    </div>
                  </>
                )}
              </BrutalCard>

              {manifestLoading ? (
                <div className="bd-stack">
                  <BrutalSkeleton height={130} />
                  <BrutalSkeleton height={130} />
                </div>
              ) : !manifest || manifest.bags.length === 0 ? (
                <BrutalCard variant="parchment">
                  <p className="nb-muted" style={{ margin: 0 }}>
                    No active orders in this drop window yet.
                  </p>
                </BrutalCard>
              ) : (
                <>
                  <div className="bd-status-bar">
                    <h2 style={{ margin: 0 }}>Aggregated restaurant tickets</h2>
                    <span className="nb-chip">Demo data</span>
                  </div>

                  {restaurantTickets.map((ticket) => (
                    <BrutalCard key={ticket.restaurant_id} className="bd-stack">
                      <div className="bd-status-bar">
                        <div style={{ fontWeight: 800, fontSize: 15 }}>{ticket.restaurant_name}</div>
                        <span className="nb-pill nb-pill--orange">
                          {ticket.total_quantity} items
                        </span>
                      </div>
                      <div>
                        {ticket.items.map((item) => (
                          <div key={item.menu_item_id} className="bd-summary-row">
                            <span>{item.item_name}</span>
                            <strong>× {item.quantity}</strong>
                          </div>
                        ))}
                      </div>
                    </BrutalCard>
                  ))}

                  <h2 style={{ margin: '6px 0 0' }}>Bag list ({manifest.bags.length})</h2>
                  <div className="bd-stack">
                    {manifest.bags.map((bag) => (
                      <BrutalCard key={bag.order_id} variant="parchment" className="bd-stack">
                        <div className="bd-status-bar">
                          <strong>
                            Bag #{bag.bag_number} · {bag.student_first_name}
                          </strong>
                          <div className="bd-chip-row">
                            {bag.is_demo && <span className="nb-chip">Simulated</span>}
                            <span
                              className={`nb-pill ${
                                bag.status === 'delivered' ? 'nb-pill--emerald' : 'nb-pill--sand'
                              }`}
                            >
                              {formatOrderStatusLabel(bag.status)}
                            </span>
                          </div>
                        </div>
                        <div className="nb-muted">
                          {bag.items.map((it) => `${it.quantity}× ${it.item_name}`).join(', ')}
                        </div>
                      </BrutalCard>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          <DemoPanel
            gates={gates}
            selectedWindowId={selectedWindowId}
            selectedWindowOpen={Boolean(isOpen)}
            onWindowCreated={async (newId) => {
              await loadWindows();
              setSelectedWindowId(newId);
              await loadManifest(newId);
            }}
            onDataChanged={async () => {
              await loadWindows();
              if (selectedWindowId) await loadManifest(selectedWindowId);
            }}
            onNotify={(message, tone) => setToast({ message, tone })}
          />
        </>
      )}
    </>
  );
}

export function KitchenPage() {
  return (
    <MobileShell hasBottomNav>
      <TopBar badgeLabel="Concept prototype" />
      <main className="bd-page">
        <div className="bd-notice" role="note">
          Kitchen view (admin) · Demo data · Delivery PINs are never shown here
        </div>
        <SectionHeaderBox>Kitchen</SectionHeaderBox>
        <DemoRoleGate requiredRole="admin" title="Kitchen Admin Access">
          <KitchenConsole />
        </DemoRoleGate>
      </main>
      <BottomNav activeId="kitchen" />
    </MobileShell>
  );
}
