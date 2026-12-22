import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FeeMeter } from '../components/FeeMeter';
import {
  BottomNav,
  BrutalButton,
  BrutalCard,
  BrutalSkeleton,
  BrutalStepper,
  MobileShell,
  TopBar,
} from '../components/ui';
import { useAuth } from '../lib/auth';
import { useCart } from '../lib/cart';
import { formatCountdown, formatDropTimeIst, formatRupees } from '../lib/format';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { DropWindow, FeeTier, Gate, MenuItem, Restaurant } from '../lib/types';
import { useWindowStats } from '../lib/useWindowStats';

export function MenuPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { session } = useAuth();
  const cart = useCart();

  const [dropWindow, setDropWindow] = useState<DropWindow | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const [tiers, setTiers] = useState<FeeTier[]>([]);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState<string | null>(
    isSupabaseConfigured
      ? null
      : 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.',
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const requestedWindowId = searchParams.get('window') ?? cart.windowId ?? '';

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadMenu = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    let winRow: DropWindow | null = null;
    if (requestedWindowId) {
      const { data, error: winErr } = await supabase
        .from('drop_windows')
        .select('id, gate_id, cluster, drop_at, lock_at, status')
        .eq('id', requestedWindowId)
        .maybeSingle();
      if (winErr) {
        setError(winErr.message);
        setLoading(false);
        return;
      }
      winRow = data as DropWindow | null;
    }

    if (!winRow) {
      // Pick the earliest open upcoming window as a friendly default
      const { data, error: fallbackErr } = await supabase
        .from('drop_windows')
        .select('id, gate_id, cluster, drop_at, lock_at, status')
        .eq('status', 'open')
        .gt('lock_at', new Date().toISOString())
        .order('drop_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (fallbackErr) {
        setError(fallbackErr.message);
        setLoading(false);
        return;
      }
      winRow = data as DropWindow | null;
      if (winRow) {
        const next = new URLSearchParams(searchParams);
        next.set('window', winRow.id);
        setSearchParams(next, { replace: true });
      }
    }

    if (!winRow) {
      setDropWindow(null);
      setRestaurants([]);
      setItems([]);
      setLoading(false);
      return;
    }

    setDropWindow(winRow);

    const [gateRes, tiersRes, restRes] = await Promise.all([
      supabase.from('gates').select('id, name').eq('id', winRow.gate_id).maybeSingle(),
      supabase.from('fee_tiers').select('id, min_orders, fee_paise').order('min_orders'),
      supabase
        .from('restaurants')
        .select('id, name, cluster, is_demo')
        .eq('cluster', winRow.cluster)
        .order('name'),
    ]);

    if (gateRes.error || tiersRes.error || restRes.error) {
      setError(
        gateRes.error?.message ?? tiersRes.error?.message ?? restRes.error?.message ?? 'Failed to load menu.',
      );
      setLoading(false);
      return;
    }

    const loadedRestaurants = (restRes.data ?? []) as Restaurant[];
    setGate((gateRes.data as Gate | null) ?? null);
    setTiers((tiersRes.data ?? []) as FeeTier[]);
    setRestaurants(loadedRestaurants);

    if (loadedRestaurants.length === 0) {
      setItems([]);
      setLoading(false);
      return;
    }

    const { data: itemRows, error: itemErr } = await supabase
      .from('menu_items')
      .select('id, restaurant_id, name, price_paise, prep_minutes, is_available')
      .in(
        'restaurant_id',
        loadedRestaurants.map((r) => r.id),
      )
      .eq('is_available', true)
      .order('price_paise', { ascending: true });

    if (itemErr) {
      setError(itemErr.message);
      setLoading(false);
      return;
    }

    setItems((itemRows ?? []) as MenuItem[]);
    setLoading(false);
  }, [requestedWindowId, searchParams, setSearchParams]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  const activeWindowIds = useMemo(() => (dropWindow ? [dropWindow.id] : []), [dropWindow]);
  const { statsByWindow } = useWindowStats(activeWindowIds, Boolean(session?.user));
  const stats = dropWindow ? statsByWindow[dropWindow.id] : undefined;

  const countdown = dropWindow ? formatCountdown(dropWindow.lock_at, nowMs) : null;
  const effectiveStatus = stats?.status ?? dropWindow?.status ?? 'open';
  const isClosed = !dropWindow || effectiveStatus !== 'open' || Boolean(countdown?.isClosed);

  const itemsById = useMemo(() => {
    const map: Record<string, MenuItem> = {};
    for (const item of items) map[item.id] = item;
    return map;
  }, [items]);

  const cartItemCount = useMemo(() => {
    if (!dropWindow || cart.windowId !== dropWindow.id) return 0;
    return Object.values(cart.items).reduce((sum, q) => sum + q, 0);
  }, [cart.items, cart.windowId, dropWindow]);

  const foodTotalPaise = useMemo(() => {
    if (!dropWindow || cart.windowId !== dropWindow.id) return 0;
    return Object.entries(cart.items).reduce((sum, [id, q]) => {
      const item = itemsById[id];
      return sum + (item ? item.price_paise * q : 0);
    }, 0);
  }, [cart.items, cart.windowId, dropWindow, itemsById]);

  return (
    <MobileShell hasBottomNav>
      <TopBar badgeLabel="Concept prototype" />

      <main className="bd-page" style={cartItemCount > 0 ? { paddingBottom: 80 } : undefined}>
        <div className="bd-notice" role="note">
          All restaurants and menu items are fake <strong>demo data</strong>.
        </div>

        {error ? (
          <BrutalCard className="bd-stack">
            <p className="nb-eyebrow">Could not load menu</p>
            <p style={{ margin: 0, fontWeight: 700 }}>{error}</p>
            <BrutalButton variant="primary" onClick={() => void loadMenu()}>
              Retry
            </BrutalButton>
          </BrutalCard>
        ) : loading ? (
          <div className="bd-stack">
            <BrutalSkeleton height={110} />
            <BrutalSkeleton height={160} />
            <BrutalSkeleton height={160} />
          </div>
        ) : !dropWindow ? (
          <BrutalCard variant="parchment" className="bd-stack">
            <p className="nb-eyebrow">No open drop window</p>
            <p className="nb-muted" style={{ margin: 0 }}>
              Pick an upcoming drop window from Home to browse this cluster&apos;s menu.
            </p>
            <Link to="/" className="nb-btn nb-btn--primary">
              Back to Home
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
                  <div className="bd-window-meta">
                    Cluster: {dropWindow.cluster} · {countdown?.label ?? 'Closed'}
                  </div>
                </div>
                <span className={`nb-pill ${isClosed ? '' : 'nb-pill--emerald'}`}>
                  {isClosed ? 'Closed' : 'Open'}
                </span>
              </div>

              {session?.user && (
                <FeeMeter orderCount={stats?.order_count ?? 0} tiers={tiers} compact />
              )}

              {isClosed && (
                <div className="bd-notice" style={{ background: 'var(--surface-parchment)' }}>
                  This drop window is closed. Go back to Home to pick an open slot.
                </div>
              )}
            </BrutalCard>

            {restaurants.length === 0 || items.length === 0 ? (
              <BrutalCard variant="parchment">
                <p className="nb-muted" style={{ margin: 0 }}>
                  No available menu items in this cluster right now.
                </p>
              </BrutalCard>
            ) : (
              restaurants.map((rest) => {
                const restItems = items.filter((i) => i.restaurant_id === rest.id);
                if (restItems.length === 0) return null;
                return (
                  <BrutalCard key={rest.id} className="bd-stack">
                    <div className="bd-status-bar">
                      <h2 style={{ margin: 0 }}>{rest.name}</h2>
                      <span className="nb-chip">Demo data</span>
                    </div>

                    <div>
                      {restItems.map((item) => {
                        const qty =
                          cart.windowId === dropWindow.id ? (cart.items[item.id] ?? 0) : 0;
                        return (
                          <div key={item.id} className="bd-menu-row">
                            <div className="bd-menu-info">
                              <div className="bd-menu-name">{item.name}</div>
                              <div className="bd-menu-price">
                                {formatRupees(item.price_paise)} · {item.prep_minutes} min prep
                              </div>
                            </div>

                            {qty > 0 ? (
                              <BrutalStepper
                                label=""
                                value={qty}
                                min={0}
                                max={20}
                                onChange={(next) => cart.setQuantity(dropWindow.id, item.id, next)}
                                decrementLabel={`Remove one ${item.name}`}
                                incrementLabel={`Add one ${item.name}`}
                              />
                            ) : (
                              <BrutalButton
                                variant="primary"
                                disabled={isClosed}
                                onClick={() => cart.setQuantity(dropWindow.id, item.id, 1)}
                                style={{ minHeight: 40, padding: '8px 14px' }}
                              >
                                Add
                              </BrutalButton>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </BrutalCard>
                );
              })
            )}
          </>
        )}
      </main>

      {dropWindow && cartItemCount > 0 && (
        <div className="bd-sticky-bar">
          <div>
            <div style={{ fontSize: 13, fontWeight: 800 }}>
              {cartItemCount} {cartItemCount === 1 ? 'item' : 'items'} · {formatRupees(foodTotalPaise)}
            </div>
            <div style={{ fontSize: 11, opacity: 0.85 }}>+ pooled fee at lock</div>
          </div>
          <Link
            to={`/cart?window=${dropWindow.id}`}
            className="nb-btn nb-btn--primary"
            style={{ minHeight: 40, padding: '8px 14px' }}
          >
            View Cart
          </Link>
        </div>
      )}

      <BottomNav activeId="menu" />
    </MobileShell>
  );
}
