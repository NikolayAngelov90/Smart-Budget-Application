/**
 * @jest-environment node
 *
 * The sentences the server used to write in English (Phase B, PR 7), in both
 * languages, exactly as a person reads them: the REAL ICU engine writes them, in a
 * child process (see src/lib/push/__tests__/pushText.icu.test.ts).
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { SupportedLocale } from '@/i18n/config';
import { asStoredName } from '@/lib/categories/categoryName';
import { digestHighlight } from '@/lib/utils/digestHighlight';
import { householdInsightText } from '@/lib/utils/householdInsightText';
import { getLocalizedInsightText } from '@/lib/utils/insightText';
import type { HouseholdInsight, Insight } from '@/types/database.types';

const ROOT = path.resolve(__dirname, '../../../..');
const RENDER = `
import { createTranslator } from 'use-intl/core';
import { readFileSync } from 'node:fs';
const [locale, file, calls] = [process.argv[1], process.argv[2], JSON.parse(process.argv[3])];
const errors = [];
const t = createTranslator({ locale, messages: JSON.parse(readFileSync(file, 'utf8')), onError: (e) => errors.push(String(e)) });
process.stdout.write(JSON.stringify({ texts: calls.map(([key, values]) => t(key, values)), errors }));
`;
type Values = Record<string, string | number>;
type T = (key: string, values?: Values) => string;

const dining = { category_name: asStoredName('Dining'), category_key: 'dining' as const };
const own = { category_name: asStoredName('Море') };

const household = (
  type: HouseholdInsight['type'],
  percent_change: number,
  category: HouseholdInsight['metadata'] = {}
): HouseholdInsight => ({
  type,
  metadata: { ...category, current_amount: 1200, previous_amount: 1000, percent_change },
});
const insight = (type: Insight['type'], metadata: object) =>
  ({ type, title: 'STORED', description: 'STORED', metadata }) as unknown as Insight;
const digest = (change: number, before: number, top: number, total = 200) => ({
  total_spending: total,
  previous_week_spending: before,
  spending_change_pct: change,
  top_categories: top ? [{ ...dining, category_id: 'c', total: top, pct: 0 }] : [],
  currency: 'EUR',
});

type Digest = Parameters<typeof digestHighlight>[0];

function write(locale: SupportedLocale) {
  const calls: [string, Values][] = [];
  const t =
    (namespace: string): T =>
    (key, values = {}) =>
      `[${calls.push([`${namespace}.${key}`, values]) - 1}]`;
  const ofHousehold = (i: HouseholdInsight) =>
    Object.values(householdInsightText(i, t('householdInsights'), 'EUR', locale));
  const ofInsight = (i: Insight) =>
    Object.values(getLocalizedInsightText(i, t('insights'), 'EUR', locale));
  const ofDigest = (d: object) => [digestHighlight(d as Digest, t('digest'), locale)];

  const marked: Record<string, string[]> = {
    'household, up': ofHousehold(household('household_spend_change', 20)),
    'household, down': ofHousehold(household('household_spend_change', -20)),
    'category, up': ofHousehold(household('household_category_change', 20, dining)),
    'category, down': ofHousehold(household('household_category_change', -20, own)),
    anomaly: ofInsight(
      insight('spending_anomaly', {
        ...dining,
        current_amount: 480,
        two_month_average: 300,
        percent_above_baseline: 60,
      })
    ),
    'new at the top': ofInsight(
      insight('new_high_spend_category', { ...dining, current_amount: 280 })
    ),
    'digest, up': ofDigest(digest(25.4, 160, 90)),
    'digest, down': ofDigest(digest(-40, 333, 90)),
    'digest, one category': ofDigest(digest(0, 200, 101)),
    'digest, only the total': ofDigest(digest(0, 200, 100)),
    'digest, nothing spent the week before': ofDigest(digest(100, 0, 90)),
    'digest, without categories': ofDigest(digest(25, 160, 0)),
    'budget calculation': [t('insights')('meta_calculation', { average: '250,00 €' })],
    'invitation, name not known': [t('invitations')('invitedToJoinNoName')],
  };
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
  return Object.fromEntries(
    Object.entries(marked).map(([name, parts]) => [
      name,
      parts.map((part) =>
        part.replace(/\[(\d+)\]/g, (_, i) => texts[Number(i)]!).replace(/\u00a0/g, ' ')
      ),
    ])
  );
}

test('English', () =>
  expect(write('en')).toMatchInlineSnapshot(`
    {
      "anomaly": [
        "Dining spending is 60% above your recent average",
        "€480.00 this month, against an average of €300.00 in the two months before. Worth keeping an eye on; there's nothing you need to do yet.",
      ],
      "budget calculation": [
        "An average of 250,00 € a month over 3 full months, plus 10%",
      ],
      "category, down": [
        "Your household spent 20% less on Море this month",
        "€1,200.00 so far this month, against €1,000.00 in the same days of last month. Nice, keep it up!",
      ],
      "category, up": [
        "Your household spent 20% more on Dining this month",
        "€1,200.00 so far this month, against €1,000.00 in the same days of last month. Worth a quick chat about whether that fits the plan.",
      ],
      "digest, down": [
        "Spending went down by 40% against the week before. Well done!",
      ],
      "digest, nothing spent the week before": [
        "You spent €200.00 that week.",
      ],
      "digest, one category": [
        "Dining made up more than half of your spending that week.",
      ],
      "digest, only the total": [
        "You spent €200.00 that week.",
      ],
      "digest, up": [
        "Spending went up by 25% against the week before. Take a look at Dining, your biggest category.",
      ],
      "digest, without categories": [
        "You spent €200.00 that week.",
      ],
      "household, down": [
        "Your household's shared spending is 20% lower than at this point last month",
        "€1,200.00 so far this month, against €1,000.00 in the same days of last month.",
      ],
      "household, up": [
        "Your household's shared spending is 20% higher than at this point last month",
        "€1,200.00 so far this month, against €1,000.00 in the same days of last month.",
      ],
      "invitation, name not known": [
        "You've been invited to join a household.",
      ],
      "new at the top": [
        "Dining is now one of your top spending categories",
        "You've spent €280.00 on it this month. In the two months before, it wasn't in your top five.",
      ],
    }
  `));
test('Bulgarian', () =>
  expect(write('bg')).toMatchInlineSnapshot(`
    {
      "anomaly": [
        "Разходите за „Храна“ са с 60% над средното ви за последните два месеца",
        "480,00 € този месец, а средно за предходните два месеца бяха 300,00 €. Добре е да ги следите, но засега не е нужно да правите нищо.",
      ],
      "budget calculation": [
        "Средно 250,00 € на месец за 3 пълни месеца, плюс 10%",
      ],
      "category, down": [
        "Домакинството похарчи с 20% по-малко за „Море“ този месец",
        "1200,00 € досега този месец, а за същите дни на миналия бяха 1000,00 €. Чудесно, продължавайте така!",
      ],
      "category, up": [
        "Домакинството похарчи с 20% повече за „Храна“ този месец",
        "1200,00 € досега този месец, а за същите дни на миналия бяха 1000,00 €. Струва си да обсъдите дали това се вписва в плана.",
      ],
      "digest, down": [
        "Разходите намаляха с 40% спрямо предходната седмица. Браво!",
      ],
      "digest, nothing spent the week before": [
        "През седмицата сте похарчили 200,00 €.",
      ],
      "digest, one category": [
        "„Храна“ е повече от половината от разходите ви за седмицата.",
      ],
      "digest, only the total": [
        "През седмицата сте похарчили 200,00 €.",
      ],
      "digest, up": [
        "Разходите се увеличиха с 25% спрямо предходната седмица. Погледнете „Храна“, най-голямата ви категория.",
      ],
      "digest, without categories": [
        "През седмицата сте похарчили 200,00 €.",
      ],
      "household, down": [
        "Общите разходи на домакинството са с 20% по-ниски, отколкото по това време миналия месец",
        "1200,00 € досега този месец, а за същите дни на миналия бяха 1000,00 €.",
      ],
      "household, up": [
        "Общите разходи на домакинството са с 20% по-високи, отколкото по това време миналия месец",
        "1200,00 € досега този месец, а за същите дни на миналия бяха 1000,00 €.",
      ],
      "invitation, name not known": [
        "Поканени сте да се присъедините към домакинство.",
      ],
      "new at the top": [
        "„Храна“ вече е сред категориите, за които харчите най-много",
        "Този месец сте похарчили 280,00 € за нея. През предходните два месеца не беше сред първите пет.",
      ],
    }
  `));

test('no percentage against a week without spending', () => {
  for (const locale of ['en', 'bg'] as const) {
    const texts = write(locale);
    expect(texts['digest, nothing spent the week before']!.join()).not.toContain('%');
    expect(texts['digest, up']!.join()).toContain('25%'); // control
  }
});

test('two shared categories with one name are told apart', () => {
  const say: T = (_key, values) => String(values?.category);
  const both = [true, false].map((isOwn) =>
    household('household_category_change', 20, { ...dining, isOwn })
  );
  expect(both.map((i) => householdInsightText(i, say, 'EUR', 'bg', both).title)).toEqual([
    'Храна',
    'Храна (обща)',
  ]);
});
