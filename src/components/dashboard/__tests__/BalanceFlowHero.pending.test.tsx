/**
 * Currencies step 4 (T10): the hero's figures leave out amounts not converted yet,
 * and the hero says how many.
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { BalanceFlowHero } from '../BalanceFlowHero';

const mockUseDashboardStats = jest.fn();
jest.mock('@/lib/hooks/useDashboardStats', () => ({
  DASHBOARD_STATS_KEY: '/api/dashboard/stats',
  useDashboardStats: (...args: unknown[]) => mockUseDashboardStats(...args),
}));
jest.mock('@/lib/hooks/useRealtimeSubscription', () => ({ useRealtimeSubscription: jest.fn() }));
jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: { currency_format: 'EUR' } }),
}));
jest.mock('@/hooks/useUserProfile', () => ({
  useUserProfile: () => ({ data: { display_name: 'Test' } }),
  PROFILE_KEY: '/api/user/profile',
}));
jest.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) =>
    values ? `${namespace}.${key}:${JSON.stringify(values)}` : `${namespace}.${key}`,
  useLocale: () => 'en',
}));

const stats = (pendingCount: number) => ({
  data: {
    balance: 500,
    income: { current: 2000, previous: 1000, trend: 100 },
    expenses: { current: 1500, previous: 900, trend: 66.7 },
    month: '2026-12',
    period: 'month',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    baseCurrency: 'EUR',
    pendingCount,
  },
  error: undefined,
  isLoading: false,
  mutate: jest.fn(),
});

test('MUST-FIND: with amounts not converted yet, the hero says how many (T10)', () => {
  mockUseDashboardStats.mockReturnValue(stats(2));
  render(<BalanceFlowHero />, { wrapper: ChakraProvider });
  expect(screen.getByTestId('pending-conversion-note')).toHaveTextContent(
    'common.notYetConverted:{"count":2}'
  );
});

test('CONTROL: with none, no note', () => {
  mockUseDashboardStats.mockReturnValue(stats(0));
  render(<BalanceFlowHero />, { wrapper: ChakraProvider });
  expect(screen.getByText('dashboard.moneyIn')).toBeInTheDocument(); // it did render
  expect(screen.queryByTestId('pending-conversion-note')).toBeNull();
});
