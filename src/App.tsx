import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { BrutalCard, MobileShell, TopBar } from './components/ui';
import { AuthProvider } from './lib/auth';
import { CartProvider } from './lib/cart';
import { CartPage } from './pages/CartPage';
import { EconomicsPage } from './pages/EconomicsPage';
import { HomePage } from './pages/HomePage';
import { KitchenPage } from './pages/KitchenPage';
import { MenuPage } from './pages/MenuPage';
import { OrderPage } from './pages/OrderPage';
import { RiderPage } from './pages/RiderPage';

function NotFoundPage() {
  return (
    <MobileShell>
      <TopBar badgeLabel="Concept prototype" />
      <main className="bd-page">
        <BrutalCard>
          <h1>Page not found</h1>
          <p className="nb-muted">That route does not exist in this Swiggy Swash prototype.</p>
          <Link to="/" className="nb-btn nb-btn--primary">
            Back to Home
          </Link>
        </BrutalCard>
      </main>
    </MobileShell>
  );
}

export function AppRoutes() {
  return (
    <AuthProvider>
      <CartProvider>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/menu" element={<MenuPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/order/:id" element={<OrderPage />} />
          <Route path="/rider" element={<RiderPage />} />
          <Route path="/kitchen" element={<KitchenPage />} />
          <Route path="/economics" element={<EconomicsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </CartProvider>
    </AuthProvider>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
