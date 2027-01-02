/**
 * The goals page opens the create form with the person's base currency shown as
 * the new goal's fixed currency (T8): the same currency the database will give
 * the goal (currencies step 3). Real page and form; data hooks replaced.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import GoalsPage from '@/app/goals/page';

jest.mock('@/components/layout/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/lib/hooks/useGoals', () => ({
  useGoals: () => ({ goals: [], isLoading: false, mutate: jest.fn() }),
}));
jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: { currency_format: 'USD' } }),
}));
jest.mock('@/components/goals/WishlistSection', () => ({ WishlistSection: () => null }));
jest.mock('@/components/goals/WhatIfSimulator', () => ({ WhatIfSimulator: () => null }));

it('a new goal shows the person’s base currency as its fixed currency', () => {
  render(<GoalsPage />, { wrapper: ChakraProvider });
  fireEvent.click(screen.getAllByRole('button', { name: 'Create Goal' })[0]!);
  expect(screen.getByTestId('goal-currency')).toHaveTextContent('USD');
});

it('/goals?new=1 (an old link or shortcut) opens the form on arrival, once', () => {
  window.history.replaceState(null, '', '/goals?new=1');
  render(<GoalsPage />, { wrapper: ChakraProvider });
  expect(screen.getByTestId('goal-currency')).toBeInTheDocument();
  expect(window.location.search).toBe('');
});
