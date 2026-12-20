/**
 * @jest-environment node
 *
 * The text of every push, in both languages, exactly as a device shows it: the
 * keys and values come from renderPushMessage, and the REAL ICU engine writes
 * them (in a child process, because use-intl is ESM only; see
 * src/lib/accountNotices/__tests__/noticeTexts.icu.test.ts).
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';

type Call = [key: string, values: Record<string, string | number>];
const mockCalls: Call[] = [];
// Records what is asked for, and leaves a mark to replace with the real text.
jest.mock('next-intl', () => ({
  createTranslator:
    () =>
    (key: string, values: Call[1] = {}) =>
      `[${mockCalls.push([key, values]) - 1}]`,
}));

import { renderPushMessage, type PushMessage } from '@/lib/push/pushText';
import type { SupportedLocale } from '@/i18n/config';
import { asStoredName } from '@/lib/categories/categoryName';
import type { NudgePayload } from '@/types/database.types';

const ROOT = path.resolve(__dirname, '../../../..');
const RENDER = `
import { createTranslator } from 'use-intl/core';
import { readFileSync } from 'node:fs';
const [locale, file, calls] = [process.argv[1], process.argv[2], JSON.parse(process.argv[3])];
const errors = [];
const t = createTranslator({ locale, messages: JSON.parse(readFileSync(file, 'utf8')), onError: (e) => errors.push(String(e)) });
process.stdout.write(JSON.stringify({ texts: calls.map(([key, values]) => t(key, values)), errors }));
`;

const nudge = (extra: Partial<NudgePayload>): PushMessage => ({
  event: 'nudge',
  nudge: {
    categoryId: 'c',
    categoryName: asStoredName('Храна'),
    severity: 'approaching',
    currentMonthTotal: 212.5,
    historicalAvg: 250,
    pctOfAvg: 85,
    budgetSource: 'explicit',
    affectedGoalName: null,
    currency: 'EUR',
    pendingCount: 0,
    ...extra,
  },
});
const over = { severity: 'exceeded', currentMonthTotal: 1300.4, pctOfAvg: 520 } as const;
const usual = { budgetSource: 'historical_average' } as const;

const PUSHES: Record<string, PushMessage> = {
  'near the budget': nudge({}),
  'near the usual spend, with a goal': nudge({ ...usual, affectedGoalName: 'Море' }),
  'over the budget': nudge(over),
  'over the usual spend': nudge({ ...over, ...usual }),
  'a default category': nudge({ categoryName: asStoredName('Dining'), categoryKey: 'dining' }),
  'goal milestone': { event: 'goal_milestone', percent: 50, goal: 'Море' },
  'welcome back': { event: 'welcome_back' },
  'one badge': { event: 'achievements', count: 1 },
  'two badges': { event: 'achievements', count: 2 },
  'weekly digest': { event: 'weekly_digest' },
  invited: { event: 'invited', household: 'Вкъщи' },
  'invited, name not known': { event: 'invited', household: null },
  'member joined': { event: 'member_joined', email: 'a@x.test' },
  removed: { event: 'removed_from_household', household: 'Вкъщи' },
  'removed, name not known': { event: 'removed_from_household', household: null },
  test: { event: 'test' },
};

function render(locale: SupportedLocale): Record<string, string[]> {
  mockCalls.length = 0;
  const marked = Object.entries(PUSHES).map(([name, message]) => {
    const { title, body } = renderPushMessage(locale, message)!;
    return [name, [title, body]] as const;
  });
  const file = path.join(ROOT, 'messages', `${locale}.json`);
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', RENDER, locale, file, JSON.stringify(mockCalls)],
    { cwd: ROOT, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const { texts, errors } = JSON.parse(out) as { texts: string[]; errors: string[] };
  expect(errors).toEqual([]); // a missing key or bad ICU is an error, not a key path
  return Object.fromEntries(
    marked.map(([name, parts]) => [
      name,
      // No-break spaces (between a number and its currency) read as spaces here.
      parts.map((part) =>
        part.replace(/\[(\d+)\]/g, (_, i) => texts[Number(i)]!).replace(/\u00a0/g, ' ')
      ),
    ])
  );
}

/** All but the one that has its own test. */
const rest = (texts: Record<string, string[]>) =>
  Object.fromEntries(Object.entries(texts).filter(([name]) => name !== 'a default category'));

test('a default category has the name the recipient sees in the app', () => {
  const name = 'a default category';
  expect(render('bg')[name]).toEqual([
    'Разходи за „Храна“: 85%',
    'Използвали сте 85% от месечния си бюджет за „Храна“ (212,50 € от 250,00 €).',
  ]);
  expect(render('en')[name]![0]).toBe('Dining spending at 85%');
});

test('a nudge says which amounts its total misses, before the goal (T10)', () => {
  const name = 'with amounts waiting';
  const missing = (pendingCount: number) => {
    PUSHES[name] = nudge({ ...over, pendingCount, affectedGoalName: 'Море' });
    try {
      return [render('bg')[name]![1], render('en')[name]![1]];
    } finally {
      delete PUSHES[name];
    }
  };
  const [one, oneEn] = missing(1);
  expect(one).toContain('250,00 €. 1 сума все още не е преизчислена. Ако следите');
  expect(oneEn).toContain('€250.00. 1 amount not yet converted. Keeping an eye');
  expect(missing(3)[0]).toContain('3 суми все още не са преизчислени.');
});

test('English', () => {
  expect(rest(render('en'))).toMatchInlineSnapshot(`
    {
      "goal milestone": [
        "50% reached!",
        ""Море" has reached 50% of its target.",
      ],
      "invited": [
        "Household invitation",
        "You've been invited to join Вкъщи.",
      ],
      "invited, name not known": [
        "Household invitation",
        "You've been invited to join a household.",
      ],
      "member joined": [
        "New household member",
        "a@x.test joined your household.",
      ],
      "near the budget": [
        "Храна spending at 85%",
        "You've used 85% of your Храна budget for the month (€212.50 of €250.00).",
      ],
      "near the usual spend, with a goal": [
        "Храна spending at 85%",
        "You've spent 85% of what you usually spend on Храна in a month (€212.50 of about €250.00). Keeping an eye on this may help with your Море goal.",
      ],
      "one badge": [
        "Achievement unlocked!",
        "You earned a new badge — see it in Settings.",
      ],
      "over the budget": [
        "Храна spending exceeded your budget",
        "You've spent €1,300.40 in Храна this month — your budget is €250.00.",
      ],
      "over the usual spend": [
        "Храна spending exceeded your usual amount",
        "You've spent €1,300.40 in Храна this month — your usual monthly average is €250.00.",
      ],
      "removed": [
        "Household access removed",
        "You've been removed from Вкъщи.",
      ],
      "removed, name not known": [
        "Household access removed",
        "You've been removed from your household.",
      ],
      "test": [
        "Smart Budget",
        "Test notification — your notifications are working! 🎉",
      ],
      "two badges": [
        "Achievement unlocked!",
        "You earned 2 new badges — see them in Settings.",
      ],
      "weekly digest": [
        "Your weekly digest is ready",
        "See how last week went and what to watch this week.",
      ],
      "welcome back": [
        "Your streak is waiting",
        "We saved your progress — log a transaction to pick up where you left off.",
      ],
    }
  `);
});

test('Bulgarian', () => {
  expect(rest(render('bg'))).toMatchInlineSnapshot(`
    {
      "goal milestone": [
        "Достигнати 50%!",
        "Целта „Море“ достигна 50% от целевата сума.",
      ],
      "invited": [
        "Покана за домакинство",
        "Поканени сте да се присъедините към „Вкъщи“.",
      ],
      "invited, name not known": [
        "Покана за домакинство",
        "Поканени сте да се присъедините към домакинство.",
      ],
      "member joined": [
        "Нов член на домакинството",
        "a@x.test се присъедини към домакинството ви.",
      ],
      "near the budget": [
        "Разходи за „Храна“: 85%",
        "Използвали сте 85% от месечния си бюджет за „Храна“ (212,50 € от 250,00 €).",
      ],
      "near the usual spend, with a goal": [
        "Разходи за „Храна“: 85%",
        "Похарчили сте 85% от обичайното за месец в категория „Храна“ (212,50 € от около 250,00 €). Ако следите тези разходи, това може да помогне за целта „Море“.",
      ],
      "one badge": [
        "Отключено постижение!",
        "Спечелихте нова значка. Вижте я в настройките.",
      ],
      "over the budget": [
        "„Храна“: над бюджета",
        "Този месец сте похарчили 1300,40 € в категория „Храна“. Бюджетът ви е 250,00 €.",
      ],
      "over the usual spend": [
        "„Храна“: над обичайното",
        "Този месец сте похарчили 1300,40 € в категория „Храна“. Обичайно харчите средно 250,00 € на месец.",
      ],
      "removed": [
        "Вече нямате достъп до домакинството",
        "Премахнати сте от домакинството „Вкъщи“.",
      ],
      "removed, name not known": [
        "Вече нямате достъп до домакинството",
        "Премахнати сте от домакинството си.",
      ],
      "test": [
        "Smart Budget",
        "Тестово известие: известията ви работят! 🎉",
      ],
      "two badges": [
        "Отключено постижение!",
        "Спечелихте 2 нови значки. Вижте ги в настройките.",
      ],
      "weekly digest": [
        "Седмичният ви обзор е готов",
        "Вижте как мина миналата седмица и какво да следите тази.",
      ],
      "welcome back": [
        "Серията ви чака",
        "Запазихме напредъка ви. Запишете транзакция, за да продължите оттам, докъдето стигнахте.",
      ],
    }
  `);
});
