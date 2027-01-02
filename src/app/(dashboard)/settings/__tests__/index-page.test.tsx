/**
 * Settings index — Story 16.8.
 *
 * Guards the information architecture itself, which is the point of the story:
 * the groups, their ORDER, where each one links, and the two things that were
 * explicitly asked for — no Goals link, and deletion kept apart.
 */

import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import SettingsPage from '@/app/(dashboard)/settings/page';
import bg from '../../../../../messages/bg.json';

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
jest.mock('@/components/layout/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/components/settings/sections/DangerZoneSection', () => ({
  DangerZoneSection: () => <div>danger-zone</div>,
}));
jest.mock('next/link', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const MockLink = ({ children, href, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  );
  MockLink.displayName = 'MockLink';
  return MockLink;
});

const renderIndex = () =>
  render(
    <ChakraProvider>
      <SettingsPage />
    </ChakraProvider>
  );

describe('Settings index', () => {
  it('lists the groups in the intended order', () => {
    renderIndex();

    const hrefs = screen
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
      .filter((h): h is string => !!h && /^\/(settings\/|categories)/.test(h));

    // Own account first, then how the app looks, behaves, what it sends,
    // then data, security, legal.
    expect(hrefs).toEqual([
      '/settings/account',
      '/settings/appearance',
      '/settings/preferences',
      '/categories?from=settings',
      '/settings/notifications',
      '/settings/personalization',
      '/settings/data',
      '/settings/security',
      '/settings/about',
    ]);
  });

  it('has Categories (17-12: the phone’s bar has no place for it), not Goals, which is in the bar', () => {
    renderIndex();
    // `from`: its back link then comes back here (Niki, 2027-01-02).
    expect(screen.getByRole('link', { name: /manageCategories/ })).toHaveAttribute(
      'href',
      '/categories?from=settings'
    );
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).not.toContain('/goals');
  });

  it('gives every row a label and a summary', () => {
    renderIndex();

    for (const row of document.querySelectorAll('[data-hub-row]')) {
      const texts = row.querySelectorAll('p');
      expect(texts).toHaveLength(2);
      // Two lines each, so nothing is cut off at 360 px (Niki, 2027-01-02).
      for (const text of texts) expect(text).toHaveStyle({ '--chakra-line-clamp': '2' });
    }
    expect(bg.settings.categoriesSummary).toBe('Добавяне и редактиране');
    const accountRow = screen.getByRole('link', { name: /accountInformation/ });
    expect(within(accountRow).getByText('accountInformation')).toBeInTheDocument();
    expect(within(accountRow).getByText('accountSummary')).toBeInTheDocument();
  });

  it('keeps account deletion apart from the group list', () => {
    renderIndex();

    // Rendered outside the index card, at the end — not a navigable group row.
    expect(screen.getByText('danger-zone')).toBeInTheDocument();
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).not.toContain('/settings/danger');
  });
});
