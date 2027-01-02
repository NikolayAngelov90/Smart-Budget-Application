/**
 * @jest-environment node
 *
 * LINKS INTO THE APP KEEP WORKING (Epic 17, spec section 7). Pages move in this epic; the links
 * that point into the app from outside it must still land: push notifications, the feature-
 * introduction catalog, the installed app's shortcuts, the quick adds, the chart drill-down, and
 * old addresses of moved pages. Each is collected from the code where it is written, so a new
 * one is checked without anyone adding it here. Each must name a page, or a redirect in
 * next.config.ts; a link's query parameter must be one the page reads.
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const APP = path.join(SRC, 'app');

/** Every page route, route groups dropped. */
function pages(dir = APP, at = '', out = new Set<string>()): Set<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^page\.[jt]sx?$/.test(entry.name)) out.add(at || '/');
    if (!entry.isDirectory() || entry.name === '__tests__' || entry.name === 'api') continue;
    pages(
      path.join(dir, entry.name),
      at + (/^\(.*\)$/.test(entry.name) ? '' : `/${entry.name}`),
      out
    );
  }
  return out;
}
const PAGES = pages();

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : files(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}
const SOURCES = files(SRC).map((f) => ({
  file: path.relative(SRC, f),
  text: fs.readFileSync(f, 'utf8'),
}));

/** `url: '/…'` (push payloads, the catalog, the manifest) and quick-add `href: '/…?…'`. */
const LINKS = [
  ...new Set(
    SOURCES.flatMap(({ text }) => [
      ...[...text.matchAll(/\burl:\s*['"](\/[^'"]*)['"]/g)].map((m) => m[1]!),
      ...[...text.matchAll(/\bhref:\s*['"](\/[^'"?]+\?[^'"]*)['"]/g)].map((m) => m[1]!),
    ])
  ),
].sort();

/** Old addresses that next.config.ts redirects: path + the query key it matches on. */
const NEXT_CONFIG = fs.readFileSync(path.join(ROOT, 'next.config.ts'), 'utf8');
const redirectsFor = (route: string) =>
  [
    ...NEXT_CONFIG.matchAll(
      /source:\s*'([^']+)',\s*has:\s*\[\{\s*type:\s*'query',\s*key:\s*'([^']+)'\s*\}\],\s*destination:\s*'([^']+)'/g
    ),
  ]
    .filter((m) => m[1] === route)
    .map((m) => ({ key: m[2]!, destination: m[3]! }));

/** The code of a page and the components it renders, as text (enough to find `get('x')`). */
const pageTree = (route: string): string => {
  const dir = path.join(APP, ...route.split('/').filter(Boolean));
  const candidates = [
    dir,
    ...['(dashboard)', '(auth)'].map((g) => path.join(APP, g, ...route.split('/').filter(Boolean))),
  ];
  const page = candidates.map((d) => path.join(d, 'page.tsx')).find((f) => fs.existsSync(f));
  if (!page) return '';
  const text = fs.readFileSync(page, 'utf8');
  const imported = [...text.matchAll(/from '@\/components\/([^']+)'/g)].map((m) =>
    path.join(SRC, 'components', `${m[1]}.tsx`)
  );
  return [
    text,
    ...imported.filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')),
  ].join('\n');
};

/** Known exceptions, each with its reason: a link that does not do what it says. */
// The installed app's "add a transaction" shortcut was one until 17-6 (no code read
// action=add-transaction since story 8.5); the slim home reads it now.
const KNOWN_BROKEN: Record<string, string> = {};

describe('links into the app keep working', () => {
  it('MUST-FIND: the links are collected from the code (push, catalog, shortcuts)', () => {
    expect(LINKS).toEqual(
      expect.arrayContaining([
        '/dashboard',
        '/settings/notifications',
        '/insights/digest',
        '/insights/heatmap',
        '/dashboard?action=add-transaction',
      ])
    );
  });

  it.each(LINKS)('%s lands on a page', (link) => {
    const route = link.split('?')[0]!;
    expect(PAGES.has(route)).toBe(true);
  });

  it.each(LINKS.filter((l) => l.includes('?')))('%s: the page reads its query', (link) => {
    const [route, query] = link.split('?') as [string, string];
    for (const key of new URLSearchParams(query).keys()) {
      if (`${key}@${route}` in KNOWN_BROKEN) continue;
      expect(pageTree(route)).toMatch(new RegExp(`get\\('${key}'\\)`));
    }
  });

  it.each(['/categories', '/goals'])(
    '%s?new=1 still opens the form: nothing in the app links to it since 17-12, a saved link may',
    (route) => expect(pageTree(route)).toMatch(/get\('new'\)/)
  );

  it('the chart drill-down: /transactions reads category, month, startDate and endDate', () => {
    for (const key of ['category', 'month', 'startDate', 'endDate']) {
      expect(pageTree('/transactions')).toMatch(new RegExp(`get\\(['"]${key}['"]\\)`));
    }
  });

  it('old insight feed links (?type=, ?page=) redirect to /insights/all, which reads them', () => {
    const moved = redirectsFor('/insights');
    expect(moved).toEqual(
      expect.arrayContaining([
        { key: 'type', destination: '/insights/all' },
        { key: 'page', destination: '/insights/all' },
      ])
    );
    expect(PAGES.has('/insights/all')).toBe(true);
    const feed = fs.readFileSync(
      path.join(SRC, 'components', 'insights', 'InsightsPageContent.tsx'),
      'utf8'
    );
    expect(feed).toMatch(/get\('type'\)/);
    expect(feed).toMatch(/get\('page'\)/);
    expect(feed).toMatch(/`\/insights\/all\?/); // and writes its filters there
  });

  it('every known exception is still broken (a fixed one must leave this list)', () => {
    for (const exception of Object.keys(KNOWN_BROKEN)) {
      const [key, route] = exception.split('@') as [string, string];
      expect(pageTree(route)).not.toBe(''); // the page still exists, so "not read" means something
      expect(pageTree(route)).not.toMatch(new RegExp(`get\\('${key}'\\)`));
    }
  });
});
