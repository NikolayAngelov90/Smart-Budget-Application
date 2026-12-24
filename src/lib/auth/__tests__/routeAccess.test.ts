/**
 * Every page and route under src/app is either PUBLIC or PROTECTED, on purpose (Niki, 2026-12-24).
 * The middleware protects everything not public; this test walks the file system and fails on a
 * route in neither list below, so a new page is classified by whoever adds it, and a stale entry
 * fails too. And the redirect after sign-in stays on this site in every spelling.
 */
import fs from 'fs';
import path from 'path';
import {
  currentReturnPath,
  isPublicPath,
  rememberReturnPath,
  RETURN_PATH_COOKIE,
  safeRedirectTarget,
} from '../routeAccess';

/** Opened without a session. */
const PUBLIC = [
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/auth/callback',
  '/manifest/[locale]',
];

/** Need a session (the middleware sends the person to /login and back). */
const PROTECTED = [
  '/analytics',
  '/categories',
  '/dashboard',
  '/goals',
  '/household',
  '/household/goals',
  '/household/members',
  '/household/money',
  '/household/sharing',
  '/insights',
  '/insights/all',
  '/insights/categories',
  '/insights/digest',
  '/insights/forecast',
  '/insights/heatmap',
  '/insights/month-over-month',
  '/insights/projections',
  '/insights/recovery',
  '/insights/seasonal',
  '/insights/subscriptions',
  '/insights/trends',
  '/insights/values',
  '/join',
  '/settings',
  '/settings/about',
  '/settings/account',
  '/settings/appearance',
  '/settings/data',
  '/settings/notifications',
  '/settings/personalization',
  '/settings/preferences',
  '/settings/security',
  '/transactions',
];

/** The URL path of every page.tsx and route.ts under src/app, except /api (it checks itself). */
function walkRoutes(): string[] {
  const root = path.join(process.cwd(), 'src', 'app');
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || full === path.join(root, 'api')) continue;
        walk(full);
      } else if (/^(page|route)\.tsx?$/.test(entry.name)) {
        const segments = path
          .relative(root, dir)
          .split(path.sep)
          .filter((segment) => segment && !/^\(.*\)$/.test(segment)); // route groups add nothing
        found.push(`/${segments.join('/')}`);
      }
    }
  };
  walk(root);
  return found.sort();
}

describe('every route is public or protected, on purpose', () => {
  const routes = walkRoutes();

  it('finds the routes (the walk itself works)', () => {
    expect(routes).toContain('/dashboard');
    expect(routes).toContain('/auth/callback');
    expect(routes.length).toBeGreaterThan(30);
  });

  it('no route is in neither list (a new page must be classified)', () => {
    expect(routes.filter((r) => !PUBLIC.includes(r) && !PROTECTED.includes(r))).toEqual([]);
  });

  it('no route is in both lists, and no list entry is stale', () => {
    expect(PUBLIC.filter((r) => PROTECTED.includes(r))).toEqual([]);
    expect([...PUBLIC, ...PROTECTED].filter((r) => !routes.includes(r))).toEqual([]);
  });

  it.each(PUBLIC)('%s: the middleware lets it through without a session', (route) => {
    expect(isPublicPath(route.replace('[locale]', 'bg'))).toBe(true);
  });

  it.each(PROTECTED)('%s: the middleware asks for a session', (route) => {
    expect(isPublicPath(route)).toBe(false);
  });

  it.each(['/sw.js', '/offline.html', '/workbox-1275fb74.js', '/icon-192x192.png'])(
    '%s, a file from public/, is never sent to /login',
    (file) => {
      expect(isPublicPath(file)).toBe(true);
    }
  );
});

describe('the return path after a sign-in stays on this site', () => {
  const origin = 'https://app.example';

  it.each([
    ['/dashboard', '/dashboard'],
    ['/join?token=abc%2B1', '/join?token=abc%2B1'],
    ['/insights/forecast?x=1#top', '/insights/forecast?x=1#top'],
    ['  /goals  ', '/goals'],
  ])('%s → %s', (raw, expected) => {
    expect(safeRedirectTarget(raw, origin)).toBe(expected);
  });

  it.each([
    'https://evil.example/x',
    '//evil.example',
    '/\\evil.example',
    '\\\\evil.example',
    '/\\/evil.example',
    'javascript:alert(1)',
    'evil.example',
    '/\tevil.example', // a tab, which URL parsers drop
    '/%0a/evil.example'.replace('%0a', '\n'),
    'https://app.example.evil.example/',
    '/login', // back to the sign-in page would loop
    '/signup?x=1',
    '',
  ])('refuses %j (the fallback instead)', (raw) => {
    expect(safeRedirectTarget(raw, origin, '/fallback')).toBe('/fallback');
  });

  it('nothing given: the fallback', () => {
    expect(safeRedirectTarget(null, origin)).toBe('/');
    expect(safeRedirectTarget(undefined, origin, '/dashboard')).toBe('/dashboard');
  });
});

describe('the return path across Google and the confirm-email link (a cookie)', () => {
  const cookieValue = () =>
    document.cookie
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${RETURN_PATH_COOKIE}=`))
      ?.slice(RETURN_PATH_COOKIE.length + 1);

  it('remembers a same-site path, query included', () => {
    rememberReturnPath('/join?token=t1');
    expect(decodeURIComponent(cookieValue() ?? '')).toBe('/join?token=t1');
  });

  it('an outside address is not remembered (and clears an older one)', () => {
    rememberReturnPath('/goals');
    rememberReturnPath('//evil.example');
    expect(cookieValue() ?? '').toBe('');
  });

  it("reads this page's ?redirect=, checked", () => {
    window.history.pushState({}, '', `/login?redirect=${encodeURIComponent('/insights?x=1')}`);
    expect(currentReturnPath()).toBe('/insights?x=1');
    window.history.pushState(
      {},
      '',
      `/login?redirect=${encodeURIComponent('https://evil.example')}`
    );
    expect(currentReturnPath('/fallback')).toBe('/fallback');
    window.history.pushState({}, '', '/');
  });
});
