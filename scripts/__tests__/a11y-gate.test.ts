/**
 * @jest-environment node
 *
 * The accessibility gate's verdict (story 17-2): scripts/local-only/ui-audit-look.mjs
 * measures every route in a browser, and gate() decides what fails. The browser part
 * runs in CI (a11y.yml); this tests the decision on hand-made measurements, and that the
 * run covers every page there is, by running the REAL module in a child process.
 * (Importing it reads axe-core and loads supabase-js and guard.mjs; it starts nothing.)
 */
import { execFileSync } from 'node:child_process';

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
const ROOT = path.resolve(__dirname, '..', '..');

type Axe = { id: string; impact: string; nodes: number; sample: string[] };
type Target = { name: string; w: number; h: number };
type Measured = {
  axe: Axe[];
  headings: string[];
  smallAll?: Target[];
  coarse?: boolean;
  status?: number;
  finalUrl?: string;
  loaded?: boolean;
  opened?: boolean;
};
type Results = { routes: Record<string, Record<string, Measured>> };

/** Runs an expression over the real module in a child process; returns its JSON. */
function call<T>(expression: string, argument: unknown = null): T {
  const script = `
    import * as audit from './scripts/local-only/ui-audit-look.mjs';
    const input = JSON.parse(process.argv[1]);
    process.stdout.write(JSON.stringify(${expression}));
  `;
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script, JSON.stringify(argument)],
    { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }
  );
  return JSON.parse(out) as T;
}
const gate = (results: Results, expected: Record<string, string[]> = {}) =>
  call<string[]>('audit.gate(input.results, input.expected)', { results, expected });

jest.setTimeout(60_000);

/** A clean measurement of `route`: it landed where it was asked, loaded, one H1, no findings. */
const clean = (route: string, over: Partial<Measured> = {}): Measured => ({
  axe: [],
  headings: ['H1 Табло', 'H2 Бюджети'],
  smallAll: [],
  coarse: true,
  status: 200,
  finalUrl: route.split(' ')[0],
  loaded: true,
  ...over,
});
const finding = (impact: string, id = 'label'): Axe => ({
  id,
  impact,
  nodes: 2,
  sample: ['#a', '#b'],
});

describe('the accessibility gate', () => {
  it('CONTROL: a clean run passes, a public page and an opened state included', () => {
    expect(
      gate(
        {
          routes: {
            '/dashboard': { mobile: clean('/dashboard'), desktop: clean('/dashboard') },
            '/dashboard (more)': {
              mobile: clean('/dashboard (more)', { opened: true }),
              desktop: clean('/dashboard (more)', { opened: true }),
            },
            '/login': {
              mobile: clean('/login', { headings: ['H1 Добре дошли отново'] }),
              desktop: clean('/login', { headings: ['H1 Добре дошли отново'] }),
            },
          },
        },
        {
          '/dashboard': ['mobile', 'desktop'],
          '/dashboard (more)': ['mobile', 'desktop'],
          '/login': ['mobile', 'desktop'],
        }
      )
    ).toEqual([]);
  });

  it('fails on a critical or a serious axe finding, and names the rule and the route', () => {
    const failures = gate({
      routes: {
        '/transactions': {
          mobile: clean('/transactions', { axe: [finding('critical', 'select-name')] }),
          desktop: clean('/transactions', { axe: [finding('serious', 'color-contrast')] }),
        },
      },
    });
    expect(failures).toEqual([
      '/transactions [mobile] axe select-name (critical) on 2: #a | #b',
      '/transactions [desktop] axe color-contrast (serious) on 2: #a | #b',
    ]);
  });

  it('lets moderate and minor findings through (the gate is critical and serious)', () => {
    expect(
      gate({
        routes: {
          '/goals': { mobile: clean('/goals', { axe: [finding('moderate'), finding('minor')] }) },
        },
      })
    ).toEqual([]);
  });

  it('fails a page with no H1 or with two, public pages and opened states included', () => {
    const failures = gate({
      routes: {
        '/categories': { desktop: clean('/categories', { headings: ['H2 Категории'] }) },
        '/dashboard (more)': {
          mobile: clean('/dashboard (more)', { headings: ['H1 Smart Budget', 'H1 Табло'] }),
        },
        '/login': { mobile: clean('/login', { headings: [] }) },
      },
    });
    expect(failures).toEqual([
      '/categories [desktop] has 0 H1 headings, not 1',
      '/dashboard (more) [mobile] has 2 H1 headings, not 1',
      '/login [mobile] has 0 H1 headings, not 1',
    ]);
  });

  it('fails a phone touch target under 44 in either direction', () => {
    const failures = gate({
      routes: {
        '/settings': {
          mobile: clean('/settings', {
            smallAll: [
              { name: 'Запази', w: 80, h: 38 },
              { name: 'x', w: 40, h: 60 },
            ],
          }),
        },
      },
    });
    expect(failures).toEqual([
      '/settings [mobile] touch target 80x38: Запази',
      '/settings [mobile] touch target 40x60: x',
    ]);
  });

  it('fails a 1 x 1 hidden input that had no label to measure instead', () => {
    expect(
      gate({
        routes: {
          '/settings/preferences': {
            mobile: clean('/settings/preferences', { smallAll: [{ name: 'INPUT', w: 1, h: 1 }] }),
          },
        },
      })
    ).toEqual(['/settings/preferences [mobile] touch target 1x1: INPUT']);
  });

  it('does not judge small targets on desktop', () => {
    expect(
      gate({
        routes: {
          '/settings': {
            desktop: clean('/settings', { smallAll: [{ name: 'Запази', w: 80, h: 32 }] }),
          },
        },
      })
    ).toEqual([]);
  });

  it('fails a phone measurement taken without a touch pointer (its sizes prove nothing)', () => {
    expect(
      gate({
        routes: {
          '/goals': {
            mobile: clean('/goals', { coarse: false }),
            desktop: clean('/goals', { coarse: false }),
          },
        },
      })
    ).toEqual(['/goals [mobile] was measured without a touch pointer: its sizes prove nothing']);
  });

  it('fails a page that landed elsewhere or answered with an error: not the page asked for', () => {
    const failures = gate({
      routes: {
        '/goals': { mobile: clean('/goals', { finalUrl: '/login' }) },
        '/insights': { desktop: clean('/insights', { status: 500 }) },
        '/household': { desktop: clean('/household', { status: undefined }) },
        '/categories (new)': { mobile: clean('/categories (new)', { opened: true }) },
      },
    });
    expect(failures).toEqual([
      '/goals [mobile] landed on /login (200): not the page asked for',
      '/insights [desktop] landed on /insights (500): not the page asked for',
      '/household [desktop] landed on /household (undefined): not the page asked for',
    ]);
  });

  it('fails a page still loading, and an opened state that did not open', () => {
    const failures = gate({
      routes: {
        '/settings/security': { desktop: clean('/settings/security', { loaded: false }) },
        '/dashboard (more)': { mobile: clean('/dashboard (more)', { opened: false }) },
      },
    });
    expect(failures).toEqual([
      '/settings/security [desktop] was still loading after 45 s',
      '/dashboard (more) [mobile] did not open',
    ]);
  });

  it('fails a run that is missing a route or a size', () => {
    const failures = gate(
      { routes: { '/goals': { mobile: clean('/goals') } } },
      { '/goals': ['mobile', 'desktop'], '/insights': ['mobile'] }
    );
    expect(failures).toEqual([
      '/goals [desktop] was not measured',
      '/insights [mobile] was not measured',
    ]);
  });
});

describe('what a full run covers', () => {
  /** Every page route in src/app: folders with a page.tsx, route groups dropped. */
  function pagesOnDisk(dir = path.join(ROOT, 'src', 'app'), at = ''): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isFile()) return entry.name === 'page.tsx' ? [at || '/'] : [];
      if (!entry.isDirectory() || entry.name === '__tests__' || entry.name === 'api') return [];
      const segment = /^\(.*\)$/.test(entry.name) ? '' : `/${entry.name}`;
      return pagesOnDisk(path.join(dir, entry.name), at + segment);
    });
  }

  it('MUST-FIND: the walk finds the pages it should (route groups dropped)', () => {
    const pages = pagesOnDisk();
    expect(pages).toEqual(expect.arrayContaining(['/', '/login', '/settings/security', '/join']));
    expect(pages.length).toBeGreaterThanOrEqual(27);
  });

  it('every page on disk is audited, signed in or signed out, at both sizes', () => {
    const runs = call<Record<string, string[]>>('audit.expectedRuns()');
    const audited = Object.keys(runs).filter((route) => !route.includes(' '));
    expect([...audited].sort()).toEqual([...pagesOnDisk()].sort());
    for (const sizes of Object.values(runs)) expect(sizes).toEqual(['mobile', 'desktop']);
  });

  it('the opened states are in the run: the dashboard opened and the category modal', () => {
    const runs = call<Record<string, string[]>>('audit.expectedRuns()');
    expect(runs['/dashboard (more)']).toEqual(['mobile', 'desktop']);
    expect(runs['/categories (new)']).toEqual(['mobile', 'desktop']);
  });
});

describe('the pool that runs pages side by side', () => {
  it('runs at most `limit` at a time, all of them, and keeps the results in order', () => {
    const out = call<{ results: number[]; peak: number }>(
      `await (async () => {
        let running = 0, peak = 0;
        const task = (i) => async () => {
          running++; peak = Math.max(peak, running);
          await new Promise((r) => setTimeout(r, 20 + (i % 3) * 10));
          running--;
          return i;
        };
        const results = await audit.pool(Array.from({ length: 10 }, (_, i) => task(i)), 3);
        return { results, peak };
      })()`
    );
    expect(out.results).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(out.peak).toBe(3);
  });
});
