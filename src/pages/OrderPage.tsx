import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FeeMeter } from '../components/FeeMeter';
import { NamePromptModal } from '../components/NamePromptModal';
import {
  BottomNav,
  BrutalButton,
  BrutalCard,
  BrutalSkeleton,
  BrutalToast,
  MobileShell,
  TopBar,
} from '../components/ui';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';
import { useAuth } from '../lib/auth';
import {
  computeFeeStats,
  formatCountdown,
  formatDropTimeIst,
  formatOrderStatusLabel,
  formatRupees,
} from '../lib/format';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { DropWindow, FeeTier, Gate, OrderItemRow, OrderRecord } from '../lib/types';
import { useWindowStats } from '../lib/useWindowStats';
import { useArrivalAlerts } from '../lib/useArrivalAlerts';

export function OrderPage() {
  const { id } = useParams();
  const { session, loading: authLoading, nameModalOpen, openNameModal, closeNameModal } = useAuth();

  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [orderItems, setOrderItems] = useState<OrderItemRow[]>([]);
  const [pin, setPin] = useState<string | null>(null);
  const [dropWindow, setDropWindow] = useState<DropWindow | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const [tiers, setTiers] = useState<FeeTier[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(
    isSupabaseConfigured
      ? null
      : 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
  );
  const [toast, setToast] = useState<{ message: string; tone: 'neutral' | 'success' | 'error' } | null>(
    null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadOrder = useCallback(async () => {
    if (!supabase || !id || !session?.user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const [orderRes, itemsRes, pinRes, tiersRes] = await Promise.all([
      supabase
        .from('orders')
        .select(
          'id, user_id, window_id, status, food_total_paise, final_fee_paise, is_simulated_payment, created_at, updated_at',
        )
        .eq('id', id)
        .maybeSingle(),
      supabase
        .from('order_items')
        .select('id, order_id, menu_item_id, quantity, unit_price_paise, menu_items(name)')
        .eq('order_id', id),
      supabase.from('order_pins').select('pin').eq('order_id', id).maybeSingle(),
      supabase.from('fee_tiers').select('id, min_orders, fee_paise').order('min_orders'),
    ]);

    if (orderRes.error) {
      setError(orderRes.error.message);
      setLoading(false);
      return;
    }

    const orderRow = orderRes.data as OrderRecord | null;
    setOrder(orderRow);
    setOrderItems((itemsRes.data ?? []) as OrderItemRow[]);
    setPin((pinRes.data as { pin: string } | null)?.pin ?? null);
    setTiers((tiersRes.data ?? []) as FeeTier[]);

    if (orderRow) {
      const { data: winRow } = await supabase
        .from('drop_windows')
        .select('id, gate_id, cluster, drop_at, lock_at, status')
        .eq('id', orderRow.window_id)
        .maybeSingle();
      const loadedWin = (winRow as DropWindow | null) ?? null;
      setDropWindow(loadedWin);

      if (loadedWin) {
        const { data: gateRow } = await supabase
          .from('gates')
          .select('id, name')
          .eq('id', loadedWin.gate_id)
          .maybeSingle();
        setGate((gateRow as Gate | null) ?? null);
      }
    }

    setLoading(false);
  }, [id, session?.user]);

  useEffect(() => {
    if (!authLoading) {
      void loadOrder();
    }
  }, [authLoading, loadOrder]);

  const statsIds = useMemo(() => (dropWindow ? [dropWindow.id] : []), [dropWindow]);
  const { statsByWindow, realtimeMode } = useWindowStats(statsIds, Boolean(session?.user));
  const alertsByWindow = useArrivalAlerts(statsIds);
  const arrivalAlert = dropWindow ? alertsByWindow[dropWindow.id] : undefined;
  const stats = dropWindow ? statsByWindow[dropWindow.id] : undefined;

  // When live broadcast shows window locked while order still thinks placed, refresh order to pick up final_fee_paise
  useEffect(() => {
    if (stats && order && stats.status !== 'open' && order.status === 'placed') {
      void loadOrder();
    }
  }, [loadOrder, order, stats]);

  const countdown = dropWindow ? formatCountdown(dropWindow.lock_at, nowMs) : null;
  const effectiveWindowStatus = stats?.status ?? dropWindow?.status ?? 'open';
  const feeInfo = computeFeeStats(stats?.order_count ?? 0, tiers);
  const feePaiseToShow = order?.final_fee_paise ?? feeInfo.currentFeePaise;
  const totalPaiseToShow = order ? order.food_total_paise + feePaiseToShow : 0;
  const canCancel = Boolean(
    order && order.status === 'placed' && effectiveWindowStatus === 'open' && countdown && !countdown.isClosed,
  );

  async function handleCancelOrder() {
    if (!supabase || !order) return;
    setCancelling(true);
    const { error: rpcErr } = await supabase.rpc('cancel_order', { p_order_id: order.id });
    setCancelling(false);
    if (rpcErr) {
      setToast({ message: rpcErr.message, tone: 'error' });
      return;
    }
    setToast({ message: 'Order cancelled.', tone: 'success' });
    await loadOrder();
  }

  function itemName(row: OrderItemRow): string {
    if (!row.menu_items) return 'Demo item';
    return Array.isArray(row.menu_items)
      ? (row.menu_items[0]?.name ?? 'Demo item')
      : row.menu_items.name;
  }

  const statusPillClass =
    order?.status === 'delivered'
      ? 'nb-pill--emerald'
      : order?.status === 'cancelled'
        ? ''
        : order?.status === 'placed'
          ? 'nb-pill--orange'
          : 'nb-pill--sand';

  return (
    <MobileShell accentBg hasBottomNav>
      <TopBar badgeLabel="Concept prototype" />
      <BrutalToast
        message={toast?.message ?? null}
        tone={toast?.tone ?? 'neutral'}
        onDismiss={() => setToast(null)}
      />

      <main className="bd-page">
        {!session?.user && !authLoading && isSupabaseConfigured ? (
          <BrutalCard className="bd-stack">
            <p className="nb-eyebrow">Sign in required</p>
            <p className="nb-muted" style={{ margin: 0 }}>
              Orders and 4-digit delivery PINs are private to the student who placed them.
            </p>
            <BrutalButton variant="primary" fullWidth onClick={openNameModal}>
              Sign in with your name
            </BrutalButton>
          </BrutalCard>
        ) : error ? (
          <BrutalCard className="bd-stack">
            <p className="nb-eyebrow">Could not load order</p>
            <p style={{ margin: 0, fontWeight: 700 }}>{error}</p>
            <BrutalButton variant="primary" onClick={() => void loadOrder()}>
              Retry
            </BrutalButton>
          </BrutalCard>
        ) : loading || authLoading ? (
          <div className="bd-stack">
            <BrutalSkeleton height={150} />
            <BrutalSkeleton height={120} />
          </div>
        ) : !order ? (
          <BrutalCard className="bd-stack">
            <p className="nb-eyebrow">Order not found</p>
            <p className="nb-muted" style={{ margin: 0 }}>
              We could not find order <code>{id}</code> for your account.
            </p>
            <Link to="/" className="nb-btn nb-btn--primary">
              Back to Home
            </Link>
          </BrutalCard>
        ) : (
          <>
            {arrivalAlert && order.status !== 'delivered' && order.status !== 'cancelled' && (
              <div className="bd-arrival-banner" role="alert">
                <div>
                  <strong>
                    Rider arriving at {arrivalAlert.gate_name} in {arrivalAlert.eta_minutes}{' '}
                    minutes!
                  </strong>
                  <div style={{ fontSize: 12 }}>Show your 4-digit PIN below at the gate.</div>
                </div>
              </div>
            )}

            {/* Status & PIN card */}
            <BrutalCard className="bd-stack">
              <div className="bd-status-bar">
                <span className={`nb-pill ${statusPillClass}`}>
                  {formatOrderStatusLabel(order.status)}
                </span>
                <span
                  className={`nb-pill ${realtimeMode === 'live' ? 'nb-pill--emerald' : 'nb-pill--sand'}`}
                >
                  {realtimeMode === 'live' ? 'Live' : 'Polling'}
                </span>
              </div>

              {dropWindow && (
                <div>
                  <div className="bd-window-time">
                    {gate?.name ?? 'Hostel Gate'} · {formatDropTimeIst(dropWindow.drop_at, nowMs)}
                  </div>
                  <div className="bd-window-meta">
                    Order <code>{order.id.slice(0, 8)}</code>
                    {order.status === 'placed' && countdown ? ` · ${countdown.label}` : ''}
                  </div>
                </div>
              )}

              {pin && order.status !== 'cancelled' && (
                <div style={{ textAlign: 'center', paddingTop: 6 }}>
                  <p className="nb-eyebrow" style={{ marginBottom: 4 }}>
                    Your delivery PIN
                  </p>
                  <div className="nb-pin-row" aria-label={`Delivery PIN ${pin.split('').join(' ')}`}>
                    {pin.split('').map((digit, idx) => (
                      <div key={idx} className="nb-pin-box nb-pin-box--lg">
                        {digit}
                      </div>
                    ))}
                  </div>
                  <p className="nb-muted" style={{ margin: 0 }}>
                    Show this 4-digit PIN only to the rider at {gate?.name ?? 'the hostel gate'}.
                  </p>
                </div>
              )}
            </BrutalCard>

            {/* Live Fee Meter & Final Fee */}
            {dropWindow && order.status !== 'cancelled' && (
              <BrutalCard variant="parchment" className="bd-stack">
                <p className="nb-eyebrow">Pooled delivery fee</p>
                <FeeMeter
                  orderCount={stats?.order_count ?? 1}
                  tiers={tiers}
                  isLocked={order.final_fee_paise !== null}
                  finalFeePaise={order.final_fee_paise}
                />
                {order.status === 'placed' && (
                  <WhatsAppShareButton
                    gateName={gate?.name ?? 'Hostel Gate'}
                    windowId={dropWindow.id}
                    dropAtIso={dropWindow.drop_at}
                    currentFeePaise={feePaiseToShow}
                    label="Invite hostel mates to lower fee"
                    fullWidth
                  />
                )}
              </BrutalCard>
            )}

            {/* Bill breakdown */}
            <BrutalCard className="bd-stack">
              <p className="nb-eyebrow">Order summary (demo data · simulated payment)</p>
              {orderItems.map((row) => (
                <div key={row.id} className="bd-summary-row">
                  <span>
                    {row.quantity} × {itemName(row)}
                  </span>
                  <strong>{formatRupees(row.unit_price_paise * row.quantity)}</strong>
                </div>
              ))}
              <div className="bd-summary-row">
                <span>Food total</span>
                <strong>{formatRupees(order.food_total_paise)}</strong>
              </div>
              <div className="bd-summary-row">
                <span>{order.final_fee_paise !== null ? 'Final fee' : 'Current fee'}</span>
                <strong>{formatRupees(feePaiseToShow)}</strong>
              </div>
              <div className="bd-summary-row bd-summary-row--total">
                <span>{order.final_fee_paise !== null ? 'Total' : 'Estimated total'}</span>
                <span>{formatRupees(totalPaiseToShow)}</span>
              </div>
            </BrutalCard>

            {canCancel && (
              <BrutalButton
                variant="danger"
                fullWidth
                disabled={cancelling}
                onClick={() => void handleCancelOrder()}
              >
                {cancelling ? 'Cancelling...' : 'Cancel order (before lock)'}
              </BrutalButton>
            )}
          </>
        )}
      </main>

      <BottomNav activeId="cart" />

      <NamePromptModal open={nameModalOpen} onClose={closeNameModal} />
    </MobileShell>
  );
}
