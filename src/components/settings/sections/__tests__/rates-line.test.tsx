/**
 * The "Rates updated" line in Settings -> Preferences shows the day the ECB
 * PUBLISHED the rates, not the day we fetched them (2026-12-18). The fetch time
 * proved nothing: an invented fallback carried today's date too. With the ECB's
 * date, the line is evidence of the source; with no rates, there is no line.
 * Real section; data hooks replaced.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { PreferencesSection } from '@/components/settings/sections/PreferencesSection';

const mockRates = jest.fn();
jest.mock('swr', () => ({
  __esModule: true,
  default: () => ({ data: mockRates() }),
  useSWRConfig: () => ({ mutate: jest.fn(), cache: new Map() }),
}));
jest.mock('@/lib/hooks/useSettingsProfile', () => ({
  useSettingsProfile: () => ({
    status: 'ready',
    reload: jest.fn(),
    currencyFormat: 'EUR',
    dateFormat: 'DD/MM/YYYY',
    language: 'en',
    updatePreference: jest.fn(),
    updateLanguage: jest.fn(),
  }),
}));

const renderIt = () => render(<PreferencesSection />, { wrapper: ChakraProvider });

it('shows the ECB publication date (17 Dec), not the fetch time (18 Dec)', () => {
  mockRates.mockReturnValue({
    base: 'EUR',
    date: '2026-12-17',
    rates: { EUR: 1, USD: 1.07 },
    cached: false,
    lastFetched: '2026-12-18T10:10:53.000Z',
  });
  renderIt();
  expect(screen.getByText('Rates updated: 12/17/2026')).toBeInTheDocument();
  expect(screen.queryByText(/12\/18\/2026/)).not.toBeInTheDocument();
});

it('with no rates (no ECB answer, no cache) there is no rates line at all', () => {
  mockRates.mockReturnValue(null);
  renderIt();
  expect(screen.queryByText(/Rates updated/)).not.toBeInTheDocument();
});
