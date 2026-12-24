/**
 * The service worker never caches a person's answers (Niki, 2026-12-24): /api is network-only,
 * the auth service's answers (another site) match no caching rule, and only this site's pages and
 * static assets are cached for offline use. Fails if a rule starts to cache any of them.
 */
import { runtimeCaching } from '../runtimeCaching';

const SITE = 'https://app.example';

/** The first rule workbox would use for this URL (rules are tried in order). */
function ruleFor(href: string) {
  const url = new URL(href);
  const sameOrigin = url.origin === SITE;
  return runtimeCaching.find((rule) => {
    const pattern = rule.urlPattern;
    if (typeof pattern === 'function') {
      return pattern({ url, sameOrigin, request: new Request(href) });
    }
    if (pattern instanceof RegExp) {
      // workbox: a cross-site URL matches a RegExp only when the match starts at index 0
      const match = pattern.exec(href);
      return !!match && (sameOrigin || match.index === 0);
    }
    return href.startsWith(pattern);
  });
}

// Any handler but NetworkOnly caches, named or not (a nameless one uses workbox's runtime cache).
const caches = (rule: ReturnType<typeof ruleFor>) => !!rule && rule.handler !== 'NetworkOnly';

it.each([
  `${SITE}/api/dashboard/stats?today=2026-12-24`,
  `${SITE}/api/transactions?limit=5`,
  `${SITE}/api/user/profile`,
])('%s: never cached (network only)', (href) => {
  const rule = ruleFor(href);
  expect(rule?.handler).toBe('NetworkOnly');
  expect(caches(rule)).toBe(false);
});

it.each([
  'https://abc.supabase.co/auth/v1/user',
  'https://abc.supabase.co/rest/v1/user_profiles?select=*',
  `${SITE}/auth/callback?code=x`,
])('%s: never cached', (href) => {
  expect(caches(ruleFor(href))).toBe(false);
});

it.each([
  [`${SITE}/dashboard`, 'others'],
  [`${SITE}/insights/forecast`, 'others'],
  [`${SITE}/_next/static/chunks/app.js`, 'static-js-assets'],
  [`${SITE}/icon-192x192.png`, 'static-image-assets'],
])('%s is cached for offline use (%s): pages and assets only', (href, cacheName) => {
  expect(ruleFor(href)?.options?.cacheName).toBe(cacheName);
});

it('no rule names the old answer cache', () => {
  expect(runtimeCaching.map((rule) => rule.options?.cacheName)).not.toContain('api-cache');
});

it('every rule has an options object (next-pwa writes into it; the build fails without)', () => {
  expect(runtimeCaching.filter((rule) => typeof rule.options !== 'object')).toEqual([]);
});
