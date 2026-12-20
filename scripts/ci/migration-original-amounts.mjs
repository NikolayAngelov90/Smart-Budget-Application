#!/usr/bin/env node
/**
 * A migration never adds up ORIGINAL amounts (Niki, 2026-12-17; spec 7.6).
 *
 * `amount` is what the person typed, in whatever currency they typed it. Adding such
 * amounts up adds dollars to euro: the household totals did, and 12 USD counted as
 * 12 EUR. What may be added is an amount STORED in one currency:
 *
 *     base_amount        in the person's base currency
 *     household_amount   in the household owner's
 *     goal_amount        in the goal's
 *
 * So SUM or AVG over something that names a column called `amount`, and + or - next to
 * one, is a problem. TypeScript has the same rule in the lint: no type reaches SQL.
 *
 * AN EXCEPTION says why, on the same line or the line above:
 *
 *     -- original-amount-ok: <a reason a reviewer can check against the code>
 *
 * OUTSIDE ITS REACH, so its 0 is not full coverage:
 *   - an amount renamed first (SELECT amount AS x ... SUM(x));
 *   - SQL built in a string and run with EXECUTE;
 *   - SUM(t) over a whole row, or a function that adds up elsewhere.
 *
 * Only migrations newer than FIRST_CHECKED, the one that added the stored amounts: the
 * older ones are frozen, and what they left behind has been replaced since.
 *
 *   node scripts/ci/migration-original-amounts.mjs      checks supabase/migrations/
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = 'supabase/migrations';

export const FIRST_CHECKED = '20261217100000';
const MIN_REASON = 15;

/** The same text with comments and strings blanked out, so positions and lines stay. */
export function codeOnly(sql) {
  return sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, (m) =>
    m.replace(/[^\n]/g, ' ')
  );
}

/** A column called exactly `amount`: t.amount, "amount", NEW.amount; not base_amount. */
const AMOUNT = String.raw`(?:"?[A-Za-z_]\w*"?\s*\.\s*)?"?(?<![\w$])amount(?![\w$])"?`;

/** The text inside the parenthesis that opens at `open`. */
function inside(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return code.slice(open + 1, i);
  }
  return code.slice(open + 1);
}

/** Positions where original amounts are added up. */
export function additions(sql) {
  const code = codeOnly(sql);
  const found = new Set();
  for (const m of code.matchAll(/\b(?:sum|avg)\s*\(/gi)) {
    if (new RegExp(AMOUNT, 'i').test(inside(code, m.index + m[0].length - 1))) found.add(m.index);
  }
  for (const m of code.matchAll(new RegExp(String.raw`[-+]\s*${AMOUNT}|${AMOUNT}\s*[-+]`, 'gi'))) {
    found.add(m.index);
  }
  return [...found].sort((a, b) => a - b);
}

/** Each problem: `file:line: <the line>`. */
export function problems(file, sql) {
  const lines = sql.split('\n');
  return additions(sql).flatMap((at) => {
    const line = sql.slice(0, at).split('\n').length;
    const reason = [lines[line - 1], lines[line - 2] ?? '']
      .map((l) => /--\s*original-amount-ok:\s*(.*)$/.exec(l)?.[1].trim())
      .find((r) => r !== undefined);
    if (reason !== undefined && reason.length >= MIN_REASON) return [];
    return [
      `${file}:${line}: ${lines[line - 1].trim()}\n` +
        (reason === undefined
          ? '  adds up original amounts, which may be in different currencies. Use base_amount, ' +
            'household_amount or goal_amount, or say why not: -- original-amount-ok: <reason>'
          : `  original-amount-ok needs a reason a reviewer can check (at least ${MIN_REASON} characters)`),
    ];
  });
}

export function checkedFiles(names) {
  return names.filter((n) => /^\d{14}_.*\.sql$/.test(n) && n.slice(0, 14) > FIRST_CHECKED).sort();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = checkedFiles(readdirSync(path.join(ROOT, DIR)));
  const found = files.flatMap((f) =>
    problems(`${DIR}/${f}`, readFileSync(path.join(ROOT, DIR, f), 'utf8'))
  );
  for (const p of found) console.error(`::error::${p}`);
  console.log(
    `original amounts in migrations: ${files.length} migration(s) after ${FIRST_CHECKED} checked, ${found.length} problem(s)`
  );
  process.exit(found.length ? 1 : 0);
}
