import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiUrl } from '../config/env';

const BACKOFF_DELAYS_MS = [3000, 5000, 8000, 12000, 15000, 15000];

export function ServerWakeBanner() {
  const [showWakingBanner, setShowWakingBanner] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    let retryTimer: number | undefined;

    const slowTimer = window.setTimeout(() => {
      if (!cancelled) {
        setShowWakingBanner(true);
      }
    }, 4000);

    const pingHealth = async () => {
      try {
        const controller = new AbortController();
        const reqTimeout = window.setTimeout(() => controller.abort(), 8000);
        const res = await fetch(apiUrl('/api/health'), {
          method: 'GET',
          signal: controller.signal,
        });
        window.clearTimeout(reqTimeout);

        if (res.ok) {
          window.clearTimeout(slowTimer);
          if (!cancelled) {
            setShowWakingBanner(false);
          }
          return;
        }
      } catch {
        // Cold start or transient network error — keep retrying silently with backoff
      }

      if (cancelled) return;
      if (attempt < BACKOFF_DELAYS_MS.length) {
        const delay = BACKOFF_DELAYS_MS[attempt];
        attempt += 1;
        retryTimer = window.setTimeout(() => {
          void pingHealth();
        }, delay);
      } else {
        setShowWakingBanner(false);
      }
    };

    void pingHealth();

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
      }
    };
  }, []);

  if (!showWakingBanner) return null;

  return (
    <div className="sticky top-0 z-40 w-full bg-[#1F7A7A] text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 shadow-sm">
      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
      <span>Waking up the server... this can take up to a minute on first open.</span>
    </div>
  );
}
