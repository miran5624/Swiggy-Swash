// Adapted from Aashray (RaahatSetu) — MIT License. See THIRD_PARTY_NOTICES.md.
import { Link } from 'react-router-dom';
import {
  ActivityIcon,
  BoxTrackIcon,
  BuildingIcon,
  HomeIcon,
  MenuIcon,
  NavigationIcon,
} from './Icons';

export type BottomNavIcon =
  | 'home'
  | 'menu'
  | 'cart'
  | 'order'
  | 'rider'
  | 'kitchen'
  | 'economics';

export interface BottomNavItem {
  id: string;
  label: string;
  to?: string;
  onClick?: () => void;
  icon: BottomNavIcon;
}

export interface BottomNavProps {
  activeId: string;
  items?: BottomNavItem[];
  ariaLabel?: string;
}

const DEFAULT_ITEMS: BottomNavItem[] = [
  { id: 'home', label: 'Home', to: '/', icon: 'home' },
  { id: 'menu', label: 'Menu', to: '/menu', icon: 'menu' },
  { id: 'cart', label: 'Cart', to: '/cart', icon: 'cart' },
  { id: 'rider', label: 'Rider', to: '/rider', icon: 'rider' },
  { id: 'kitchen', label: 'Kitchen', to: '/kitchen', icon: 'kitchen' },
];

function renderIcon(icon: BottomNavIcon) {
  switch (icon) {
    case 'home':
      return <HomeIcon size={20} />;
    case 'menu':
      return <MenuIcon size={20} />;
    case 'cart':
    case 'order':
      return <BoxTrackIcon size={20} />;
    case 'rider':
      return <NavigationIcon size={20} />;
    case 'kitchen':
      return <BuildingIcon size={20} />;
    case 'economics':
      return <ActivityIcon size={20} />;
  }
}

export function BottomNav({
  activeId,
  items = DEFAULT_ITEMS,
  ariaLabel = 'Primary navigation',
}: BottomNavProps) {
  const gridClass = items.length >= 5 ? 'nb-bottomnav--5' : 'nb-bottomnav--4';

  return (
    <nav className={`nb-bottomnav ${gridClass}`} aria-label={ariaLabel}>
      {items.map((item) => {
        const isActive = item.id === activeId;
        const cls = `nb-navitem ${isActive ? 'nb-navitem--active' : ''}`;
        const content = (
          <>
            {renderIcon(item.icon)}
            <span>{item.label}</span>
          </>
        );
        if (item.onClick) {
          return (
            <button
              key={item.id}
              type="button"
              className={cls}
              onClick={item.onClick}
              aria-current={isActive ? 'page' : undefined}
            >
              {content}
            </button>
          );
        }
        return (
          <Link
            key={item.id}
            to={item.to ?? '/'}
            className={cls}
            aria-current={isActive ? 'page' : undefined}
          >
            {content}
          </Link>
        );
      })}
    </nav>
  );
}
