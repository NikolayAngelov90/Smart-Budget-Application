/**
 * Where categories stand next to each other to be compared or chosen, two equal names
 * must not look the same (Phase D). Seen on the screen, 2026-12-11: "This month vs last"
 * had three rows called „Храна“.
 */
import { render } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { useLocale } from 'next-intl';
import { asStoredName } from '@/lib/categories/categoryName';
import { AnnualizedProjections } from '@/components/ai/AnnualizedProjections';
import { BudgetForecast } from '@/components/ai/BudgetForecast';
import { RecoveryPlan } from '@/components/ai/RecoveryPlan';
import { WeeklyDigestCard } from '@/components/ai/WeeklyDigestCard';
import { CategoryMenu } from '@/components/categories/CategoryMenu';
import { MonthOverMonth } from '@/components/dashboard/MonthOverMonth';
import { CombinedSpendingCard } from '@/components/household/CombinedSpendingCard';

const mockAnswer: Record<string, unknown> = {};
const mockHook = (name: string) => () => mockAnswer[name];
jest.mock('@/lib/hooks/useAnnualizedProjections', () => ({
  useAnnualizedProjections: () => mockHook('projections')(),
}));
jest.mock('@/lib/hooks/useBudgetForecast', () => ({
  useBudgetForecast: () => mockHook('forecast')(),
}));
jest.mock('@/lib/hooks/useRecoveryPlan', () => ({ useRecoveryPlan: () => mockHook('plan')() }));
jest.mock('@/lib/hooks/useMonthOverMonth', () => ({
  useMonthOverMonth: () => mockHook('changes')(),
}));
jest.mock('@/lib/hooks/useHouseholdCategoryTotals', () => ({
  useHouseholdCategoryTotals: () => mockHook('totals')(),
}));
jest.mock('@/lib/hooks/useWeeklyDigest', () => ({ useWeeklyDigest: () => mockHook('digest')() }));
jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: { currency_format: 'EUR' } }),
}));

const rows = [
  { id: 'ours', name: 'Dining', key: 'dining', isOwn: true },
  { id: 'typed', name: 'Храна', key: null, isOwn: true },
  { id: 'shared', name: 'Dining', key: 'dining', isOwn: false },
] as const;
/** The three categories, in the snake_case shape, with whatever else a row needs. */
const list = (extra: object) =>
  rows.map((r) => ({
    category_id: r.id,
    category_name: asStoredName(r.name),
    category_key: r.key,
    isOwn: r.isOwn,
    category_color: '#f00',
    ...extra,
  }));
const named = rows.map((r) => ({
  id: r.id,
  category_id: r.id,
  name: asStoredName(r.name),
  system_key: r.key,
  isOwn: r.isOwn,
  color: '#f00',
  type: 'expense' as const,
}));

beforeEach(() => {
  (useLocale as jest.Mock).mockReturnValue('bg');
  mockAnswer.projections = {
    projections: list({
      monthly_avg: 10,
      annual_projection: 120,
      transaction_count: 3,
      is_recurring: false,
      trend: 'stable',
      trend_percentage: 0,
    }),
    hasEnoughData: true,
    months_analyzed: 3,
    isLoading: false,
  };
  mockAnswer.forecast = {
    forecasts: list({
      spent_so_far: 10,
      projected_eom: 30,
      historical_avg: 20,
      is_at_risk: false,
      days_elapsed: 10,
      days_in_month: 30,
      budget_amount: 40,
      budget_source: 'explicit',
    }),
    hasCurrentMonthData: true,
    isLoading: false,
  };
  mockAnswer.plan = {
    plan: {
      plan: { id: 'p', start_date: '2026-12-01', end_date: '2026-12-31', targets: [] },
      days_elapsed: 5,
      days_remaining: 25,
      categories: list({
        current_spend: 5,
        monthly_target: 50,
        on_track: true,
        pct_of_target: 10,
      }),
    },
    canGenerate: false,
    isLoading: false,
    generate: jest.fn(),
    dismiss: jest.fn(),
  };
  mockAnswer.changes = {
    data: {
      currentMonth: '2026-12',
      changes: rows.map((r) => ({
        categoryId: r.id,
        categoryName: asStoredName(r.name),
        categoryKey: r.key,
        isOwn: r.isOwn,
        categoryColor: '#f00',
        currentAmount: 20,
        previousAmount: 10,
        percentChange: 100,
        absoluteChange: 10,
        direction: 'increase',
      })),
    },
    isLoading: false,
    mutate: jest.fn(),
  };
  mockAnswer.totals = {
    totals: list({ visibility_level: 'shared', total: 5 }),
    isLoading: false,
  };
  mockAnswer.digest = {
    digest: {
      week_start: '2026-11-30',
      week_end: '2026-12-06',
      total_spending: 15,
      previous_week_spending: 10,
      spending_change_pct: 50,
      currency: 'EUR',
      top_categories: named.map((c) => ({ ...c, total: 5 })),
    },
    isLoading: false,
  };
});
afterEach(() => (useLocale as jest.Mock).mockReturnValue('en'));

test.each([
  ['the change against last month', <MonthOverMonth key="x" />],
  ['the forecast', <BudgetForecast key="x" />],
  ['the yearly projections', <AnnualizedProjections key="x" />],
  ['the recovery plan', <RecoveryPlan key="x" />],
  ['the weekly digest', <WeeklyDigestCard key="x" />],
  ['the household total', <CombinedSpendingCard key="x" />],
  ['the category picker', <CategoryMenu key="x" categories={named} onChange={jest.fn()} />],
])('%s', (_what, card) => {
  const { container } = render(<ChakraProvider>{card}</ChakraProvider>);
  const texts = [...container.querySelectorAll('p, span, td')].map((e) => e.textContent?.trim());
  const menu = [...document.querySelectorAll('[role=menuitem]')].map((e) => e.textContent?.trim());
  const names = [...texts, ...menu].filter((text) => /^Храна/.test(text ?? ''));
  expect([...new Set(names)].sort()).toEqual(['Храна', 'Храна (обща)', 'Храна (стандартна)']);
});
