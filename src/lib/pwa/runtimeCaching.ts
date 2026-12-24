/**
 * The service worker's runtime caching (next-pwa, next.config.ts), in its own module so a test can
 * check it (src/lib/pwa/__tests__/runtimeCaching.test.ts).
 *
 * 2026-12-24 (Niki: "does it cache any /api answers or signed-in HTML pages?"): it did. /api GET
 * answers went into "api-cache" (5 minutes, served when the network was slow or gone), and the
 * catch-all cached every other request for a day, the auth service's cross-site answers about the
 * signed-in person included. Now /api is network-only, and the catch-all takes same-site pages and
 * assets only. Signed-in pages are client-rendered shells (no server component reads a person's
 * data), so caching them for offline use holds no figures. The caches that held answers are
 * deleted on activation (worker/index.ts) and with the saved cache (clearServiceWorkerCaches).
 *
 * The functions are serialised into public/sw.js by workbox: they must not use anything outside
 * their own parameters.
 */

import type { RuntimeCachingEntry } from 'next-pwa';

export const runtimeCaching: RuntimeCachingEntry[] = [
  // FIRST: workbox uses the first matching rule, and an /api URL can end in an asset extension
  // (`/api/x?f=a.png`), which a later asset rule would cache for a day (review A1).
  // A person's answers are never cached by the service worker: offline, the app shows the
  // figures saved for the signed-in person (SWR's cache, checked against its owner). A cached
  // answer would be served to whoever uses the browser next when the network is slow or gone.
  {
    urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
    handler: 'NetworkOnly',
    // Required even when empty: next-pwa's `fallbacks` writes options.precacheFallback onto
    // every rule, and the build fails on a rule without options.
    options: {},
  },
  {
    urlPattern: /^https:\/\/fonts\.(?:gstatic|googleapis)\.com\/.*/i,
    handler: 'CacheFirst',
    options: {
      cacheName: 'google-fonts',
      expiration: {
        maxEntries: 4,
        maxAgeSeconds: 365 * 24 * 60 * 60, // 1 year
      },
    },
  },
  {
    urlPattern: /\.(?:eot|otf|ttc|ttf|woff|woff2|font.css)$/i,
    handler: 'CacheFirst',
    options: {
      cacheName: 'static-font-assets',
      expiration: {
        maxEntries: 4,
        maxAgeSeconds: 7 * 24 * 60 * 60, // 1 week
      },
    },
  },
  {
    urlPattern: /\.(?:jpg|jpeg|gif|png|svg|ico|webp)$/i,
    handler: 'CacheFirst',
    options: {
      cacheName: 'static-image-assets',
      expiration: {
        maxEntries: 64,
        maxAgeSeconds: 24 * 60 * 60, // 1 day
      },
    },
  },
  {
    urlPattern: /\/_next\/image\?url=.+$/i,
    handler: 'CacheFirst',
    options: {
      cacheName: 'next-image',
      expiration: {
        maxEntries: 64,
        maxAgeSeconds: 24 * 60 * 60, // 1 day
      },
    },
  },
  {
    urlPattern: /\.(?:mp3|wav|ogg)$/i,
    handler: 'CacheFirst',
    options: {
      rangeRequests: true,
      cacheName: 'static-audio-assets',
      expiration: {
        maxEntries: 32,
        maxAgeSeconds: 24 * 60 * 60, // 1 day
      },
    },
  },
  {
    urlPattern: /\.(?:mp4)$/i,
    handler: 'CacheFirst',
    options: {
      rangeRequests: true,
      cacheName: 'static-video-assets',
      expiration: {
        maxEntries: 32,
        maxAgeSeconds: 24 * 60 * 60, // 1 day
      },
    },
  },
  {
    urlPattern: /\.(?:js)$/i,
    handler: 'CacheFirst',
    options: {
      cacheName: 'static-js-assets',
      expiration: {
        maxEntries: 32,
        maxAgeSeconds: 24 * 60 * 60, // 1 day
      },
    },
  },
  {
    urlPattern: /\.(?:css|less)$/i,
    handler: 'CacheFirst',
    options: {
      cacheName: 'static-style-assets',
      expiration: {
        maxEntries: 32,
        maxAgeSeconds: 24 * 60 * 60, // 1 day
      },
    },
  },
  {
    urlPattern: /\/_next\/data\/.+\/.+\.json$/i,
    handler: 'CacheFirst',
    options: {
      cacheName: 'next-data',
      expiration: {
        maxEntries: 32,
        maxAgeSeconds: 24 * 60 * 60, // 1 day
      },
    },
  },
  // Pages and their data for offline use: same-site only (never the auth service's answers,
  // which carry the signed-in person), and never /api or /auth.
  {
    urlPattern: ({ url, sameOrigin }) =>
      sameOrigin &&
      !url.pathname.startsWith('/api/') &&
      !url.pathname.startsWith('/auth/') &&
      // one-time codes and invite tokens never become cache keys (review A11)
      !url.searchParams.has('code') &&
      !url.searchParams.has('token'),
    handler: 'NetworkFirst',
    options: {
      cacheName: 'others',
      expiration: {
        maxEntries: 32,
        maxAgeSeconds: 24 * 60 * 60, // 1 day
      },
      networkTimeoutSeconds: 10,
    },
  },
];
