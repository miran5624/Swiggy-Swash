import { useParams } from 'react-router-dom';
import { PlaceholderPage } from './PlaceholderPage';

export function OrderPage() {
  const { id } = useParams();
  return (
    <PlaceholderPage
      title={`Order ${id ?? ''}`.trim()}
      eyebrow="Order tracking · Demo data"
      summary={`Placeholder tracking screen for order ID "${id ?? 'unknown'}".`}
      navActiveId="cart"
    />
  );
}
