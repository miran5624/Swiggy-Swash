import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BottomNav, BrutalCard, MobileShell, SectionHeaderBox, TopBar } from '../components/ui';

export interface PlaceholderPageProps {
  title: string;
  eyebrow: string;
  summary: string;
  navActiveId: string;
  children?: ReactNode;
}

const ALL_ROUTES = [
  { path: '/', label: 'Home' },
  { path: '/menu', label: 'Menu (demo data)' },
  { path: '/cart', label: 'Cart (simulated payment)' },
  { path: '/order/demo-001', label: 'Order status (/order/:id)' },
  { path: '/rider', label: 'Rider view' },
  { path: '/kitchen', label: 'Kitchen view' },
  { path: '/economics', label: 'Unit economics' },
];

export function PlaceholderPage({
  title,
  eyebrow,
  summary,
  navActiveId,
  children,
}: PlaceholderPageProps) {
  return (
    <MobileShell hasBottomNav>
      <TopBar badgeLabel="Concept prototype" />

      <main className="bd-page">
        <div className="bd-notice" role="note">
          Concept prototype · NIT Jamshedpur case competition · Demo data only · Payments are simulated
        </div>

        <SectionHeaderBox>{title}</SectionHeaderBox>

        <BrutalCard>
          <p className="nb-eyebrow">{eyebrow}</p>
          <p>{summary}</p>
          <div className="bd-chip-row">
            <span className="nb-chip">Placeholder</span>
            <span className="nb-chip">Demo data</span>
            <span className="nb-chip">Simulated payments</span>
          </div>
          {children}
        </BrutalCard>

        <BrutalCard variant="parchment">
          <h2>Prototype routes</h2>
          <ul className="bd-route-list">
            {ALL_ROUTES.map((route) => (
              <li key={route.path}>
                <Link to={route.path} className="bd-route-link">
                  <span>{route.label}</span>
                  <code>{route.path}</code>
                </Link>
              </li>
            ))}
          </ul>
        </BrutalCard>
      </main>

      <footer className="bd-footer-note">
        Swiggy Swash — Concept prototype. Not affiliated with any delivery platform.
      </footer>

      <BottomNav activeId={navActiveId} />
    </MobileShell>
  );
}
