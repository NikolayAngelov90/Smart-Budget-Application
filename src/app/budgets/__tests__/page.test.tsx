/**
 * /budgets (17-5; spec section 3, D1, D2). The real page, BudgetHealthCard and the editor; the
 * gamification blocks are stubs that say they are there (they gate themselves and have their
 * own tests). What is pinned here:
 *  - the page holds the score, every budget WITH its editor, the comeback challenge and the
 *    achievements;
 *  - „Задай бюджет“ offers only your own expense categories that have no budget, and nothing
 *    until both lists are known (a list made before the budgets arrive would offer one that has
 *    a budget, and saving would overwrite it);
 *  - `/budgets?set=<id>` opens it on that category, once, and drops the parameter;
 *  - a save refreshes the budgets, the forecast and the score;
 *  - a failed load is not "no budgets": it offers Retry.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig } from 'swr';
import type { Category } from '@/types/category.types';
import type { BudgetSummary } from '@/types/database.types';
import { asStoredName } from '@/lib/categories/categoryName';
import BudgetsPage from '@/app/budgets/page';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));

const mockMutate = jest.fn(() => Promise.resolve());
jest.mock('swr', () => {
  const actual = jest.requireActual('swr');
  return { __esModule: true, ...actual, useSWRConfig: () => ({ mutate: mockMutate }) };
});

let mockBudgets: {
  data: { budgets: BudgetSummary[]; baseCurrency: string; pendingCount: number } | undefined;
  error: Error | undefined;
  isLoading: boolean;
  mutate: jest.Mock;
};
jest.mock('@/lib/hooks/useBudgets', () => ({
  BUDGETS_KEY: '/api/budgets',
  useBudgets: () => mockBudgets,
}));
jest.mock('@/components/dashboard/BudgetScoreRing', () => ({
  BudgetScoreRing: () => <div>stub: score</div>,
}));
jest.mock('@/components/dashboard/ComebackChallengeCard', () => ({
  ComebackChallengeCard: () => <div>stub: comeback</div>,
}));
jest.mock('@/components/settings/AchievementsSection', () => ({
  AchievementsSection: () => <div>stub: achievements</div>,
}));
const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: () => mockToast,
}));

const cat = (over: Partial<Category>): Category => ({
  id: 'c',
  user_id: 'u1',
  name: asStoredName('Cat'),
  color: '#0B5E4A',
  type: 'expense',
  is_predefined: false,
  household_id: null,
  isOwn: true,
  created_at: '2026-01-01T00:00:00Z',
  ...over,
});

const budget = (over: Partial<BudgetSummary> = {}): BudgetSummary => ({
  id: 'b1',
  category_id: 'food',
  category_name: asStoredName('Food'),
  category_color: '#48BB78',
  limit_amount: 300,
  spent: 120,
  remaining: 180,
  pct_used: 40,
  status: 'ok',
  ...over,
});

let mockCategories: Category[] | 'fail' | 'pending';
let fetchCalls: Array<{ url: string; init?: RequestInit }>;

beforeEach(() => {
  mockMutate.mockClear();
  mockToast.mockClear();
  fetchCalls = [];
  mockBudgets = {
    data: { budgets: [budget()], baseCurrency: 'EUR', pendingCount: 0 },
    error: undefined,
    isLoading: false,
    mutate: jest.fn(),
  };
  mockCategories = [
    cat({ id: 'food', name: asStoredName('Food') }),
    cat({ id: 'travel', name: asStoredName('Travel') }),
    cat({ id: 'bills', name: asStoredName('Bills') }),
    cat({ id: 'salary', name: asStoredName('Salary'), type: 'income' }),
    cat({ id: 'theirs', name: asStoredName('Theirs'), isOwn: false }),
  ];
  global.fetch = jest.fn((url: string, init?: RequestInit) => {
    fetchCalls.push({ url, init });
    if (url === '/api/categories') {
      if (mockCategories === 'pending') return new Promise(() => {});
      if (mockCategories === 'fail') return Promise.resolve({ ok: false, status: 500 });
      return Promise.resolve({ ok: true, json: async () => ({ data: mockCategories }) });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
  }) as unknown as typeof fetch;
  window.history.replaceState(null, '', '/budgets');
});

function renderPage() {
  return render(
    <ChakraProvider>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <BudgetsPage />
      </SWRConfig>
    </ChakraProvider>
  );
}

const setBudgetButton = () => screen.getByRole('button', { name: 'setBudget' });

describe('/budgets', () => {
  it('holds the score, every budget with its editor, the comeback challenge and the achievements', async () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'budgets.title' })).toBeInTheDocument();
    expect(screen.getByText('stub: score')).toBeInTheDocument();
    expect(screen.getByText('stub: comeback')).toBeInTheDocument();
    expect(screen.getByText('stub: achievements')).toBeInTheDocument();
    const food = screen.getByRole('group', { name: 'Food' });
    expect(within(food).getByRole('button', { name: 'edit' })).toBeInTheDocument();
    // This is the page budgets are managed on: no link to itself.
    expect(screen.queryByRole('link', { name: 'manageBudgets' })).not.toBeInTheDocument();
  });

  it('„Задай бюджет“ offers your own expense categories without a budget, by name', async () => {
    renderPage();
    await waitFor(() => expect(setBudgetButton()).toBeEnabled());
    fireEvent.click(setBudgetButton());
    const select = await screen.findByLabelText('transactions.category');
    const options = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    // The placeholder, then Bills and Travel; not Food (has a budget), income, or another's.
    expect(options).toEqual(['transactions.selectCategory', 'Bills', 'Travel']);
  });

  it('offers nothing until both the categories and the budgets are known', async () => {
    mockCategories = 'pending';
    const { unmount } = renderPage();
    expect(setBudgetButton()).toBeDisabled();
    unmount();

    mockCategories = [cat({ id: 'travel', name: asStoredName('Travel') })];
    mockBudgets = { ...mockBudgets, data: undefined, isLoading: true };
    renderPage();
    await waitFor(() => expect(fetchCalls.some((c) => c.url === '/api/categories')).toBe(true));
    expect(setBudgetButton()).toBeDisabled();
  });

  it('saves a new budget, then refreshes the budgets, the forecast and the score', async () => {
    renderPage();
    await waitFor(() => expect(setBudgetButton()).toBeEnabled());
    fireEvent.click(setBudgetButton());
    fireEvent.change(await screen.findByLabelText('transactions.category'), {
      target: { value: 'travel' },
    });
    fireEvent.change(await screen.findByPlaceholderText('0.00'), { target: { value: '12,50' } });
    fireEvent.click(screen.getByRole('button', { name: 'save' }));

    await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(3));
    const put = fetchCalls.find((c) => c.init?.method === 'PUT')!;
    expect(put.url).toBe('/api/budgets');
    expect(JSON.parse(put.init!.body as string)).toEqual({
      category_id: 'travel',
      limit_amount: 12.5,
    });
    const matchers = mockMutate.mock.calls.map(
      (call) => (call as unknown[])[0] as (k: string) => boolean
    );
    for (const key of [
      '/api/budgets?today=2026-12-25',
      '/api/dashboard/budget-forecast?today=2026-12-25',
      '/api/gamification/score?today=2026-12-25',
    ]) {
      expect(matchers.some((m) => m(key))).toBe(true);
    }
    expect(matchers.some((m) => m('/api/dashboard/stats'))).toBe(false);
  });

  it('`?set=<id>` opens „Задай бюджет“ on that category, once, and drops the parameter', async () => {
    window.history.replaceState(null, '', '/budgets?set=travel');
    renderPage();
    const select = (await screen.findByLabelText('transactions.category')) as HTMLSelectElement;
    expect(select.value).toBe('travel');
    expect(window.location.search).toBe('');
  });

  it('`?set=` for a category that already has a budget opens nothing', async () => {
    window.history.replaceState(null, '', '/budgets?set=food');
    renderPage();
    await waitFor(() => expect(setBudgetButton()).toBeEnabled());
    expect(screen.queryByLabelText('transactions.category')).not.toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('edits a budget: the amount is filled in; Save sends it, Clear removes it', async () => {
    renderPage();
    const food = screen.getByRole('group', { name: 'Food' });
    fireEvent.click(within(food).getByRole('button', { name: 'edit' }));
    const amount = (await screen.findByLabelText('monthlyLimitFor')) as HTMLInputElement;
    expect(amount.value).toBe('300.00');
    fireEvent.change(amount, { target: { value: '350' } });
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    await waitFor(() => expect(fetchCalls.some((c) => c.init?.method === 'PUT')).toBe(true));
    const put = fetchCalls.find((c) => c.init?.method === 'PUT')!;
    expect(JSON.parse(put.init!.body as string)).toEqual({
      category_id: 'food',
      limit_amount: 350,
    });

    fireEvent.click(within(food).getByRole('button', { name: 'edit' }));
    fireEvent.click(await screen.findByRole('button', { name: 'clear' }));
    await waitFor(() =>
      expect(
        fetchCalls.some((c) => c.init?.method === 'DELETE' && c.url === '/api/budgets/b1')
      ).toBe(true)
    );
  });

  it('a failed load is not "no budgets": it offers Retry', async () => {
    mockBudgets = { ...mockBudgets, data: undefined, error: new Error('500') };
    renderPage();
    expect(screen.getByTestId('budgets-error')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(mockBudgets.mutate).toHaveBeenCalled();
    expect(setBudgetButton()).toBeDisabled();
  });
});
