import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../src/App';

function renderRoute(path: string): string {
  return renderToStaticMarkup(
    <StaticRouter location={path}>
      <AppRoutes />
    </StaticRouter>,
  );
}

describe('Batch Drop placeholder routes', () => {
  const routes = [
    { path: '/', expected: 'Batch Drop' },
    { path: '/menu', expected: 'Menu' },
    { path: '/cart', expected: 'Cart' },
    { path: '/order/abc-123', expected: 'Order abc-123' },
    { path: '/rider', expected: 'Rider' },
    { path: '/kitchen', expected: 'Kitchen' },
    { path: '/economics', expected: 'Economics' },
  ];

  for (const { path, expected } of routes) {
    it(`renders ${path} with concept prototype label`, () => {
      const html = renderRoute(path);
      expect(html).toContain(expected);
      expect(html).toContain('Concept prototype');
      expect(html).toContain('Demo data');
      expect(html).toContain('Simulated payments');
    });
  }

  it('renders fallback for unknown routes', () => {
    const html = renderRoute('/does-not-exist');
    expect(html).toContain('Page not found');
    expect(html).toContain('Concept prototype');
  });

  it('renders the UI component sample screen on /', () => {
    const html = renderRoute('/');
    for (const token of [
      'nb-shell--accent',
      'nb-topbar',
      'nb-bottomnav',
      'nb-card',
      'nb-card--parchment',
      'nb-card--dashed',
      'nb-btn--primary',
      'nb-btn--success',
      'nb-btn--pine',
      'nb-btn--secondary',
      'nb-btn--danger',
      'nb-pill--orange',
      'nb-chip',
      'nb-section-header',
      'nb-tile-grid',
      'nb-inline-row',
      'nb-stepper',
      'nb-skeleton',
    ]) {
      expect(html).toContain(token);
    }
  });
});
