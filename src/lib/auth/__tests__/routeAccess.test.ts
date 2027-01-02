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
  forgetReturnPath,
  readReturnPath,
  returnQuery,
  isPublicFile,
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
  '/budgets',
  '/categories',
  '/dashboard',
  '/goals',
  '/goals/what-if',
  '/goals/wishlist',
  '/household',
  '/household/goals',
  '/household/members',
  '/household/money',
  '/household/sharing',
  '/household/spending',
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
const unsupported: string[] = [];

function walkRoutes(): string[] {
  const root = path.join(process.cwd(), 'src', 'app');
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || full === path.join(root, 'api')) continue;
        // Parallel (@slot) and intercepting ((.)x) routes need their own classification rule.
        if (/^@|^\(\.+\)/.test(entry.name)) unsupported.push(path.relative(root, full));
        walk(full);
      } else if (
        /^(page|route)\.tsx?$/.test(entry.name) ||
        // metadata routes are routes too
        /^(robots|sitemap|manifest|opengraph-image|twitter-image|icon|apple-icon)\.(ts|tsx|js)$/.test(
          entry.name
        )
      ) {
        const segments = path
          .relative(root, dir)
          .split(path.sep)
          .filter((segment) => segment && !/^\(.*\)$/.test(segment)); // route groups add nothing
        const route = `/${segments.join('/')}`;
        const metadata = entry.name.match(
          /^(robots|sitemap|manifest|opengraph-image|twitter-image|icon|apple-icon)\./
        );
        found.push(metadata ? `${route === '/' ? '' : route}/${metadata[1]}` : route);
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

  it('no protected route has a dynamic segment without its file-extension risk checked', () => {
    // A dynamic page opened with an id like "report.json" would look like a file and skip the
    // session check (isPublicFile). None exists; a new one must be listed here once its ids are
    // known never to end in a file extension (review A13).
    const CHECKED_DYNAMIC: string[] = [];
    expect(PROTECTED.filter((r) => r.includes('[') && !CHECKED_DYNAMIC.includes(r))).toEqual([]);
    expect(routes.filter((r) => r.includes('[') && !PUBLIC.includes(r))).toEqual([]);
  });

  it('no parallel or intercepting route exists without a rule for it', () => {
    expect(unsupported).toEqual([]);
  });

  it("the middleware's matcher reaches every protected route (a matcher exclusion would undo the default)", () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'src', 'middleware.ts'), 'utf8');
    const patterns = [...source.matchAll(/^\s*'(\/.*)',\s*$/gm)].map(
      (m) => new RegExp(`^${m[1]!.replace(/\\\\/g, '\\')}$`)
    );
    expect(patterns.length).toBeGreaterThan(0);
    for (const route of PROTECTED) {
      expect([route, patterns.some((p) => p.test(route))]).toEqual([route, true]);
    }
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
      expect(isPublicFile(file)).toBe(true);
    }
  );

  it.each(['/goals/a.b', '/insights/x.y', '/join.page'])(
    '%s: a dotted segment of a page stays protected (only known file types are files)',
    (route) => {
      expect(isPublicPath(route)).toBe(false);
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

  it.each(['/%2F%2Fevil.example', '/%5Cevil.example'])(
    'an encoded %s is a path on this site and stays one (never another host)',
    (raw) => {
      const target = safeRedirectTarget(raw, origin);
      expect(target.startsWith('/')).toBe(true);
      expect(new URL(target, origin).origin).toBe(origin);
    }
  );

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

  it('lives 15 minutes', () => {
    const written: string[] = [];
    const spy = jest.spyOn(document, 'cookie', 'set').mockImplementation((v: string) => {
      written.push(v);
    });
    rememberReturnPath('/goals');
    spy.mockRestore();
    expect(written[0]).toContain('Max-Age=900');
  });

  it('forgetReturnPath clears it, and a password sign-in calls it', () => {
    rememberReturnPath('/goals');
    forgetReturnPath();
    expect(cookieValue() ?? '').toBe('');
    const login = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(auth)/login/page.tsx'),
      'utf8'
    );
    expect(login).toMatch(/forgetReturnPath\(\);\s*\n\s*router\.push\(currentReturnPath\(\)\)/);
  });

  it('readReturnPath reads it back (checked), and returnQuery builds the link part', () => {
    rememberReturnPath('/join?token=t1');
    expect(readReturnPath()).toBe('/join?token=t1');
    expect(returnQuery(readReturnPath())).toBe(`?redirect=${encodeURIComponent('/join?token=t1')}`);
    forgetReturnPath();
    expect(readReturnPath()).toBe('');
    expect(returnQuery('')).toBe('');
    document.cookie = `${RETURN_PATH_COOKIE}=${encodeURIComponent('//evil.example')}; Path=/`;
    expect(readReturnPath()).toBe('');
    document.cookie = `${RETURN_PATH_COOKIE}=%E0%A4%A; Path=/`;
    expect(readReturnPath()).toBe('');
  });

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

describe('signed-in pages hold no figures (the service worker caches them for offline use)', () => {
  // A server component that reads Supabase would put a person's data into the page's HTML or RSC
  // payload, which the service worker caches. Every page and layout reads data in the browser.
  it('no server component under src/app reads Supabase or the request cookies', () => {
    // Every .tsx (pages, layouts, loading, error, not-found, and the components they use) that is
    // not a client component, wider than pages alone (review A12).
    const root = path.join(process.cwd(), 'src', 'app');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__' && full !== path.join(root, 'api')) walk(full);
        } else if (/\.tsx$/.test(entry.name)) {
          const source = fs.readFileSync(full, 'utf8');
          const isClient = /^\s*(\/\*[\s\S]*?\*\/\s*)?['"]use client['"]/.test(source);
          const readsData =
            /from ['"]@\/lib\/supabase\/server['"]/.test(source) ||
            /from ['"]@supabase\/ssr['"]/.test(source) ||
            /\bcookies\(\)/.test(source);
          if (!isClient && readsData) offenders.push(path.relative(root, full));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
