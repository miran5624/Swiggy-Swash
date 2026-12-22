// Adapted from Aashray (RaahatSetu) — MIT License. See THIRD_PARTY_NOTICES.md.
import type { ReactNode } from 'react';
import { OfflineBanner } from '../OfflineBanner';

export interface MobileShellProps {
  children: ReactNode;
  /** Render the solid orange accent background behind cream cards (Home-style frame). */
  accentBg?: boolean;
  /** Allow wider layout on desktop (e.g. economics or kitchen dashboard). */
  wide?: boolean;
  /** Extra padding at bottom when a fixed BottomNav is shown. */
  hasBottomNav?: boolean;
  className?: string;
}

export function MobileShell({
  children,
  accentBg = false,
  wide = false,
  hasBottomNav = false,
  className = '',
}: MobileShellProps) {
  const classes = [
    'nb-shell',
    accentBg ? 'nb-shell--accent' : '',
    wide ? 'nb-shell--wide' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <div className="nb-bg-layer" aria-hidden="true">
        <img src="/app%20bakcround.png" alt="" />
      </div>
      <OfflineBanner />
      <div
        className="nb-content"
        style={
          hasBottomNav ? { paddingBottom: 'calc(60px + env(safe-area-inset-bottom))' } : undefined
        }
      >
        {children}
      </div>
    </div>
  );
}
