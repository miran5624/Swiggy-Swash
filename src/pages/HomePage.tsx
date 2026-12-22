import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ActivityIcon,
  BottomNav,
  BottomSheet,
  BoxTrackIcon,
  BrutalButton,
  BrutalCard,
  BrutalInput,
  BrutalModal,
  BrutalSelect,
  BrutalSkeleton,
  BrutalStepper,
  BrutalTextarea,
  BrutalToast,
  MenuIcon,
  MobileShell,
  NavigationIcon,
  SectionHeaderBox,
  TopBar,
} from '../components/ui';

const PROTOTYPE_ROUTES = [
  { path: '/', label: 'UI Sample (Home)' },
  { path: '/menu', label: 'Menu (demo data)' },
  { path: '/cart', label: 'Cart (simulated payment)' },
  { path: '/order/demo-001', label: 'Order status (/order/:id)' },
  { path: '/rider', label: 'Rider view' },
  { path: '/kitchen', label: 'Kitchen view' },
  { path: '/economics', label: 'Unit economics' },
];

export function HomePage() {
  const [qty, setQty] = useState(2);
  const [gate, setGate] = useState('Hostel-J');
  const [orderLookup, setOrderLookup] = useState('BD-1042');
  const [modalOpen, setModalOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    tone: 'neutral' | 'success' | 'error';
  } | null>(null);
  const [pinDigits, setPinDigits] = useState<string[]>(['4', '8', '2', '9']);
  const pinRefs = useRef<(HTMLInputElement | null)[]>([]);

  function handlePinChange(index: number, raw: string) {
    const d = raw.replace(/\D/g, '').slice(-1);
    setPinDigits((prev) => {
      const next = [...prev];
      next[index] = d;
      return next;
    });
    if (d && index < 3) {
      pinRefs.current[index + 1]?.focus();
    }
  }

  function handlePinKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !pinDigits[index] && index > 0) {
      pinRefs.current[index - 1]?.focus();
    }
  }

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
          Concept prototype · UI component showcase · Demo data · Simulated payments
        </div>

        {/* Hero Card (Home.tsx pattern, orange accent) */}
        <BrutalCard className="bd-stack">
          <p className="nb-eyebrow">Hero Card · BrutalCard + BrutalButton</p>
          <BrutalButton
            variant="primary"
            fullWidth
            className="nb-btn--hero"
            onClick={() =>
              setToast({ message: 'Primary hero button pressed (demo)', tone: 'success' })
            }
          >
            Join Next Drop
          </BrutalButton>
          <p className="bd-hero-caption">
            8:30 PM • 9:45 PM • 11:00 PM IST · Locks 20 min before drop
          </p>
        </BrutalCard>

        {/* 2x2 Action Tile Grid (Home.tsx pattern) */}
        <div className="nb-tile-grid">
          <Link to="/menu" className="nb-tile">
            <MenuIcon size={28} />
            <span className="nb-tile-title">Menu</span>
            <span className="nb-tile-sub">Fake demo data</span>
          </Link>
          <Link to="/cart" className="nb-tile">
            <BoxTrackIcon size={28} />
            <span className="nb-tile-title">Cart</span>
            <span className="nb-tile-sub">Simulated payment</span>
          </Link>
          <Link to="/rider" className="nb-tile">
            <NavigationIcon size={28} />
            <span className="nb-tile-title">Rider</span>
            <span className="nb-tile-sub">PIN handoff view</span>
          </Link>
          <Link to="/economics" className="nb-tile">
            <ActivityIcon size={28} />
            <span className="nb-tile-title">Economics</span>
            <span className="nb-tile-sub">Pooled fee model</span>
          </Link>
        </div>

        <SectionHeaderBox>Batch Drop UI Kit</SectionHeaderBox>

        {/* Track.tsx-style inline lookup row */}
        <BrutalCard variant="parchment" className="bd-stack">
          <p className="nb-eyebrow">Inline Lookup Row (Track pattern)</p>
          <form
            className="nb-inline-row"
            onSubmit={(e) => {
              e.preventDefault();
              setToast({ message: `Lookup demo order: ${orderLookup}`, tone: 'neutral' });
            }}
          >
            <input
              type="text"
              aria-label="Order reference"
              value={orderLookup}
              onChange={(e) => setOrderLookup(e.target.value)}
              placeholder="BD-1042"
            />
            <BrutalButton type="submit" variant="primary">
              Track
            </BrutalButton>
          </form>
        </BrutalCard>

        {/* Card variants */}
        <BrutalCard variant="dashed">
          <p className="nb-eyebrow">Card Variants</p>
          <p className="nb-muted" style={{ margin: 0 }}>
            This card uses <code>variant=&quot;dashed&quot;</code>; above are{' '}
            <code>cream</code> (default) and <code>parchment</code>.
          </p>
        </BrutalCard>

        {/* Buttons */}
        <BrutalCard className="bd-stack">
          <p className="nb-eyebrow">BrutalButton Variants</p>
          <div className="bd-row-wrap">
            <BrutalButton variant="primary">Primary</BrutalButton>
            <BrutalButton variant="success">Success</BrutalButton>
            <BrutalButton variant="pine">Pine</BrutalButton>
            <BrutalButton variant="secondary">Secondary</BrutalButton>
            <BrutalButton variant="danger">Danger</BrutalButton>
            <BrutalButton variant="primary" disabled>
              Disabled
            </BrutalButton>
          </div>
        </BrutalCard>

        {/* Pills & Chips */}
        <BrutalCard variant="parchment" className="bd-stack">
          <p className="nb-eyebrow">Pills &amp; Chips</p>
          <div className="bd-chip-row">
            <span className="nb-pill">Default</span>
            <span className="nb-pill nb-pill--orange">Orange</span>
            <span className="nb-pill nb-pill--emerald">Open</span>
            <span className="nb-pill nb-pill--sand">Locks soon</span>
            <span className="nb-pill nb-pill--pine">Delivered</span>
          </div>
          <div className="bd-chip-row">
            <span className="nb-chip">Demo data</span>
            <span className="nb-chip">Simulated payments</span>
            <span className="nb-chip">4+ orders · ₹45</span>
          </div>
        </BrutalCard>

        {/* Form Primitives */}
        <BrutalCard className="bd-stack">
          <p className="nb-eyebrow">Inputs, Select, Textarea &amp; Stepper</p>
          <BrutalInput label="Student name" placeholder="e.g. Aarav Kumar" />
          <BrutalInput
            label="Input with error"
            defaultValue="invalid"
            error="Example validation message"
          />
          <BrutalSelect label="Hostel gate" value={gate} onChange={(e) => setGate(e.target.value)}>
            <option value="Hostel-J">Hostel-J</option>
            <option value="Hostel-I">Hostel-I</option>
            <option value="Main Gate">Main Gate</option>
          </BrutalSelect>
          <BrutalTextarea label="Gate note" rows={2} placeholder="Near guard post" />
          <BrutalStepper
            label="Quantity"
            value={qty}
            min={1}
            max={10}
            onChange={setQty}
            decrementLabel="Decrease quantity"
            incrementLabel="Increase quantity"
          />
        </BrutalCard>

        {/* Overlays, Toast & Skeleton */}
        <BrutalCard variant="parchment" className="bd-stack">
          <p className="nb-eyebrow">Overlays, Toast &amp; Skeleton</p>
          <div className="bd-row-wrap">
            <BrutalButton variant="primary" onClick={() => setModalOpen(true)}>
              Open PIN Modal
            </BrutalButton>
            <BrutalButton variant="secondary" onClick={() => setSheetOpen(true)}>
              Open Bottom Sheet
            </BrutalButton>
            <BrutalButton
              variant="success"
              onClick={() => setToast({ message: 'Saved! (demo toast)', tone: 'success' })}
            >
              Success Toast
            </BrutalButton>
            <BrutalButton
              variant="danger"
              onClick={() => setToast({ message: 'Error example (demo toast)', tone: 'error' })}
            >
              Error Toast
            </BrutalButton>
          </div>
          <BrutalSkeleton height={44} />
        </BrutalCard>
      </main>

      <footer className="bd-footer-note">
        Batch Drop — Concept prototype · Demo data · Adapted UI (MIT)
      </footer>

      <BottomNav activeId="home" />

      {/* BrutalModal with Track.tsx-style 4-digit PIN boxes */}
      <BrutalModal open={modalOpen} onClose={() => setModalOpen(false)} badge="Demo PIN" title="Verify Drop PIN">
        <p className="nb-muted" style={{ margin: 0 }}>
          Sample 4-digit PIN input style adapted from the reference verification modal.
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
              maxLength={1}
              className="nb-pin-box"
              aria-label={`PIN digit ${i + 1}`}
              value={digit}
              onChange={(e) => handlePinChange(i, e.target.value)}
              onKeyDown={(e) => handlePinKeyDown(i, e)}
            />
          ))}
        </div>
        <BrutalButton
          variant="primary"
          fullWidth
          onClick={() => {
            setModalOpen(false);
            setToast({ message: `Demo PIN submitted: ${pinDigits.join('')}`, tone: 'success' });
          }}
        >
          Confirm (Demo)
        </BrutalButton>
      </BrutalModal>

      {/* BottomSheet with all prototype routes */}
      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Prototype routes">
        <ul className="bd-route-list">
          {PROTOTYPE_ROUTES.map((route) => (
            <li key={route.path}>
              <Link
                to={route.path}
                className="bd-route-link"
                onClick={() => setSheetOpen(false)}
              >
                <span>{route.label}</span>
                <code>{route.path}</code>
              </Link>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </MobileShell>
  );
}
