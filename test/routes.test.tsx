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

describe('Swiggy Swash routes', () => {
  it('renders student Home screen on / with concept prototype & fee cap labels', () => {
    const html = renderRoute('/');
    expect(html).toContain('Swiggy Swash');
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

  it('renders /rider gated screen', () => {
    const html = renderRoute('/rider');
    expect(html).toContain('Rider');
    expect(html).toContain('Concept prototype');
    expect(html).toContain('PINs are never shown');
  });

  it('renders /kitchen gated screen', () => {
    const html = renderRoute('/kitchen');
    expect(html).toContain('Kitchen');
    expect(html).toContain('Concept prototype');
    expect(html).toContain('Delivery PINs are never shown');
  });

  it('renders /economics Judge mode screen with assumption labels', () => {
    const html = renderRoute('/economics');
    expect(html).toContain('Judge mode');
    expect(html).toContain('Concept prototype');
    expect(html).toContain('NOT Swiggy data');
    expect(html).toContain('Standard delivery');
    expect(html).toContain('Swiggy Swash');
    expect(html).toContain('Break-even batch size');
  });

  it('renders fallback for unknown routes', () => {
    const html = renderRoute('/does-not-exist');
    expect(html).toContain('Page not found');
    expect(html).toContain('Concept prototype');
  });
});
