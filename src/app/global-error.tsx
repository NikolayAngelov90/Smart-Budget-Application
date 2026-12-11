'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_LOCALE, type SupportedLocale } from '@/i18n/config';
import { GLOBAL_ERROR_TEXTS } from '@/i18n/globalErrorTexts';
import { localeFromCookieHeader } from '@/lib/auth/emailLocale';

/**
 * The root layout itself failed. This replaces it, so there is no theme, no
 * provider and no stylesheet here: plain HTML, with the language from the cookie.
 */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  const [locale, setLocale] = useState<SupportedLocale>(DEFAULT_LOCALE);
  useEffect(() => {
    console.error('The app failed to render:', error);
    setLocale(localeFromCookieHeader(document.cookie) ?? DEFAULT_LOCALE);
  }, [error]);
  const t = GLOBAL_ERROR_TEXTS[locale];

  return (
    <html lang={locale}>
      <head>
        <title>{t.title}</title>
      </head>
      <body
        style={{
          margin: 0,
          padding: '80px 24px',
          fontFamily: 'system-ui, sans-serif',
          textAlign: 'center',
          background: '#F6F5F2',
          color: '#1A1A1A',
        }}
      >
        <h1 style={{ fontSize: 24 }}>{t.title}</h1>
        <p>{t.body}</p>
        <p>
          <button type="button" onClick={reset} style={{ font: 'inherit', padding: '10px 20px' }}>
            {t.retry}
          </button>
        </p>
        <p>
          {/* A full page load on purpose: the client router may be what failed. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ color: '#0B5E4A' }}>
            {t.goHome}
          </a>
        </p>
      </body>
    </html>
  );
}
