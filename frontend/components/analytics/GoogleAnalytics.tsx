'use client';

import React, { useEffect, useRef, Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { GA_MEASUREMENT_ID, pageview, updateConsent } from '@/lib/analytics/gtag';

/**
 * Tracks route changes in Next.js App Router client-side navigation.
 * Uses Suspense boundary to prevent de-opting the entire root layout into dynamic rendering.
 */
function GoogleAnalyticsNavigation() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isInitialMount = useRef(true);
  const lastTrackedUrl = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname) return;
    const search = searchParams?.toString();
    const currentUrl = search ? `${pathname}?${search}` : pathname;

    // The initial hard pageview is handled by the primary Google tag initialization.
    // Skip initial mount so we never dispatch a duplicate pageview event on initial load.
    if (isInitialMount.current) {
      isInitialMount.current = false;
      lastTrackedUrl.current = currentUrl;
      return;
    }

    // Prevent duplicate pageview calls on re-renders for the same path
    if (lastTrackedUrl.current === currentUrl) return;
    lastTrackedUrl.current = currentUrl;

    pageview(currentUrl, document.title);
  }, [pathname, searchParams]);

  // Sync with cookie consent preferences
  useEffect(() => {
    try {
      const stored =
        localStorage.getItem('kavach_cookie_consent_v1') ||
        localStorage.getItem('seculayer_cookie_consent_v1');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.analytics === false) {
          updateConsent(false);
        } else if (parsed && parsed.analytics === true) {
          updateConsent(true);
        }
      }
    } catch {
      // LocalStorage restricted
    }

    const handleConsentChanged = (e: any) => {
      const granted = !!e.detail?.analytics;
      updateConsent(granted);
    };

    window.addEventListener('cookie_consent_changed', handleConsentChanged);
    return () => {
      window.removeEventListener('cookie_consent_changed', handleConsentChanged);
    };
  }, []);

  return null;
}

/**
 * GoogleAnalytics — Enterprise GA4 Provider for Kavach
 * Measurement ID: G-FKNM7K5XNC
 * Loads gtag.js asynchronously after interactive to protect page performance and CWV.
 */
export function GoogleAnalytics() {
  useEffect(() => {
    if (!GA_MEASUREMENT_ID || typeof window === 'undefined') return;
    if ((window as any).__kavach_ga_loaded) return;

    const w = window as any;
    w.dataLayer = w.dataLayer || [];
    w.gtag =
      w.gtag ||
      function gtag() {
        // eslint-disable-next-line prefer-rest-params
        w.dataLayer.push(arguments);
      };

    w.gtag('js', new Date());
    try {
      const consentRaw =
        localStorage.getItem('kavach_cookie_consent_v1') ||
        localStorage.getItem('seculayer_cookie_consent_v1');
      let consentAnalytics = 'granted';
      if (consentRaw) {
        const parsed = JSON.parse(consentRaw);
        if (parsed && parsed.analytics === false) {
          consentAnalytics = 'denied';
        }
      }
      w.gtag('consent', 'default', {
        analytics_storage: consentAnalytics,
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      });
    } catch {
      w.gtag('consent', 'default', {
        analytics_storage: 'granted',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      });
    }

    w.gtag('config', GA_MEASUREMENT_ID, {
      send_page_view: false,
    });

    const loadScript = () => {
      if (w.__kavach_ga_loaded || document.getElementById('kavach-ga-gtag')) return;
      w.__kavach_ga_loaded = true;
      const script = document.createElement('script');
      script.id = 'kavach-ga-gtag';
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
      document.head.appendChild(script);
    };

    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    const onInteract = () => {
      loadScript();
      cleanup();
    };

    let timerId: number | null = window.setTimeout(() => {
      loadScript();
      cleanup();
    }, 5200);

    const cleanup = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      events.forEach((evt) => window.removeEventListener(evt, onInteract));
    };

    events.forEach((evt) => window.addEventListener(evt, onInteract, { once: true, passive: true }));
    return cleanup;
  }, []);

  if (!GA_MEASUREMENT_ID) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <GoogleAnalyticsNavigation />
    </Suspense>
  );
}

