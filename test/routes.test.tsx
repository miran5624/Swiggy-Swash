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
});
