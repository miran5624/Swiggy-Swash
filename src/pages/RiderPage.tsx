import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { DemoRoleGate } from '../components/DemoRoleGate';
import {
  BottomNav,
  BrutalButton,
  BrutalCard,
  BrutalModal,
  BrutalSelect,
  BrutalSkeleton,
  BrutalToast,
  MobileShell,
  SectionHeaderBox,
  TopBar,
} from '../components/ui';
import { formatDropTimeIst, formatOrderStatusLabel } from '../lib/format';
import { computeHandoverProgress, type ManifestBag, type WindowManifest } from '../lib/ops';
import { supabase } from '../lib/supabase';
import type { DropWindow, Gate } from '../lib/types';

interface VerifyPinResponse {
  ok: boolean;
  error?: string;
  failed_attempts?: number;
  status?: string;
}

function RiderConsole() {
  const [gates, setGates] = useState<Gate[]>([]);
  const [windows, setWindows] = useState<DropWindow[]>([]);
  const [selectedGateId, setSelectedGateId] = useState<string>('');
  const [selectedWindowId, setSelectedWindowId] = useState<string>('');
  const [manifest, setManifest] = useState<WindowManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [alertSending, setAlertSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'neutral' | 'success' | 'error' } | null>(
    null,
  );

  // Selected bag PIN modal state (PINs are typed by the rider from the student — NEVER fetched!)
  const [activeBag, setActiveBag] = useState<ManifestBag | null>(null);
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '']);
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const pinRefs = useRef<(HTMLInputElement | null)[]>([]);

  const loadMeta = useCallback(async () => {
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
      setError(gatesRes.error?.message ?? winRes.error?.message ?? 'Failed to load gates/windows.');
      setLoading(false);
      return;
    }

    const loadedGates = (gatesRes.data ?? []) as Gate[];
    const loadedWindows = (winRes.data ?? []) as DropWindow[];
    setGates(loadedGates);
    setWindows(loadedWindows);
    setSelectedGateId((prev) => prev || loadedGates[0]?.id || '');
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const gateWindows = useMemo(
    () => windows.filter((w) => w.gate_id === selectedGateId),
    [selectedGateId, windows],
  );

  useEffect(() => {
    if (gateWindows.length === 0) {
      setSelectedWindowId('');
      setManifest(null);
      return;
    }
    setSelectedWindowId((prev) => {
      if (prev && gateWindows.some((w) => w.id === prev)) return prev;
      const lockedFirst = gateWindows.find((w) => w.status !== 'open' && w.status !== 'cancelled');
      return lockedFirst?.id ?? gateWindows[0]!.id;
    });
  }, [gateWindows]);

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

  const progress = useMemo(
    () => computeHandoverProgress(manifest?.bags ?? []),
    [manifest?.bags],
  );

  function openBagModal(bag: ManifestBag) {
    setActiveBag(bag);
    setPinDigits(['', '', '', '']);
    setPinError(null);
    window.setTimeout(() => pinRefs.current[0]?.focus(), 50);
  }

  function handlePinDigitChange(index: number, raw: string) {
    const d = raw.replace(/\D/g, '').slice(-1);
    setPinDigits((prev) => {
      const next = [...prev];
      next[index] = d;
      return next;
    });
    setPinError(null);
    if (d && index < 3) {
      pinRefs.current[index + 1]?.focus();
    }
  }

  function handlePinKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !pinDigits[index] && index > 0) {
      pinRefs.current[index - 1]?.focus();
    }
  }

  async function handleVerifyPin(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !activeBag) return;
    const pin = pinDigits.join('');
    if (!/^[0-9]{4}$/.test(pin)) {
      setPinError('Enter the 4-digit PIN read out by the student.');
      return;
    }

    setVerifying(true);
    setPinError(null);

    const { data, error: rpcErr } = await supabase.rpc('verify_pin', {
      p_order_id: activeBag.order_id,
      p_pin: pin,
    });

    setVerifying(false);

    if (rpcErr) {
      setPinError(rpcErr.message);
      return;
    }

    const res = data as VerifyPinResponse;
    if (res.ok) {
      const handedBag = activeBag.bag_number;
      setActiveBag(null);
      setToast({ message: `Bag #${handedBag} handed over!`, tone: 'success' });
      if (selectedWindowId) await loadManifest(selectedWindowId);
      return;
    }

    if (res.error === 'already_delivered') {
      setActiveBag(null);
      setToast({ message: 'Order was already delivered.', tone: 'neutral' });
      if (selectedWindowId) await loadManifest(selectedWindowId);
      return;
    }

    if (res.error === 'locked_out') {
      setPinError('Blocked after 5 wrong attempts. Ask an admin for manual verification.');
      return;
    }

    setPinDigits(['', '', '', '']);
    setPinError(
      `Wrong PIN (attempt ${res.failed_attempts ?? '?'} of 5). Ask the student to check their Order screen.`,
    );
    pinRefs.current[0]?.focus();
  }

  async function handleSendArrivalAlert() {
    if (!supabase || !manifest) return;
    setAlertSending(true);
    const { error: rpcErr } = await supabase.rpc('send_arrival_alert', {
      p_window_id: manifest.window_id,
      p_eta_minutes: 5,
    });
    setAlertSending(false);

    if (rpcErr) {
      setToast({ message: rpcErr.message, tone: 'error' });
      return;
    }
    setToast({
      message: `Sent "Arriving in 5 minutes" alert for ${manifest.gate_name}!`,
      tone: 'success',
    });
    await loadManifest(manifest.window_id);
  }

  const isWindowLocked = Boolean(manifest && manifest.status !== 'open' && manifest.status !== 'cancelled');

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
              selectedWindowId ? void loadManifest(selectedWindowId) : void loadMeta()
            }
          >
            Retry
          </BrutalButton>
        </BrutalCard>
      ) : loading ? (
        <div className="bd-stack">
          <BrutalSkeleton height={90} />
          <BrutalSkeleton height={160} />
        </div>
      ) : (
        <>
          <BrutalCard className="bd-stack">
            <div className="bd-gate-tabs" role="tablist" aria-label="Select gate">
              {gates.map((gate) => (
                <button
                  key={gate.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedGateId === gate.id}
                  className={`bd-gate-tab ${selectedGateId === gate.id ? 'bd-gate-tab--active' : ''}`}
                  onClick={() => setSelectedGateId(gate.id)}
                >
                  {gate.name}
                </button>
              ))}
            </div>

            {gateWindows.length > 0 && (
              <BrutalSelect
                label="Drop window"
                value={selectedWindowId}
                onChange={(e) => setSelectedWindowId(e.target.value)}
              >
                {gateWindows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {formatDropTimeIst(w.drop_at)} ({formatOrderStatusLabel(w.status)})
                  </option>
                ))}
              </BrutalSelect>
            )}
          </BrutalCard>

          {manifestLoading ? (
            <div className="bd-stack">
              <BrutalSkeleton height={110} />
              <BrutalSkeleton height={110} />
            </div>
          ) : !manifest ? (
            <BrutalCard variant="parchment">
              <p className="nb-muted" style={{ margin: 0 }}>
                No drop windows found for this gate.
              </p>
            </BrutalCard>
          ) : (
            <>
              {/* Handover Progress & Arrival Alert */}
              <BrutalCard className="bd-stack">
                <div className="bd-status-bar">
                  <strong>{progress.label}</strong>
                  <span
                    className={`nb-pill ${
                      manifest.status === 'delivered'
                        ? 'nb-pill--emerald'
                        : isWindowLocked
                          ? 'nb-pill--sand'
                          : ''
                    }`}
                  >
                    {formatOrderStatusLabel(manifest.status)}
                  </span>
                </div>

                <div
                  className="bd-meter-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress.percent}
                >
                  <div
                    className={`bd-meter-fill ${
                      progress.total > 0 && progress.delivered === progress.total
                        ? 'bd-meter-fill--emerald'
                        : ''
                    }`}
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>

                <BrutalButton
                  variant="success"
                  fullWidth
                  disabled={alertSending || manifest.status === 'cancelled'}
                  onClick={() => void handleSendArrivalAlert()}
                >
                  {alertSending ? 'Sending alert...' : 'Arriving in 5 minutes'}
                </BrutalButton>

                {manifest.last_arrival_alert_at && (
                  <p className="nb-muted" style={{ margin: 0, textAlign: 'center' }}>
                    Last alert sent at{' '}
                    {new Date(manifest.last_arrival_alert_at).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </p>
                )}

                {!isWindowLocked && (
                  <div className="bd-notice" style={{ background: 'var(--surface-parchment)' }}>
                    Window is still open. PIN handoff unlocks once the window locks.
                  </div>
                )}
              </BrutalCard>

              {/* Bag Manifest */}
              <div className="bd-status-bar">
                <h2 style={{ margin: 0 }}>Manifest ({manifest.bags.length})</h2>
                <BrutalButton
                  variant="secondary"
                  onClick={() => void loadManifest(manifest.window_id)}
                  style={{ minHeight: 34, padding: '4px 10px', fontSize: 12 }}
                >
                  Refresh
                </BrutalButton>
              </div>

              {manifest.bags.length === 0 ? (
                <BrutalCard variant="parchment">
                  <p className="nb-muted" style={{ margin: 0 }}>
                    No bags assigned to this window yet.
                  </p>
                </BrutalCard>
              ) : (
                <div className="bd-stack">
                  {manifest.bags.map((bag) => {
                    const isDelivered = bag.status === 'delivered';
                    return (
                      <button
                        key={bag.order_id}
                        type="button"
                        className={`nb-card bd-bag-btn ${isDelivered ? 'nb-card--parchment' : ''}`}
                        disabled={isDelivered}
                        onClick={() => openBagModal(bag)}
                      >
                        <div className="bd-status-bar" style={{ width: '100%' }}>
                          <strong>
                            Bag #{bag.bag_number} · {bag.student_first_name}
                          </strong>
                          <div className="bd-chip-row">
                            {bag.is_demo && <span className="nb-chip">Simulated</span>}
                            <span
                              className={`nb-pill ${isDelivered ? 'nb-pill--emerald' : 'nb-pill--orange'}`}
                            >
                              {isDelivered ? 'Delivered' : 'Tap for PIN'}
                            </span>
                          </div>
                        </div>
                        <div className="nb-muted" style={{ textAlign: 'left' }}>
                          {bag.items.map((it) => `${it.quantity}× ${it.item_name}`).join(', ')}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* PIN Verification Modal — blank input; rider enters code read out by student */}
      <BrutalModal
        open={Boolean(activeBag)}
        onClose={() => setActiveBag(null)}
        badge={activeBag ? `Bag #${activeBag.bag_number}` : undefined}
        title={activeBag ? `Handover · ${activeBag.student_first_name}` : undefined}
      >
        {activeBag && (
          <form onSubmit={(e) => void handleVerifyPin(e)}>
            <p className="nb-muted" style={{ margin: '0 0 8px' }}>
              {activeBag.items.map((it) => `${it.quantity}× ${it.item_name}`).join(', ')}
            </p>
            <p style={{ margin: '0 0 4px', fontWeight: 700, fontSize: 13 }}>
              Ask {activeBag.student_first_name} for their 4-digit delivery PIN:
            </p>

            <div className="nb-pin-row">
              {pinDigits.map((digit, i) => (
                <input
                  key={i}
                  ref={(el) => {
                    pinRefs.current[i] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={1}
                  className="nb-pin-box"
                  aria-label={`PIN digit ${i + 1}`}
                  value={digit}
                  onChange={(e) => handlePinDigitChange(i, e.target.value)}
                  onKeyDown={(e) => handlePinKeyDown(i, e)}
                />
              ))}
            </div>

            {pinError && (
              <p className="nb-field-error" role="alert" style={{ marginBottom: 10 }}>
                {pinError}
              </p>
            )}

            <BrutalButton type="submit" variant="primary" fullWidth disabled={verifying}>
              {verifying ? 'Verifying...' : 'Verify & mark delivered'}
            </BrutalButton>
          </form>
        )}
      </BrutalModal>
    </>
  );
}

export function RiderPage() {
  return (
    <MobileShell hasBottomNav>
      <TopBar badgeLabel="Concept prototype" />
      <main className="bd-page">
        <div className="bd-notice" role="note">
          Rider view · Demo data · PINs are never shown on rider screens
        </div>
        <SectionHeaderBox>Rider</SectionHeaderBox>
        <DemoRoleGate requiredRole="rider" title="Rider Access">
          <RiderConsole />
        </DemoRoleGate>
      </main>
      <BottomNav activeId="rider" />
    </MobileShell>
  );
}
