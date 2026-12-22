import { useEffect, useState } from 'react';

/** Displays a clear high-contrast banner whenever the device loses network connectivity. */
export function OfflineBanner() {
  const [offline, setOffline] = useState(
    () => (typeof navigator !== 'undefined' ? !navigator.onLine : false),
  );

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div className="bd-offline-banner" role="status" aria-live="polite">
      You&apos;re offline — check your connection. Placing orders and live updates pause until
      you&apos;re back online.
    </div>
  );
}
