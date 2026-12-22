import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FeeMeter } from '../components/FeeMeter';
import { NamePromptModal } from '../components/NamePromptModal';
import {
  BottomNav,
  BrutalButton,
  BrutalCard,
  BrutalSkeleton,
  BrutalStepper,
  BrutalToast,
  MobileShell,
  TopBar,
} from '../components/ui';
import { useAuth } from '../lib/auth';
import { useCart } from '../lib/cart';
import { computeFeeStats, formatCountdown, formatDropTimeIst, formatRupees } from '../lib/format';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { DropWindow, FeeTier, Gate, MenuItem, PlaceOrderResult } from '../lib/types';
import { useWindowStats } from '../lib/useWindowStats';

export function CartPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { session, nameModalOpen, openNameModal, closeNameModal } = useAuth();
  const cart = useCart();

  const windowId = searchParams.get('window') ?? cart.windowId ?? '';

  const [dropWindow, setDropWindow] = useState<DropWindow | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const [tiers, setTiers] = useState<FeeTier[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [existingOrderId, setExistingOrderId] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(isSupabaseConfigured && windowId));
  const [submitting, setSubmitting] = useState(false);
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

  const itemIdsKey = useMemo(
    () =>
      cart.windowId === windowId ? Object.keys(cart.items).sort().join(',') : '',
    [cart.items, cart.windowId, windowId],
  );

  const loadCartContext = useCallback(async () => {
    if (!supabase || !windowId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const [winRes, tiersRes] = await Promise.all([
      supabase
        .from('drop_windows')
        .select('id, gate_id, cluster, drop_at, lock_at, status')
        .eq('id', windowId)
        .maybeSingle(),
      supabase.from('fee_tiers').select('id, min_orders, fee_paise').order('min_orders'),
    ]);

    if (winRes.error || tiersRes.error) {
      setError(winRes.error?.message ?? tiersRes.error?.message ?? 'Could not load cart details.');
      setLoading(false);
      return;
    }

    const winRow = winRes.data as DropWindow | null;
    setDropWindow(winRow);
    setTiers((tiersRes.data ?? []) as FeeTier[]);

    if (winRow) {
      const { data: gateRow } = await supabase
        .from('gates')
        .select('id, name')
        .eq('id', winRow.gate_id)
        .maybeSingle();
      setGate((gateRow as Gate | null) ?? null);
    }

    if (itemIdsKey) {
      const { data: itemRows, error: itemErr } = await supabase
        .from('menu_items')
        .select('id, restaurant_id, name, price_paise, prep_minutes, is_available')
        .in('id', itemIdsKey.split(','));
      if (itemErr) {
        setError(itemErr.message);
        setLoading(false);
        return;
      }
      setMenuItems((itemRows ?? []) as MenuItem[]);
    } else {
      setMenuItems([]);
    }

    setLoading(false);
  }, [itemIdsKey, windowId]);

  useEffect(() => {
    void loadCartContext();
  }, [loadCartContext]);

  useEffect(() => {
    if (!supabase || !session?.user || !windowId) {
      setExistingOrderId(null);
      return;
    }
    let active = true;
    void supabase
      .from('orders')
      .select('id')
      .eq('user_id', session.user.id)
      .eq('window_id', windowId)
      .neq('status', 'cancelled')
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        setExistingOrderId((data as { id: string } | null)?.id ?? null);
      });
    return () => {
      active = false;
    };
  }, [session?.user, windowId]);

  const statsIds = useMemo(() => (dropWindow ? [dropWindow.id] : []), [dropWindow]);
  const { statsByWindow } = useWindowStats(statsIds, Boolean(session?.user));
  const stats = dropWindow ? statsByWindow[dropWindow.id] : undefined;

  const countdown = dropWindow ? formatCountdown(dropWindow.lock_at, nowMs) : null;
  const effectiveStatus = stats?.status ?? dropWindow?.status ?? 'open';
  const isClosed = !dropWindow || effectiveStatus !== 'open' || Boolean(countdown?.isClosed);

  const feeInfo = computeFeeStats(stats?.order_count ?? 0, tiers);

  const lineItems = useMemo(() => {
    if (!windowId || cart.windowId !== windowId) return [];
    const byId = new Map(menuItems.map((m) => [m.id, m]));
    return Object.entries(cart.items)
      .map(([id, qty]) => {
        const item = byId.get(id);
        return item ? { item, qty } : null;
      })
      .filter((entry): entry is { item: MenuItem; qty: number } => entry !== null);
  }, [cart.items, cart.windowId, menuItems, windowId]);

  const foodTotalPaise = useMemo(
    () => lineItems.reduce((sum, li) => sum + li.item.price_paise * li.qty, 0),
    [lineItems],
  );
  const estimatedTotalPaise = foodTotalPaise + feeInfo.currentFeePaise;

  async function handleSimulatePayment() {
    if (!supabase || !dropWindow) return;
    if (!session?.user) {
      openNameModal();
      return;
    }
    const payloadItems = cart.getPayloadItems();
    if (payloadItems.length === 0) return;

    setSubmitting(true);
    setError(null);

    // Never send client prices — DB computes authoritative totals from menu_items.
    const { data, error: rpcErr } = await supabase.rpc('place_order', {
      p_window_id: dropWindow.id,
      p_items: payloadItems,
    });

    setSubmitting(false);

    if (rpcErr) {
      setToast({ message: rpcErr.message, tone: 'error' });
      return;
    }

    const result = data as PlaceOrderResult;
    cart.clearCart();
    navigate(`/order/${result.order_id}`, { replace: true });
  }

  return (
    <MobileShell hasBottomNav>
      <TopBar badgeLabel="Concept prototype" />
      <BrutalToast
        message={toast?.message ?? null}
        tone={toast?.tone ?? 'neutral'}
        onDismiss={() => setToast(null)}
      />

      <main className="bd-page">
        <div className="bd-notice" role="note">
          <strong>Simulated payment</strong> — no real money is charged. Demo data only.
        </div>

        {error ? (
          <BrutalCard className="bd-stack">
            <p className="nb-eyebrow">Error</p>
            <p style={{ margin: 0, fontWeight: 700 }}>{error}</p>
            <BrutalButton variant="primary" onClick={() => void loadCartContext()}>
              Retry
            </BrutalButton>
          </BrutalCard>
        ) : loading ? (
          <div className="bd-stack">
            <BrutalSkeleton height={120} />
            <BrutalSkeleton height={160} />
          </div>
        ) : !dropWindow || lineItems.length === 0 ? (
          <BrutalCard variant="parchment" className="bd-stack">
            <p className="nb-eyebrow">Your cart is empty</p>
            <p className="nb-muted" style={{ margin: 0 }}>
              Add demo items from a drop window menu to join a hostel-gate batch.
            </p>
            <Link
              to={windowId ? `/menu?window=${windowId}` : '/menu'}
              className="nb-btn nb-btn--primary"
            >
              Browse Menu
            </Link>
          </BrutalCard>
        ) : (
          <>
            <BrutalCard className="bd-stack">
              <div className="bd-window-head">
                <div>
                  <div className="bd-window-time">
                    {gate?.name ?? 'Hostel Gate'} · {formatDropTimeIst(dropWindow.drop_at, nowMs)}
                  </div>
                  <div className="bd-window-meta">{countdown?.label ?? 'Closed'}</div>
                </div>
                <span className={`nb-pill ${isClosed ? '' : 'nb-pill--emerald'}`}>
                  {isClosed ? 'Closed' : 'Open'}
                </span>
              </div>
              <FeeMeter orderCount={stats?.order_count ?? 0} tiers={tiers} />
            </BrutalCard>

            {existingOrderId && (
              <BrutalCard variant="parchment" className="bd-stack">
                <p style={{ margin: 0, fontWeight: 700 }}>
                  You already have an active order in this window (limit: 1 per student).
                </p>
                <Link to={`/order/${existingOrderId}`} className="nb-btn nb-btn--pine">
                  View My Order
                </Link>
              </BrutalCard>
            )}

            <BrutalCard className="bd-stack">
              <p className="nb-eyebrow">Items (demo data)</p>
              {lineItems.map(({ item, qty }) => (
                <div key={item.id} className="bd-menu-row">
                  <div className="bd-menu-info">
                    <div className="bd-menu-name">{item.name}</div>
                    <div className="bd-menu-price">
                      {formatRupees(item.price_paise)} each ·{' '}
                      {formatRupees(item.price_paise * qty)}
                    </div>
                  </div>
                  <BrutalStepper
                    label=""
                    value={qty}
                    min={0}
                    max={20}
                    onChange={(next) => cart.setQuantity(dropWindow.id, item.id, next)}
                    decrementLabel={`Decrease ${item.name}`}
                    incrementLabel={`Increase ${item.name}`}
                  />
                </div>
              ))}
            </BrutalCard>

            <BrutalCard variant="parchment" className="bd-stack">
              <p className="nb-eyebrow">Bill summary</p>
              <div className="bd-summary-row">
                <span>Food total</span>
                <strong>{formatRupees(foodTotalPaise)}</strong>
              </div>
              <div className="bd-summary-row">
                <span>Current delivery fee</span>
                <strong>{formatRupees(feeInfo.currentFeePaise)}</strong>
              </div>
              <div className="bd-summary-row bd-summary-row--total">
                <span>Estimated total</span>
                <span>{formatRupees(estimatedTotalPaise)}</span>
              </div>
              <p className="nb-muted" style={{ margin: 0 }}>
                Final fee is set at lock and can only be {formatRupees(feeInfo.maxFeePaise)} or
                lower. Exact totals are verified by the database.
              </p>
            </BrutalCard>

            {isClosed ? (
              <BrutalButton variant="secondary" fullWidth disabled>
                Window closed
              </BrutalButton>
            ) : (
              <BrutalButton
                variant="primary"
                fullWidth
                className="nb-btn--hero"
                disabled={submitting || Boolean(existingOrderId)}
                onClick={() => void handleSimulatePayment()}
              >
                {submitting ? 'Placing order...' : `Simulate payment · ${formatRupees(estimatedTotalPaise)}`}
              </BrutalButton>
            )}
          </>
        )}
      </main>

      <BottomNav activeId="cart" />

      <NamePromptModal
        open={nameModalOpen}
        onClose={closeNameModal}
        title="Enter your name to place order"
      />
    </MobileShell>
  );
}
