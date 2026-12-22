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

describe('Batch Drop routes', () => {
  it('renders student Home screen on / with concept prototype & fee cap labels', () => {
    const html = renderRoute('/');
    expect(html).toContain('Batch Drop');
    expect(html).toContain('Concept prototype');
    expect(html).toContain('Demo data');
    expect(html).toContain('simulated');
    expect(html).toContain('Final fee is set at lock');
    expect(html).toContain('nb-topbar');
    expect(html).toContain('nb-bottomnav');
  });

  it('renders student Menu screen on /menu with demo data notice', () => {
    const html = renderRoute('/menu');
    expect(html).toContain('Concept prototype');
    expect(html).toContain('demo data');
  });

  it('renders student Cart screen on /cart with simulated payment notice', () => {
    const html = renderRoute('/cart');
    expect(html).toContain('Concept prototype');
    expect(html).toContain('Simulated payment');
  });

  it('renders student Order screen on /order/:id', () => {
    const html = renderRoute('/order/abc-123');
    expect(html).toContain('Concept prototype');
    expect(html).toContain('nb-shell--accent');
  });

  it.each([
    { path: '/rider', expected: 'Rider' },
    { path: '/kitchen', expected: 'Kitchen' },
    { path: '/economics', expected: 'Economics' },
  ])('renders $path placeholder with concept prototype label', ({ path, expected }) => {
    const html = renderRoute(path);
    expect(html).toContain(expected);
    expect(html).toContain('Concept prototype');
    expect(html).toContain('Demo data');
    expect(html).toContain('Simulated payments');
  });

  it('renders fallback for unknown routes', () => {
    const html = renderRoute('/does-not-exist');
    expect(html).toContain('Page not found');
    expect(html).toContain('Concept prototype');
  });
});
