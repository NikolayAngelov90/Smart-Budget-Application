/**
 * @jest-environment node
 *
 * The one rule for what counts as an active subscription (Niki, 2026-12-25), and the guard that
 * keeps every total on it.
 */

import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, sep } from 'path';
import {
  COUNTABLE_STATUSES,
  FREQUENCY_NOMINAL_DAYS,
  UNUSED_MULTIPLIER,
  countsInTotals,
  isOverdue,
  leftTotalsAsOverdue,
} from '../counting';

const NOW = new Date('2026-12-25T12:00:00Z');
/** `n` calendar days back at the same local time: across a clock change that is not n × 24 h. */
const daysAgo = (n: number) => {
  const date = new Date(NOW);
  date.setDate(date.getDate() - n);
  return date.toISOString();
};

describe('isOverdue: no charge for more than 1.5 times the interval', () => {
  it.each([
    ['weekly', 10, 11],
    ['monthly', 45, 46],
    ['quarterly', 135, 136],
    ['annual', 547, 548],
  ] as const)('%s: %i days is not overdue, %i is', (frequency, onTheLimit, past) => {
    expect(isOverdue({ frequency, last_seen_at: daysAgo(onTheLimit) }, NOW)).toBe(false);
    expect(isOverdue({ frequency, last_seen_at: daysAgo(past) }, NOW)).toBe(true);
  });

  it('is the nightly unused rule: 1.5 times the nominal interval', () => {
    expect(UNUSED_MULTIPLIER).toBe(1.5);
    expect(FREQUENCY_NOMINAL_DAYS).toEqual({ weekly: 7, monthly: 30, quarterly: 90, annual: 365 });
  });
});

describe('countsInTotals', () => {
  const row = (status: string, days: number) => ({
    status,
    frequency: 'monthly' as const,
    last_seen_at: daysAgo(days),
  });

  it.each([
    ['active, charged recently', 'active', 10, true],
    ['kept, charged recently', 'kept', 10, true],
    ['kept, overdue', 'kept', 60, false],
    ['active, overdue (the nightly check has not flagged it yet)', 'active', 60, false],
    ['possibly unused', 'unused', 10, false],
    ['removed', 'dismissed', 10, false],
  ])('%s → %s', (_what, status, days, counted) => {
    expect(countsInTotals(row(status, days), NOW)).toBe(counted);
  });

  it('a kept one counts again once a new charge moves its last charge', () => {
    const kept = row('kept', 60);
    expect(countsInTotals(kept, NOW)).toBe(false);
    expect(countsInTotals({ ...kept, last_seen_at: daysAgo(3) }, NOW)).toBe(true);
  });

  it('"No charge since" exactly when an active or kept one is out because it is overdue', () => {
    expect(leftTotalsAsOverdue(row('kept', 60), NOW)).toBe(true);
    expect(leftTotalsAsOverdue(row('active', 60), NOW)).toBe(true);
    expect(leftTotalsAsOverdue(row('kept', 10), NOW)).toBe(false);
    expect(leftTotalsAsOverdue(row('unused', 60), NOW)).toBe(false);
    expect(leftTotalsAsOverdue(row('dismissed', 60), NOW)).toBe(false);
  });

  it('fetches active and kept; nothing else can count', () => {
    expect([...COUNTABLE_STATUSES]).toEqual(['active', 'kept']);
  });
});

/*
 * GUARD (Niki, 2026-12-25: "ONE shared rule ... so they can't drift apart again"). They did
 * drift: what-if counted 'active' only while the monthly total and welcome-back counted
 * 'active' and 'kept'. Every source file that reads subscriptions must take what counts from
 * `countsInTotals`, and must not carry a status list of its own.
 *
 * Exempt: the files that are ABOUT statuses (the service and its routes: detection, the list,
 * Remove/Keep/Restore; the list's screen; the types; the rule itself). They show or change
 * statuses; they add nothing up.
 */
describe('GUARD: every total uses the one rule', () => {
  const SRC = join(__dirname, '..', '..', '..');
  const EXEMPT = new Set(
    [
      'lib/subscriptions/counting.ts',
      'lib/services/subscriptionService.ts',
      'app/api/subscriptions/route.ts',
      'app/api/subscriptions/[id]/route.ts',
      'app/api/cron/subscription-detect/route.ts',
      'lib/hooks/useSubscriptions.ts',
      'components/subscriptions/SubscriptionGraveyard.tsx',
      'components/subscriptions/SubscriptionItem.tsx',
      'types/database.types.ts',
    ].map((p) => p.split('/').join(sep))
  );
  /** A file reads subscriptions if it queries the table or uses the hook. */
  const READS = /detected_subscriptions|useSubscriptions\(/;
  /** A status list of its own: 'kept' anywhere, or 'active' used as a subscription status. */
  const OWN_RULE = [
    /['"]kept['"]/,
    /['"]status['"]\s*,\s*['"]active['"]/,
    /status\s*===?\s*['"]active['"]/,
    /\.in\(\s*['"]status['"]\s*,\s*\[\s*['"]/,
  ];

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        return name === '__tests__' || name === 'test-utils' ? [] : sources(path);
      }
      return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
  }

  const readers = sources(SRC)
    .map((path) => ({ file: relative(SRC, path), text: readFileSync(path, 'utf8') }))
    .filter(({ file, text }) => READS.test(text) && !EXEMPT.has(file));

  it('finds the three totals (so this guard cannot pass on an empty list)', () => {
    expect(readers.map((r) => r.file.split(sep).join('/')).sort()).toEqual([
      'app/api/what-if/route.ts',
      'lib/insightsHub/useInsightsTopics.ts',
      'lib/services/reengagementService.ts',
    ]);
  });

  it('each one calls countsInTotals and has no status list of its own', () => {
    const broken = readers.flatMap(({ file, text }) => {
      const problems: string[] = [];
      if (!/from '@\/lib\/subscriptions\/counting'/.test(text) || !/countsInTotals\(/.test(text)) {
        problems.push(`${file}: does not use countsInTotals`);
      }
      for (const pattern of OWN_RULE) {
        if (pattern.test(text)) problems.push(`${file}: own status rule ${pattern}`);
      }
      return problems;
    });
    expect(broken).toEqual([]);
  });
});
