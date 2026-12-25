/**
 * The home page's four tiles (17-6): one live value each, nothing cut off.
 *  - Категории: the category and its amount on two lines (at 360 px „Транспорт ·“ broke after the
 *    dot), opening /insights/categories (Niki, 2026-12-25);
 *  - Бюджети: how many are over, or all within; the score as „Резултат: {score}“ (the full
 *    sentence was cut off) and only with gamification on; „Задай бюджет“ with no budget;
 *  - Анализи: the count of the last 7 days, „Няма нови“ for none.
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig } from 'swr';
import { HomeTiles, newInsightsKey } from '@/components/dashboard/HomeTiles';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
  useLocale: () => 'en',
}));

let mockCategories: Record<string, unknown>;
jest.mock('@/lib/insightsHub/useInsightsTopics', () => ({
  useCategoriesTopic: () => mockCategories,
  useForecastTopic: () => ({
    id: 'forecast',
    href: '/insights/forecast',
    title: 'hub.tile.forecast',
    isLoading: false,
    value: 'hub.tile.forecastValue(~1358 €)',
  }),
}));
let mockBudgets: { data?: { budgets: { status: string }[] }; isLoading: boolean };
jest.mock('@/lib/hooks/useBudgets', () => ({ useBudgets: () => mockBudgets }));
let mockGamification = true;
jest.mock('@/lib/hooks/useGamification', () => ({
  useGamification: () => ({ enabled: mockGamification, isLoading: false }),
}));
jest.mock('@/lib/hooks/useBudgetScore', () => ({
  useBudgetScore: () => ({ data: { budgetScore: { score: 55, level: 'steady' } } }),
}));
jest.mock('@/lib/hooks/useClientToday', () => ({ useClientToday: () => '2026-12-25' }));

let insightsTotal = 3;
beforeEach(() => {
  mockGamification = true;
  insightsTotal = 3;
  mockCategories = {
    id: 'categories',
    href: '/insights/categories',
    title: 'hub.tile.categories',
    isLoading: false,
    value: 'hub.tile.categoriesValue(Транспорт|183,00 €)',
    parts: { category: 'Транспорт', amount: '183,00 €' },
  };
  mockBudgets = { data: { budgets: [{ status: 'over' }, { status: 'ok' }] }, isLoading: false };
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ total: insightsTotal }),
  })) as unknown as typeof fetch;
});

function renderTiles() {
  return render(
    <ChakraProvider>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <HomeTiles />
      </SWRConfig>
    </ChakraProvider>
  );
}

const tile = (href: string) => document.querySelector(`[data-hub-tile="${href}"]`) as HTMLElement;

describe('HomeTiles', () => {
  it('four tiles, each a link to its page', async () => {
    renderTiles();
    expect(
      [...document.querySelectorAll('[data-hub-tile]')].map((a) => a.getAttribute('href'))
    ).toEqual(['/insights/categories', '/budgets', '/insights/forecast', '/insights']);
  });

  it('Категории: the category and the amount on two lines, no dot left dangling', () => {
    renderTiles();
    const lines = [...tile('/insights/categories').querySelectorAll('span')].map(
      (s) => s.textContent
    );
    expect(lines).toEqual(expect.arrayContaining(['Транспорт', '183,00 €']));
    expect(tile('/insights/categories')).not.toHaveTextContent('·');
  });

  it('Бюджети: how many are over, and the short score', () => {
    renderTiles();
    expect(tile('/budgets')).toHaveTextContent('hub.tile.budgetsOver(1)');
    expect(tile('/budgets')).toHaveTextContent('hub.tile.score(55)');
  });

  it('Бюджети: all within; no score with gamification off', () => {
    mockGamification = false;
    mockBudgets = { data: { budgets: [{ status: 'ok' }] }, isLoading: false };
    renderTiles();
    expect(tile('/budgets')).toHaveTextContent('hub.tile.budgetsOk');
    expect(tile('/budgets')).not.toHaveTextContent('hub.tile.score');
  });

  it('Бюджети: with no budget, „Задай бюджет“', () => {
    mockBudgets = { data: { budgets: [] }, isLoading: false };
    renderTiles();
    expect(tile('/budgets')).toHaveTextContent('budgets.setBudget');
  });

  it('Анализи: the count of the last 7 days; „Няма нови“ for none', async () => {
    renderTiles();
    await waitFor(() => expect(tile('/insights')).toHaveTextContent('hub.tile.insightsNew(3)'));
    expect(global.fetch).toHaveBeenCalledWith(newInsightsKey('2026-12-25'));
    expect(newInsightsKey('2026-12-25')).toBe(
      '/api/insights?limit=1&dismissed=false&since=2026-12-18'
    );
  });

  it('Анализи: none new', async () => {
    insightsTotal = 0;
    renderTiles();
    await waitFor(() => expect(tile('/insights')).toHaveTextContent('hub.tile.insightsNone'));
    expect(screen.queryByText(/insightsNew/)).not.toBeInTheDocument();
  });
});
