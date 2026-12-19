/**
 * @jest-environment node
 *
 * The PDF's currency notes (T7, T10) as a reader sees them, in both languages: the
 * keys and values come from reportNotes, and the REAL ICU engine writes them (in a
 * child process, because use-intl is ESM only; see pushText.icu.test.ts).
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { reportNotes } from '@/lib/services/exportService';
import type { SupportedLocale } from '@/i18n/config';

const ROOT = path.resolve(__dirname, '../../../..');
const RENDER = `
import { createTranslator } from 'use-intl/core';
import { readFileSync } from 'node:fs';
const [locale, file, calls] = [process.argv[1], process.argv[2], JSON.parse(process.argv[3])];
const errors = [];
const t = createTranslator({ locale, messages: JSON.parse(readFileSync(file, 'utf8')), onError: (e) => errors.push(String(e)) });
process.stdout.write(JSON.stringify({ texts: calls.map(([key, values]) => t(key, values)), errors }));
`;

type Call = [string, Record<string, string | number>];

function notes(locale: SupportedLocale, pendingCount: number, currencies = ['EUR', 'USD']) {
  const calls: Call[] = [];
  const record =
    (namespace: string) =>
    (key: string, values: Call[1] = {}) =>
      `[${calls.push([`${namespace}.${key}`, values]) - 1}]`;
  const marked = reportNotes(
    { baseCurrency: 'EUR', currencies, pendingCount },
    record('exports'),
    record('common')
  );
  const out = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      RENDER,
      locale,
      path.join(ROOT, 'messages', `${locale}.json`),
      JSON.stringify(calls),
    ],
    { cwd: ROOT, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const { texts, errors } = JSON.parse(out) as { texts: string[]; errors: string[] };
  expect(errors).toEqual([]);
  return marked.map((m) => m.replace(/\[(\d+)\]/g, (_, i) => texts[Number(i)]!));
}

test('Bulgarian: the currencies line, and one / several not converted', () => {
  const line =
    'Валути: EUR, USD. Сумите в други валути са преизчислени в EUR по курса от деня, в който са въведени.';
  expect(notes('bg', 0)).toEqual([line]);
  expect(notes('bg', 1)).toEqual([line, '1 сума все още не е преизчислена']);
  expect(notes('bg', 2)).toEqual([line, '2 суми все още не са преизчислени']);
});

test('English: the currencies line, and one / several not converted', () => {
  const line =
    'Currencies: EUR, USD. Amounts in other currencies are converted to EUR at the rate of the day they were entered.';
  expect(notes('en', 0)).toEqual([line]);
  expect(notes('en', 1)).toEqual([line, '1 amount not yet converted']);
  expect(notes('en', 2)).toEqual([line, '2 amounts not yet converted']);
});

test('a month with no transactions still names the currency of its amounts', () => {
  expect(notes('en', 0, [])[0]).toMatch(/^Currencies: EUR\. /);
});
