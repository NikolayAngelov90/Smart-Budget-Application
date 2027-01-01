#!/usr/bin/env node
/**
 * The end-of-month forecast, old method against the proposed one, on past months (2026-12-24).
 *
 *   node scripts/local-only/forecast-backtest.mjs                 synthetic people (seeded RNG)
 *   node scripts/local-only/forecast-backtest.mjs --json rows.json  rows exported elsewhere
 *   node scripts/local-only/forecast-backtest.mjs --sets 300        the mean over 300 synthetic sets
 *     (one set is too noisy to compare two close methods); with --bills only the categories that
 *     can be bills, with --user parts only that person
 *   node scripts/local-only/forecast-backtest.mjs --emit-sql-rows    print the synthetic rows as
 *                                                                    SQL VALUES (to load locally
 *                                                                    and check backtest.sql)
 *
 * OLD (forecastEngine.ts today): for a category with spending so far,
 *   spent / daysElapsed × daysInMonth; a category with no spending yet is left out (0).
 * NEW (proposed):
 *   - with history (the category had expenses in the 3 months before): spent so far + the
 *     average of what was spent in that category AFTER this day of the month in those 3 months
 *     (a month with none counts as 0). Rent paid on day 1 adds nothing more; rent not paid yet
 *     is still expected, so a category with nothing spent yet can have a forecast.
 *   - without history: extrapolate only frequent spending (3 or more days with expenses so
 *     far); otherwise the forecast is what was spent. No forecast before day 5.
 *
 * VARIANT B: as NEW, but "history" means expenses in at least 2 of the 3 months (an occasional
 * category, seen in one month of three, is not expected again; it follows the no-history rule).
 *
 * VARIANT C (Niki, 2026-12-24): as B, but a category that behaves like a BILL forecasts
 *   max(spent so far, its usual monthly total), so a bill paid a few days early is not added
 *   again and one paid a few days late does not drop out. A bill: in each of the 3 months
 *   before, 1 or 2 payments (BILL_MAX_PAYMENTS), and every monthly total within ±20%
 *   (BILL_SPREAD) of their average; the usual monthly total is that average. On the last day
 *   of the month every forecast is what was spent.
 *
 * VARIANT C2 (suggested after C lost on production): as C, but an UNPAID bill is expected only
 *   until GRACE_DAYS after the latest day of the month it was paid on in the 3 months before;
 *   after that it is taken as skipped or ended and follows B. A bill with something spent this
 *   month stays max(spent, usual).
 *
 * VARIANT C3 (Niki, 2027-01-01): as C2, but a bill with already as many payments this month as the
 *   highest count in any of the 3 months before is COMPLETE: its forecast is what was spent, not
 *   max(spent, usual). Paid twice a month with one payment made, it is not complete.
 *
 * VARIANT C4 (not built, for a decision, 2027-01-02): as C3, but complete only when what is paid is
 *   also at least 80% (1 - BILL_SPREAD) of the usual total: a small payment in the same category,
 *   or the first of two parts, does not complete the bill.
 *
 * Scored at days 5, 15 and 25 of each month that has 3 months of history before it: the
 * absolute error per category-month, and per person-month on the total.
 */
import { readFileSync } from 'node:fs';

const DAYS = [5, 15, 25];
const MIN_DAY = 5;
const FREQUENT_DAYS = 3;
const BILL_MAX_PAYMENTS = 2;
const BILL_SPREAD = 0.2;
const GRACE_DAYS = 7;

const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
const monthOf = (ym, back) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - back, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** rows: {user, category, date: 'yyyy-mm-dd', amount} (expenses, converted). */
export function backtest(rows) {
  // user -> category -> month -> [{day, amount}]
  const by = new Map();
  for (const r of rows) {
    const ym = r.date.slice(0, 7);
    const day = Number(r.date.slice(8, 10));
    const u = by.get(r.user) ?? new Map();
    const c = u.get(r.category) ?? new Map();
    const list = c.get(ym) ?? [];
    list.push({ day, amount: r.amount });
    c.set(ym, list);
    u.set(r.category, c);
    by.set(r.user, u);
  }
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const score = Object.fromEntries(
    DAYS.map((d) => [
      d,
      {
        cat: { old: [], new: [], b: [], c: [], c2: [], c3: [], c4: [] },
        total: { old: [], new: [], b: [], c: [], c2: [], c3: [], c4: [] },
      },
    ])
  );

  for (const [, cats] of by) {
    const userMonths = months.filter((ym) => [...cats.values()].some((c) => c.has(ym)));
    const first = userMonths[0];
    for (const ym of userMonths) {
      // Scored only with 3 months of the person's history before it.
      if (!first || monthOf(ym, 3) < first) continue;
      const [y, m] = ym.split('-').map(Number);
      const D = daysIn(y, m);
      for (const d of DAYS) {
        let sumOld = 0;
        let sumNew = 0;
        let sumB = 0;
        let sumC = 0;
        let sumC2 = 0;
        let sumC3 = 0;
        let sumC4 = 0;
        let sumActual = 0;
        for (const [, cm] of cats) {
          const tx = cm.get(ym) ?? [];
          const actual = tx.reduce((s, t) => s + t.amount, 0);
          const sofar = tx.filter((t) => t.day <= d);
          const spent = sofar.reduce((s, t) => s + t.amount, 0);
          const history = [1, 2, 3].map((b) => monthOf(ym, b));
          const seen = history.filter((h) => (cm.get(h) ?? []).length > 0).length;
          const hasHistory = seen > 0;
          const old = spent > 0 ? (spent / d) * D : 0;
          const after = history.map((h) => {
            const [hy, hm] = h.split('-').map(Number);
            const hd = d >= D ? daysIn(hy, hm) : Math.min(d, daysIn(hy, hm));
            return (cm.get(h) ?? []).filter((t) => t.day > hd).reduce((s, t) => s + t.amount, 0);
          });
          const expected = after.reduce((s, a) => s + a, 0) / after.length;
          const days = new Set(sofar.map((t) => t.day)).size;
          const noHistory = d >= MIN_DAY && days >= FREQUENT_DAYS ? (spent / d) * D : spent;
          const neu = hasHistory ? spent + expected : noHistory;
          const b = seen >= 2 ? spent + expected : noHistory;
          const totals = history.map((h) => (cm.get(h) ?? []).reduce((s, t) => s + t.amount, 0));
          const usual = totals.reduce((s, t) => s + t, 0) / totals.length;
          const isBill =
            history.every((h) => {
              const n = (cm.get(h) ?? []).length;
              return n >= 1 && n <= BILL_MAX_PAYMENTS;
            }) && // 1e-9: a total exactly on the ±20% line counts, as in exact (SQL numeric) arithmetic
            totals.every((t) => Math.abs(t - usual) <= BILL_SPREAD * usual + 1e-9);
          const c = d >= D ? spent : isBill ? Math.max(spent, usual) : b;
          const lastDay = Math.max(
            0,
            ...history.flatMap((h) => (cm.get(h) ?? []).map((t) => t.day))
          );
          const c2 =
            d >= D
              ? spent
              : isBill && (spent > 0 || d <= lastDay + GRACE_DAYS)
                ? Math.max(spent, usual)
                : b;
          const most = Math.max(...history.map((h) => (cm.get(h) ?? []).length));
          const c3 = isBill && sofar.length >= most ? spent : c2;
          const c4 = spent >= (1 - BILL_SPREAD) * usual - 1e-9 ? c3 : c2;
          if ([actual, old, neu, b, c, c2, c3, c4].every((x) => x === 0)) continue;
          score[d].cat.old.push(Math.abs(old - actual));
          score[d].cat.new.push(Math.abs(neu - actual));
          score[d].cat.b.push(Math.abs(b - actual));
          score[d].cat.c.push(Math.abs(c - actual));
          score[d].cat.c2.push(Math.abs(c2 - actual));
          score[d].cat.c3.push(Math.abs(c3 - actual));
          score[d].cat.c4.push(Math.abs(c4 - actual));
          sumOld += old;
          sumNew += neu;
          sumB += b;
          sumC += c;
          sumC2 += c2;
          sumC3 += c3;
          sumC4 += c4;
          sumActual += actual;
        }
        if ([sumActual, sumOld, sumNew, sumB, sumC, sumC2, sumC3, sumC4].every((x) => x === 0))
          continue;
        score[d].total.old.push(Math.abs(sumOld - sumActual));
        score[d].total.new.push(Math.abs(sumNew - sumActual));
        score[d].total.b.push(Math.abs(sumB - sumActual));
        score[d].total.c.push(Math.abs(sumC - sumActual));
        score[d].total.c2.push(Math.abs(sumC2 - sumActual));
        score[d].total.c3.push(Math.abs(sumC3 - sumActual));
        score[d].total.c4.push(Math.abs(sumC4 - sumActual));
      }
    }
  }
  const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const median = (xs) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  };
  const r2 = (x) => (x === null ? null : Math.round(x * 100) / 100);
  return DAYS.map((d) => ({
    day: d,
    categoryMonths: score[d].cat.old.length,
    categoryMAE: {
      old: r2(mean(score[d].cat.old)),
      new: r2(mean(score[d].cat.new)),
      b: r2(mean(score[d].cat.b)),
      c: r2(mean(score[d].cat.c)),
      c2: r2(mean(score[d].cat.c2)),
      c3: r2(mean(score[d].cat.c3)),
      c4: r2(mean(score[d].cat.c4)),
    },
    categoryMedianAE: {
      old: r2(median(score[d].cat.old)),
      new: r2(median(score[d].cat.new)),
      b: r2(median(score[d].cat.b)),
      c: r2(median(score[d].cat.c)),
      c2: r2(median(score[d].cat.c2)),
      c3: r2(median(score[d].cat.c3)),
      c4: r2(median(score[d].cat.c4)),
    },
    personMonths: score[d].total.old.length,
    totalMAE: {
      old: r2(mean(score[d].total.old)),
      new: r2(mean(score[d].total.new)),
      b: r2(mean(score[d].total.b)),
      c: r2(mean(score[d].total.c)),
      c2: r2(mean(score[d].total.c2)),
      c3: r2(mean(score[d].total.c3)),
      c4: r2(mean(score[d].total.c4)),
    },
  }));
}

/** Synthetic people with realistic patterns, from a fixed seed (mulberry32). */
export function synthetic(seed = 20261224) {
  let a = seed;
  const rnd = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rows = [];
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(2025, 11 + i, 1)); // 2025-12 .. 2026-11
    return [d.getUTCFullYear(), d.getUTCMonth() + 1];
  });
  const at = (y, m, day) =>
    `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, daysIn(y, m))).padStart(2, '0')}`;
  const people = [
    // Rent on day 1-2, a bill near day 28, groceries 2-4 times a week, daily transport, leisure.
    { user: 'regular', rent: [650, 1], bill: [95, 28], groceries: 3, transport: true, leisure: 4 },
    // Rent late in the month, more groceries, no transport.
    {
      user: 'late-rent',
      rent: [800, 25],
      bill: [60, 10],
      groceries: 4,
      transport: false,
      leisure: 2,
    },
    // Little and irregular spending.
    { user: 'sparse', rent: null, bill: [40, 15], groceries: 1, transport: false, leisure: 1 },
    // History starts late: only the last 4 months.
    {
      user: 'newcomer',
      rent: [500, 3],
      bill: [70, 27],
      groceries: 3,
      transport: true,
      leisure: 3,
      from: 8,
    },
    // Bills that move with weekends (added 2026-12-24 for variant C; last, so the four above
    // keep their random draws): rent due on the 1st, paid on the next Monday when the 1st is a
    // weekend and up to 4 days late in some months; a bill due on the 28th, paid on the Friday
    // before when the 28th is a weekend.
    {
      user: 'weekend-bills',
      rent: [700, 1],
      bill: [120, 28],
      groceries: 3,
      transport: false,
      leisure: 2,
      weekend: true,
    },
    // Added 2027-01-01 for variant C3, last again. Bills paid twice a month (the 5th and the
    // 20th), and one usually paid once, but in two parts (the 8th and the 22nd) in about 1 month
    // of 5: the case C3 gets wrong, because the first part already counts as complete.
    {
      user: 'parts',
      rent: null,
      bill: null,
      groceries: 2,
      transport: false,
      leisure: 2,
      parts: true,
    },
  ];
  for (const p of people) {
    months.forEach(([y, m], i) => {
      if (p.from && i < p.from) return;
      const D = daysIn(y, m);
      const weekday = (day) => new Date(Date.UTC(y, m - 1, day)).getUTCDay(); // 0 Sunday
      if (p.weekend) {
        const w1 = weekday(1);
        const late = rnd() < 0.3 ? 1 + Math.floor(rnd() * 4) : 0;
        rows.push({
          user: p.user,
          category: 'rent',
          date: at(y, m, 1 + (w1 === 6 ? 2 : w1 === 0 ? 1 : 0) + late),
          amount: p.rent[0],
        });
        const w28 = weekday(28);
        rows.push({
          user: p.user,
          category: 'utilities',
          date: at(y, m, 28 - (w28 === 6 ? 1 : w28 === 0 ? 2 : 0)),
          amount: p.bill[0],
        });
      } else if (p.rent)
        rows.push({
          user: p.user,
          category: 'rent',
          date: at(y, m, p.rent[1] + Math.floor(rnd() * 2)),
          amount: p.rent[0],
        });
      if (p.parts) {
        for (const day of [5, 20])
          rows.push({ user: p.user, category: 'loan', date: at(y, m, day), amount: 150 });
        const total = Math.round(90 * (0.85 + rnd() * 0.3));
        const inParts = rnd() < 0.2;
        for (const day of inParts ? [8, 22] : [8])
          rows.push({
            user: p.user,
            category: 'utilities',
            date: at(y, m, day),
            amount: inParts ? total / 2 : total,
          });
      }
      if (p.bill && !p.weekend)
        rows.push({
          user: p.user,
          category: 'utilities',
          date: at(y, m, p.bill[1] + Math.floor(rnd() * 3) - 1),
          amount: Math.round(p.bill[0] * (0.8 + rnd() * 0.4)),
        });
      for (let day = 1; day <= D; day++) {
        if (rnd() < p.groceries / 7)
          rows.push({
            user: p.user,
            category: 'groceries',
            date: at(y, m, day),
            amount: Math.round(15 + rnd() * 45),
          });
        if (p.transport && rnd() < 0.7)
          rows.push({
            user: p.user,
            category: 'transport',
            date: at(y, m, day),
            amount: 2 + Math.round(rnd() * 4),
          });
        if (rnd() < p.leisure / 30)
          rows.push({
            user: p.user,
            category: 'leisure',
            date: at(y, m, day),
            amount: Math.round(20 + rnd() * 80),
          });
      }
    });
  }
  return rows;
}

const args = process.argv.slice(2);
if (process.argv[1] && process.argv[1].endsWith('forecast-backtest.mjs')) {
  const jsonAt = args.indexOf('--json');
  const rows = jsonAt >= 0 ? JSON.parse(readFileSync(args[jsonAt + 1], 'utf8')) : synthetic();
  const valueOf = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const sets = Number(valueOf('--sets') ?? 0);
  if (sets > 0) {
    const person = valueOf('--user');
    const wanted = (r) =>
      (!person || r.user === person) &&
      (!args.includes('--bills') || ['rent', 'utilities', 'loan'].includes(r.category));
    const runs = Array.from({ length: sets }, (_, i) =>
      backtest(synthetic(1000 + i * 7919).filter(wanted))
    );
    for (const [d, day] of DAYS.entries()) {
      for (const what of ['categoryMAE', 'totalMAE']) {
        const means = ['c2', 'c3', 'c4'].map((method) => {
          const mean = runs.reduce((sum, run) => sum + run[d][what][method], 0) / sets;
          return `${method} ${mean.toFixed(2)}`;
        });
        console.log(`day ${day} ${what}: ${means.join('  ')}`);
      }
    }
  } else if (args.includes('--emit-sql-rows')) {
    console.log(
      rows.map((r) => `('${r.user}','${r.category}','${r.date}'::date,${r.amount})`).join(',\n')
    );
  } else {
    console.log(JSON.stringify({ rows: rows.length, results: backtest(rows) }, null, 1));
  }
}
