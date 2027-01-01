/**
 * The household hub in BULGARIAN, through the real next-intl (17-7). The other page tests run on
 * the mock with the English messages, so a Bulgarian text in the wrong place would pass there:
 * "you are the admin" told to an ordinary member was fault A8 of the audit.
 */
import { ChakraProvider } from '@chakra-ui/react';
import { render, screen } from '@testing-library/react';
import bg from '../../../../messages/bg.json';
import { useAllowance } from '@/lib/hooks/useAllowance';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { useHouseholdCategoryTotals } from '@/lib/hooks/useHouseholdCategoryTotals';
import { useHouseholdGoals } from '@/lib/hooks/useHouseholdGoals';
import { useHouseholdMembers } from '@/lib/hooks/useHouseholdMembers';
import HouseholdPage from '../page';

jest.unmock('next-intl');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');
jest.mock('@/lib/hooks/useHousehold');
jest.mock('@/lib/hooks/useHouseholdCategoryTotals');
jest.mock('@/lib/hooks/useHouseholdMembers');
jest.mock('@/lib/hooks/useHouseholdGoals');
jest.mock('@/lib/hooks/useAllowance');
jest.mock('@/components/household/HouseholdCreateCard', () => ({
  HouseholdCreateCard: () => null,
}));

const plain = (text: string | null) => (text ?? '').replace(/\s/g, ' ');

/** The summary's text, and the title and value of each row. */
function hub(role: 'admin' | 'member', count: number, preset: string | null) {
  const many = Array(count).fill({});
  const idle = { isLoading: false, error: undefined, mutate: jest.fn() };
  const as = (hook: unknown, value: object) =>
    (hook as jest.Mock).mockReturnValue({ ...idle, ...value });
  as(useHousehold, { isKnown: true, household: { id: 'h', name: 'Нашият дом', role, preset } });
  as(useHouseholdMembers, { members: many });
  as(useHouseholdGoals, { goals: many });
  as(useHouseholdCategoryTotals, {
    totals: [{ category_id: 'c', total: 250 }],
    baseCurrency: 'EUR',
    pendingCount: 0,
  });
  as(useAllowance, {
    status: { allowance: { household_id: 'h', monthly_amount: 150, currency: 'EUR' } },
  });
  render(
    <NextIntlClientProvider locale="bg" messages={bg}>
      <ChakraProvider>
        <HouseholdPage />
      </ChakraProvider>
    </NextIntlClientProvider>
  );
  const summary = screen.getByText('Нашият дом').parentElement!;
  return {
    summary: [...summary.querySelectorAll('p, dt, dd')].map((el) => plain(el.textContent)),
    rows: [...document.querySelectorAll('[data-hub-row]')].map((row) => [
      row.querySelector('p')!.textContent,
      plain(row.querySelector('p')!.parentElement!.nextElementSibling?.textContent ?? null),
    ]),
  };
}

it('the admin, with one of each', () => {
  expect(hub('admin', 1, 'roommates')).toEqual({
    summary: [
      'Нашият дом',
      'Вие сте администратор на това домакинство',
      'Членове',
      '1',
      'Общи разходи този месец',
      '250,00 €',
    ],
    rows: [
      ['Разходи и анализи', ''],
      ['Членове и покани', '1 член'],
      ['Споделяне и прозрачност', 'Съквартиранти'],
      ['Джобни и вноски', 'Джобни: 150 €'],
      ['Общи цели', '1 цел'],
    ],
  });
});

it('an ordinary member, and more than one', () => {
  const seen = hub('member', 2, 'newlyweds');
  expect(seen.summary[1]).toBe('Вие сте член на това домакинство');
  expect(seen.rows.map(([, value]) => value)).toEqual([
    '',
    '2 члена',
    'Младоженци',
    'Джобни: 150 €',
    '2 цели',
  ]);
});

it.each([
  ['partners', 'Партньори'],
  ['custom', 'По избор'],
])('the preset %s is „%s“', (preset, name) => {
  expect(hub('member', 2, preset).rows[2]![1]).toBe(name);
});

it('the texts Niki gave on 2027-01-01', () => {
  hub('admin', 1, null);
  expect(
    screen.getByText('Общи разходи по категории и анализи за домакинството')
  ).toBeInTheDocument();
  expect(screen.getByText('Цели, за които спестявате заедно')).toBeInTheDocument();
});
