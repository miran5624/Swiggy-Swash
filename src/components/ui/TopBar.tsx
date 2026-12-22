// Adapted from Aashray (RaahatSetu) — MIT License. See THIRD_PARTY_NOTICES.md.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { MenuIcon } from './Icons';

export function SwiggySwashBrand() {
  return (
    <span className="nb-brand">
      <span className="nb-brand-badge" aria-hidden="true">
        SS
      </span>
      <span className="nb-brand-title">Swiggy Swash</span>
    </span>
  );
}

export interface TopBarProps {
  badgeLabel?: string;
  action?: ReactNode;
  onMenuClick?: () => void;
}

export function TopBar({
  badgeLabel = 'Concept prototype',
  action,
  onMenuClick,
}: TopBarProps) {
  return (
    <header className="nb-topbar">
      <Link to="/" aria-label="Swiggy Swash Home" className="nb-brand">
        <SwiggySwashBrand />
      </Link>

      <div className="nb-topbar-actions">
        {badgeLabel && <span className="nb-pill nb-pill--orange">{badgeLabel}</span>}
        {action}
        {onMenuClick && (
          <button
            type="button"
            aria-label="Menu"
            onClick={onMenuClick}
            className="nb-icon-btn"
          >
            <MenuIcon size={22} />
          </button>
        )}
      </div>
    </header>
  );
}
