/**
 * @jest-environment node
 *
 * The accessibility gate's verdict (story 17-2): scripts/local-only/ui-audit-look.mjs
 * measures every route in a browser, and gate() decides what fails. The browser part
 * runs in CI (a11y.yml); this tests the decision on hand-made measurements, by running
 * the REAL module in a child process (it is an ES module with no side effects on import).
 */
import { execFileSync } from 'node:child_process';

const path = jest.requireActual('path') as typeof import('path');
const ROOT = path.resolve(__dirname, '..', '..');

type Axe = { id: string; impact: string; nodes: number; sample: string[] };
type Target = { name: string; w: number; h: number };
type Measured = { axe: Axe[]; headings: string[]; smallAll?: Target[]; coarse?: boolean };
type Results = { routes: Record<string, Record<string, Measured>> };

function gate(results: Results): string[] {
  const script = `
    import { gate } from './scripts/local-only/ui-audit-look.mjs';
    process.stdout.write(JSON.stringify(gate(JSON.parse(process.argv[1]))));
  `;
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script, JSON.stringify(results)],
    { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }
  );
  return JSON.parse(out);
}

jest.setTimeout(60_000);

const clean = (over: Partial<Measured> = {}): Measured => ({
  axe: [],
  headings: ['H1 Табло', 'H2 Бюджети'],
  smallAll: [],
  coarse: true,
  ...over,
});
const finding = (impact: string, id = 'label'): Axe => ({
  id,
  impact,
  nodes: 2,
  sample: ['#a', '#b'],
});

describe('the accessibility gate', () => {
  it('CONTROL: a clean run passes', () => {
    expect(
      gate({
        routes: {
          '/dashboard': { mobile: clean(), desktop: clean() },
          '/dashboard (more)': { mobile: clean() },
          '/login': { mobile: clean({ headings: [] }) },
        },
      })
    ).toEqual([]);
  });

  it('fails on a critical or a serious axe finding, and names the rule and the route', () => {
    const failures = gate({
      routes: {
        '/transactions': {
          mobile: clean({ axe: [finding('critical', 'select-name')] }),
          desktop: clean({ axe: [finding('serious', 'color-contrast')] }),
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
          '/goals': { mobile: clean({ axe: [finding('moderate'), finding('minor')] }) },
        },
      })
    ).toEqual([]);
  });

  it('fails a signed-in page with no H1 or with two, including an opened variant', () => {
    const failures = gate({
      routes: {
        '/categories': { desktop: clean({ headings: ['H2 Категории'] }) },
        '/dashboard (more)': {
          mobile: clean({ headings: ['H1 Smart Budget', 'H1 Табло'] }),
        },
      },
    });
    expect(failures).toEqual([
      '/categories [desktop] has 0 H1 headings, not 1',
      '/dashboard (more) [mobile] has 2 H1 headings, not 1',
    ]);
  });

  it('fails a phone touch target under 44 in either direction', () => {
    const failures = gate({
      routes: {
        '/settings': {
          mobile: clean({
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

  it('fails a phone measurement taken without a touch pointer (its sizes prove nothing)', () => {
    expect(
      gate({
        routes: {
          '/goals': { mobile: clean({ coarse: false }), desktop: clean({ coarse: false }) },
        },
      })
    ).toEqual(['/goals [mobile] was measured without a touch pointer: its sizes prove nothing']);
  });

  it('does not count a 1 x 1 hidden input, nor small targets on desktop', () => {
    expect(
      gate({
        routes: {
          '/settings/preferences': {
            mobile: clean({ smallAll: [{ name: 'INPUT', w: 1, h: 1 }] }),
            desktop: clean({ smallAll: [{ name: 'Запази', w: 80, h: 32 }] }),
          },
        },
      })
    ).toEqual([]);
  });
});
