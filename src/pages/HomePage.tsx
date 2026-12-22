import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FeeMeter } from '../components/FeeMeter';
import { NamePromptModal } from '../components/NamePromptModal';
import {
  BottomNav,
  BottomSheet,
  BrutalButton,
  BrutalCard,
  BrutalSkeleton,
  BrutalToast,
  MobileShell,
  TopBar,
} from '../components/ui';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';
import { useAuth } from '../lib/auth';
import { formatCountdown, formatDropTimeIst, formatRupees } from '../lib/format';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { DropWindow, FeeTier, Gate } from '../lib/types';
import { useWindowStats } from '../lib/useWindowStats';
import { useArrivalAlerts } from '../lib/useArrivalAlerts';

const MORE_LINKS = [
  { path: '/menu', label: 'Menu (demo data)' },
  { path: '/cart', label: 'Cart (simulated payment)' },
  { path: '/rider', label: 'Rider view' },
  { path: '/kitchen', label: 'Kitchen view' },
  { path: '/economics', label: 'Unit economics' },
];

export function HomePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { session, profile, needsNamePrompt, nameModalOpen, openNameModal, closeNameModal } =
    useAuth();

  const [gates, setGates] = useState<Gate[]>([]);
  const [windows, setWindows] = useState<DropWindow[]>([]);
  const [tiers, setTiers] = useState<FeeTier[]>([]);
  const [myOrderByWindow, setMyOrderByWindow] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(
    isSupabaseConfigured
      ? null
      : 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
  );
  const [selectedGateName, setSelectedGateName] = useState<string>(searchParams.get('gate') ?? '');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'neutral' | 'success' | 'error' } | null>(
    null,
  );
  const [dismissedAutoPrompt, setDismissedAutoPrompt] = useState(false);

  const highlightWindowId = searchParams.get('window');

  // Tick every second for smooth lock countdowns
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadCatalog = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [gatesRes, windowsRes, tiersRes] = await Promise.all([
      supabase.from('gates').select('id, name').order('name'),
      supabase
        .from('drop_windows')
        .select('id, gate_id, cluster, drop_at, lock_at, status')
        .order('drop_at', { ascending: true }),
      supabase.from('fee_tiers').select('id, min_orders, fee_paise').order('min_orders'),
    ]);

    if (gatesRes.error || windowsRes.error || tiersRes.error) {
      setError(
        gatesRes.error?.message ??
          windowsRes.error?.message ??
          tiersRes.error?.message ??
          'Failed to load drop windows.',
      );
      setLoading(false);
      return;
    }

    const loadedGates = (gatesRes.data ?? []) as Gate[];
    const loadedWindows = (windowsRes.data ?? []) as DropWindow[];
    const loadedTiers = (tiersRes.data ?? []) as FeeTier[];

    setGates(loadedGates);
    setWindows(loadedWindows);
    setTiers(loadedTiers);

    setSelectedGateName((prev) => {
      const fromParam = searchParams.get('gate');
      if (fromParam && loadedGates.some((g) => g.name === fromParam)) return fromParam;
      if (highlightWindowId) {
        const w = loadedWindows.find((x) => x.id === highlightWindowId);
        const g = w ? loadedGates.find((x) => x.id === w.gate_id) : undefined;
        if (g) return g.name;
      }
      if (prev && loadedGates.some((g) => g.name === prev)) return prev;
      return loadedGates[0]?.name ?? '';
    });

    setLoading(false);
  }, [highlightWindowId, searchParams]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  // Load caller's active orders so they can jump straight to /order/:id
  useEffect(() => {
    if (!supabase || !session?.user) {
      setMyOrderByWindow({});
      return;
    }
    let active = true;
    void supabase
      .from('orders')
      .select('id, window_id, status')
      .eq('user_id', session.user.id)
      .neq('status', 'cancelled')
      .then(({ data }) => {
        if (!active || !data) return;
        const map: Record<string, string> = {};
        for (const row of data as Array<{ id: string; window_id: string }>) {
          map[row.window_id] = row.id;
        }
        setMyOrderByWindow(map);
      });
    return () => {
      active = false;
    };
  }, [session?.user]);

  const activeGate = useMemo(
    () => gates.find((g) => g.name === selectedGateName) ?? gates[0] ?? null,
    [gates, selectedGateName],
  );

  // Show upcoming windows (drop_at within the last 1h or future) for selected gate
  const gateWindows = useMemo(() => {
    if (!activeGate) return [];
    const cutoff = nowMs - 60 * 60 * 1000;
    return windows.filter(
      (w) => w.gate_id === activeGate.id && Date.parse(w.drop_at) >= cutoff,
    );
  }, [activeGate, nowMs, windows]);

  const windowIds = useMemo(() => gateWindows.map((w) => w.id), [gateWindows]);
  const { statsByWindow, realtimeMode } = useWindowStats(windowIds, Boolean(session?.user));
  const alertsByWindow = useArrivalAlerts(windowIds);

  const activeOrderAlerts = useMemo(
    () =>
      Object.entries(myOrderByWindow)
        .filter(([winId]) => Boolean(alertsByWindow[winId]))
        .map(([winId, orderId]) => ({ alert: alertsByWindow[winId]!, orderId })),
    [alertsByWindow, myOrderByWindow],
  );

  const maxFeeLabel = useMemo(() => {
    const maxPaise = tiers.length > 0 ? Math.max(...tiers.map((t) => t.fee_paise)) : 4500;
    return formatRupees(maxPaise);
  }, [tiers]);

  function handleSelectGate(gateName: string) {
    setSelectedGateName(gateName);
    const next = new URLSearchParams(searchParams);
    next.set('gate', gateName);
    next.delete('window');
    setSearchParams(next, { replace: true });
  }

  const showAutoNamePrompt = needsNamePrompt && !dismissedAutoPrompt && !nameModalOpen;

  return (
    <MobileShell accentBg hasBottomNav>
      <TopBar badgeLabel="Concept prototype" onMenuClick={() => setSheetOpen(true)} />
      <BrutalToast
        message={toast?.message ?? null}
        tone={toast?.tone ?? 'neutral'}
        onDismiss={() => setToast(null)}
      />

      <main className="bd-page">
        <div className="bd-notice" role="note">
          NIT Jamshedpur pooled drops · Demo data · Payments are simulated
        </div>

        {activeOrderAlerts.map(({ alert, orderId }) => (
          <div key={alert.window_id} className="bd-arrival-banner" role="alert">
            <div>
              <strong>
                Rider arriving at {alert.gate_name} in {alert.eta_minutes} minutes!
              </strong>
              <div style={{ fontSize: 12 }}>Have your 4-digit PIN ready.</div>
            </div>
            <Link to={`/order/${orderId}`} className="nb-btn nb-btn--secondary">
              Open PIN
            </Link>
          </div>
        ))}

        {/* Greeting & auth status */}
        <BrutalCard className="bd-stack">
          <div className="bd-status-bar">
            <div>
              <p className="nb-eyebrow" style={{ marginBottom: 2 }}>
                {profile?.name ? `Hi, ${profile.name}` : 'Welcome to Batch Drop'}
              </p>
              <div style={{ fontWeight: 800, fontSize: 15 }}>
                Final fee is set at lock ({maxFeeLabel} or lower)
              </div>
            </div>
            {session?.user ? (
              <span
                className={`nb-pill ${realtimeMode === 'live' ? 'nb-pill--emerald' : 'nb-pill--sand'}`}
              >
                {realtimeMode === 'live' ? 'Live' : 'Polling'}
              </span>
            ) : (
              <BrutalButton
                variant="secondary"
                onClick={openNameModal}
                style={{ minHeight: 36, padding: '6px 12px', fontSize: 12 }}
              >
                Set name
              </BrutalButton>
            )}
          </div>
          <p className="nb-muted" style={{ margin: 0 }}>
            Pool with hostel mates at the same gate. More orders before lock lowers everyone&apos;s
            fee automatically — it can never go above {maxFeeLabel}.
          </p>
        </BrutalCard>

        {/* Gate selector */}
        <section aria-label="Select hostel gate" className="bd-stack">
          {loading ? (
            <BrutalSkeleton height={46} />
          ) : gates.length > 0 ? (
            <div className="bd-gate-tabs" role="tablist" aria-label="Hostel gates">
              {gates.map((gate) => {
                const isSelected = activeGate?.id === gate.id;
                return (
                  <button
                    key={gate.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`bd-gate-tab ${isSelected ? 'bd-gate-tab--active' : ''}`}
                    onClick={() => handleSelectGate(gate.name)}
                  >
                    {gate.name}
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>

        {/* States: error, loading, empty, or drop windows */}
        {error ? (
          <BrutalCard className="bd-stack">
            <p className="nb-eyebrow">Could not load drops</p>
            <p style={{ margin: 0, fontWeight: 700 }}>{error}</p>
            <BrutalButton variant="primary" onClick={() => void loadCatalog()}>
              Retry
            </BrutalButton>
          </BrutalCard>
        ) : loading ? (
          <div className="bd-stack">
            <BrutalSkeleton height={180} />
            <BrutalSkeleton height={180} />
          </div>
        ) : gateWindows.length === 0 ? (
          <BrutalCard variant="parchment" className="bd-stack">
            <p className="nb-eyebrow">No upcoming windows</p>
            <p className="nb-muted" style={{ margin: 0 }}>
              There are no scheduled drop windows for {activeGate?.name ?? 'this gate'} right now.
            </p>
            <BrutalButton variant="secondary" onClick={() => void loadCatalog()}>
              Refresh
            </BrutalButton>
          </BrutalCard>
        ) : (
          <div className="bd-stack">
            {gateWindows.map((win) => {
              const stats = statsByWindow[win.id];
              const countdown = formatCountdown(win.lock_at, nowMs);
              const effectiveStatus = stats?.status ?? win.status;
              const isClosed = effectiveStatus !== 'open' || countdown.isClosed;
              const isHighlighted = highlightWindowId === win.id;
              const myOrderId = myOrderByWindow[win.id];
              const orderCount = stats?.order_count ?? 0;

              return (
                <BrutalCard
                  key={win.id}
                  className="bd-stack"
                  style={
                    isHighlighted
                      ? { borderColor: '#0D0D0D', background: 'var(--accent-orange-soft)' }
                      : undefined
                  }
                >
                  <div className="bd-window-head">
                    <div>
                      <div className="bd-window-time">{formatDropTimeIst(win.drop_at, nowMs)}</div>
                      <div className="bd-window-meta">
                        {activeGate?.name} · {countdown.label}
                      </div>
                    </div>
                    <span
                      className={`nb-pill ${
                        isClosed
                          ? ''
                          : countdown.locksSoon
                            ? 'nb-pill--sand'
                            : 'nb-pill--emerald'
                      }`}
                    >
                      {isClosed ? 'Closed' : countdown.locksSoon ? 'Locks soon' : 'Open'}
                    </span>
                  </div>

                  {session?.user ? (
                    <FeeMeter
                      orderCount={orderCount}
                      tiers={tiers}
                      isLocked={isClosed && effectiveStatus !== 'open'}
                    />
                  ) : (
                    <div className="bd-meter">
                      <div className="bd-meter-text">
                        Sign in with your name to see live joined count
                      </div>
                      <div className="bd-meter-foot">
                        <span className="bd-meter-cap">
                          Final fee is set at lock ({maxFeeLabel} or lower)
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="bd-actions-row">
                    {myOrderId ? (
                      <Link to={`/order/${myOrderId}`} className="nb-btn nb-btn--pine">
                        View Order
                      </Link>
                    ) : isClosed ? (
                      <BrutalButton variant="secondary" disabled>
                        Closed
                      </BrutalButton>
                    ) : (
                      <Link to={`/menu?window=${win.id}`} className="nb-btn nb-btn--primary">
                        Order Now
                      </Link>
                    )}

                    <WhatsAppShareButton
                      gateName={activeGate?.name ?? 'Hostel Gate'}
                      windowId={win.id}
                      dropAtIso={win.drop_at}
                      currentFeePaise={stats?.current_fee_paise}
                      label="Share"
                    />
                  </div>
                </BrutalCard>
              );
            })}
          </div>
        )}
      </main>

      <footer className="bd-footer-note">
        Batch Drop — Concept prototype · Demo data · Simulated payments
      </footer>

      <BottomNav activeId="home" />

      <NamePromptModal
        open={nameModalOpen || showAutoNamePrompt}
        onClose={() => {
          setDismissedAutoPrompt(true);
          closeNameModal();
        }}
      />

      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Prototype routes">
        <ul className="bd-route-list">
          {MORE_LINKS.map((link) => (
            <li key={link.path}>
              <Link
                to={link.path}
                className="bd-route-link"
                onClick={() => setSheetOpen(false)}
              >
                <span>{link.label}</span>
                <code>{link.path}</code>
              </Link>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </MobileShell>
  );
}
