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
  `${SITE}/api/x?f=a.png`, // ends in an asset extension: still never cached (the /api rule is first)
  `${SITE}/api/export.js`,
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
  `${SITE}/reset-password?code=abc`, // a one-time code is never a cache key
  `${SITE}/join?token=t1`, // nor an invite token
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

/** Accepts any istanbul counter use (`cov()`, `.s[3]++`, `.b[1][0]++`) and does nothing. */
const coverageCounter: unknown = new Proxy(function counter() {}, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => 0 : coverageCounter),
  apply: () => coverageCounter,
  set: () => true,
});

it('the match functions work as workbox ships them (serialised, nothing from module scope)', () => {
  const fns = runtimeCaching.filter((rule) => typeof rule.urlPattern === 'function');
  expect(fns.length).toBeGreaterThan(0);
  for (const rule of fns) {
    const source = rule.urlPattern.toString();
    // Under `test:coverage` (CI) istanbul adds counters (`cov_xyz().s[3]++`) to the function's
    // source; a build has none. Those names, and ONLY those, get a stand-in: anything else
    // from module scope still fails here, as it would in the service worker.
    const counters = [...new Set(source.match(/\bcov_\w+\b/g) ?? [])];
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const shipped = new Function(...counters, `return (${source})`)(
      ...counters.map(() => coverageCounter)
    ) as (c: object) => boolean;
    for (const href of [
      `${SITE}/api/x`,
      `${SITE}/dashboard`,
      'https://abc.supabase.co/auth/v1/user',
    ]) {
      const url = new URL(href);
      const context = { url, sameOrigin: url.origin === SITE, request: new Request(href) };
      expect(shipped(context)).toBe((rule.urlPattern as (c: object) => boolean)(context));
    }
  }
});
