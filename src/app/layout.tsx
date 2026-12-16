import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages, getTranslations } from 'next-intl/server';
import localFont from 'next/font/local';
import { Providers } from './providers';
import './globals.css';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { Analytics } from '@vercel/analytics/next';
import { APP_SHORT_NAME } from '@/lib/pwa/appName';
import { ServiceWorkerRegistrar } from '@/components/pwa/ServiceWorkerRegistrar';

/**
 * Quiet Ledger type system (redesign).
 * Space Grotesk — the "display" voice: headings and, above all, financial
 * amounts. It has confident, precise, tabular-friendly figures that make money
 * read like something you can trust. (Latin only; Cyrillic headings fall back to
 * Onest via the font stack in the Chakra theme — numerals are locale-neutral.)
 * Onest — the calm, highly legible UI/body face; ships Latin + Cyrillic so the
 * Bulgarian locale stays first-class.
 *
 * SELF-HOSTED, and that is load-bearing rather than a preference. These came
 * from `next/font/google`, which fetches ~14 woff2 files from fonts.gstatic.com
 * DURING `next build` — so a Google Fonts hiccup failed the deploy outright
 * ("Failed to fetch `Onest` from Google Fonts"). Fonts were the only network
 * access on the build path. Do not reintroduce `next/font/google`; there is a
 * guard test for it. See src/fonts/README.md.
 *
 * One variable file per family replaces the fourteen static subsets, so the
 * weight ranges below are axis ranges, not a fixed list.
 */
const spaceGrotesk = localFont({
  src: '../fonts/SpaceGrotesk-Variable.woff2',
  weight: '300 700', // upstream wght axis; covers the 400-700 actually used
  style: 'normal',
  variable: '--font-space-grotesk',
  display: 'swap',
  fallback: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
});

const onest = localFont({
  src: '../fonts/Onest-Variable.woff2',
  weight: '100 900', // upstream wght axis; covers the 400-800 actually used
  style: 'normal',
  variable: '--font-onest',
  display: 'swap',
  fallback: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Pinch-zoom intentionally allowed (WCAG 1.4.4 resize) — Story UX-1.
  viewportFit: 'cover',
  // Quiet Ledger: the browser chrome matches the canvas (was bank-blue). Two
  // entries so the mobile chrome follows the active mode instead of staying
  // warm-paper bright behind a dark UI (theme `canvas` light / `canvas._dark`).
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F6F5F2' },
    { media: '(prefers-color-scheme: dark)', color: '#111008' },
  ],
};

/** In the reader's language (the NEXT_LOCALE cookie), like everything on the page. */
export async function generateMetadata(): Promise<Metadata> {
  const [locale, tCommon, tAuth] = await Promise.all([
    getLocale(),
    getTranslations('common'),
    getTranslations('auth'),
  ]);
  return {
    // A section's own title ("Табло") becomes "Табло | Smart Budget".
    title: { default: tCommon('appName'), template: `%s | ${APP_SHORT_NAME}` },
    description: tAuth('landingTagline'),
    // One manifest per language: the browser requests it without cookies, so the
    // language has to be in the address. See src/lib/pwa/manifest.ts.
    manifest: `/manifest/${locale}`,
    appleWebApp: {
      capable: true,
      statusBarStyle: 'black-translucent',
      title: APP_SHORT_NAME,
    },
    formatDetection: {
      telephone: false,
    },
    icons: {
      icon: '/icon-192x192.png',
      apple: '/icon-192x192.png',
    },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();

  return (
    <html
      lang={locale}
      className={`${spaceGrotesk.variable} ${onest.variable}`}
      // The appearance script stamps data-theme/color-scheme before hydration,
      // which the server did not render.
      suppressHydrationWarning
    >
      <head>
        {/*
          Story 16.5 — appearance, applied BEFORE hydration.

          Reads our `smart-budget-appearance` preference (light | dark | system),
          resolves `system` against the OS, then (a) stamps `data-theme` on <html>
          so globals.css paints the right canvas in the very first paint, and
          (b) mirrors the resolved value into Chakra's own storage key so Chakra
          initialises in agreement instead of flashing light then correcting.

          Its catches live in a STRING, out of the no-silent-catch lint rule's
          reach; each carries a swallow-ok reason by hand (no logger exists before
          hydration), and src/app/__tests__/layout-inline-script-catches.test.ts
          fails if a catch in it loses one.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){
var p='system';
try{var v=localStorage.getItem('smart-budget-appearance');if(v==='light'||v==='dark'||v==='system'){p=v;}}catch(e){/* swallow-ok: storage blocked (private mode, policy): p stays 'system', the documented default */}
var m=p;
if(p==='system'){m=(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light';}
/* Stamp FIRST and outside the storage try: if localStorage throws (Lockdown
   Mode, partitioned context, enterprise policy) the paint must still happen,
   otherwise the CSS falls through to the prefers-color-scheme default and then
   snaps back after hydration — a flash in the opposite direction. */
try{document.documentElement.dataset.theme=m;document.documentElement.style.colorScheme=m;}catch(e){/* swallow-ok: a browser without dataset/colorScheme: globals.css falls back to prefers-color-scheme */}
try{localStorage.setItem('chakra-ui-color-mode',m);}catch(e){/* swallow-ok: only mirrors the mode for Chakra; our own key stays the source of truth */}
})();`,
          }}
        />
      </head>
      <body>
        <NextIntlClientProvider messages={messages}>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
        <ServiceWorkerRegistrar />
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
