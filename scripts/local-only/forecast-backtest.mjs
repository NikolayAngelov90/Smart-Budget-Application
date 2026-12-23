#!/usr/bin/env node
/**
 * The end-of-month forecast, old method against the proposed one, on past months (2026-12-24).
 *
 *   node scripts/local-only/forecast-backtest.mjs                 synthetic people (seeded RNG)
 *   node scripts/local-only/forecast-backtest.mjs --json rows.json  rows exported elsewhere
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
 * Scored at days 5, 15 and 25 of each month that has 3 months of history before it: the
 * absolute error per category-month, and per person-month on the total.
 */
import { readFileSync } from 'node:fs';

const DAYS = [5, 15, 25];
const MIN_DAY = 5;
const FREQUENT_DAYS = 3;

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
    DAYS.map((d) => [d, { cat: { old: [], new: [], b: [] }, total: { old: [], new: [], b: [] } }])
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
          if (actual === 0 && old === 0 && neu === 0 && b === 0) continue;
          score[d].cat.old.push(Math.abs(old - actual));
          score[d].cat.new.push(Math.abs(neu - actual));
          score[d].cat.b.push(Math.abs(b - actual));
          sumOld += old;
          sumNew += neu;
          sumB += b;
          sumActual += actual;
        }
        if (sumActual === 0 && sumOld === 0 && sumNew === 0 && sumB === 0) continue;
        score[d].total.old.push(Math.abs(sumOld - sumActual));
        score[d].total.new.push(Math.abs(sumNew - sumActual));
        score[d].total.b.push(Math.abs(sumB - sumActual));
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
    },
    categoryMedianAE: {
      old: r2(median(score[d].cat.old)),
      new: r2(median(score[d].cat.new)),
      b: r2(median(score[d].cat.b)),
    },
    personMonths: score[d].total.old.length,
    totalMAE: {
      old: r2(mean(score[d].total.old)),
      new: r2(mean(score[d].total.new)),
      b: r2(mean(score[d].total.b)),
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
  ];
  for (const p of people) {
    months.forEach(([y, m], i) => {
      if (p.from && i < p.from) return;
      const D = daysIn(y, m);
      if (p.rent)
        rows.push({
          user: p.user,
          category: 'rent',
          date: at(y, m, p.rent[1] + Math.floor(rnd() * 2)),
          amount: p.rent[0],
        });
      if (p.bill)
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
  if (args.includes('--emit-sql-rows')) {
    console.log(
      rows.map((r) => `('${r.user}','${r.category}','${r.date}'::date,${r.amount})`).join(',\n')
    );
  } else {
    console.log(JSON.stringify({ rows: rows.length, results: backtest(rows) }, null, 1));
  }
}
