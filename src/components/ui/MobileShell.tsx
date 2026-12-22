// Adapted from Aashray (RaahatSetu) — MIT License. See THIRD_PARTY_NOTICES.md.
import type { ReactNode } from 'react';

export interface MobileShellProps {
  children: ReactNode;
  /** Allow wider layout on desktop (e.g. economics or kitchen dashboard). */
  wide?: boolean;
  /** Extra padding at bottom when a fixed BottomNav is shown. */
  hasBottomNav?: boolean;
  className?: string;
}

export function MobileShell({
  children,
  wide = false,
  hasBottomNav = false,
  className = '',
}: MobileShellProps) {
  const classes = ['nb-shell', wide ? 'nb-shell--wide' : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      <div
        className="nb-content"
        style={hasBottomNav ? { paddingBottom: 'calc(76px + env(safe-area-inset-bottom))' } : undefined}
      >
        {children}
      </div>
    </div>
  );
}
