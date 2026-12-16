/**
 * Settings → Language, when saving the language fails (silent-catch story,
 * 2026-12-16). Through the REAL page: PreferencesPage → PreferencesSection →
 * LanguageSwitcher → useSettingsProfile.updateLanguage → fetch.
 *
 * Before: the switcher set the cookie first and swallowed the save's failure, and
 * updateLanguage swallowed it too (and never looked at response.ok). The page
 * reloaded into the new language while the STORED language, which push and
 * account-notice texts follow, stayed the old one. Nobody was told.
 *
 * Now: a failed save is announced, no cookie is set, the page does not reload,
 * and the select stays on the current language, usable for another try.
 *
 * Chakra's toasts do not render under this jsdom (the toast managers stay empty),
 * so ONLY useToast is replaced, by a recorder; everything between the select and
 * fetch is the real code.
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChakraProvider } from '@chakra-ui/react';
import PreferencesPage from '@/app/(dashboard)/settings/preferences/page';
import { reloadPage } from '@/lib/browser/reloadPage';

jest.mock('@/components/layout/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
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
const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: () => mockToast,
}));
jest.mock('@/lib/browser/reloadPage', () => ({ reloadPage: jest.fn() }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { logger } from '@/lib/utils/logger';

const jsonHeaders = {
  get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null),
};
const PROFILE = {
  id: 'user-1',
  display_name: 'Test',
  email: 't@example.com',
  profile_picture_url: null,
  preferences: { currency_format: 'EUR', date_format: 'DD/MM/YYYY', language: 'en' },
};

global.fetch = jest.fn();

/** The profile loads; the language PUT answers with `put`. */
const serve = (put: () => Promise<unknown>) =>
  (global.fetch as jest.Mock).mockImplementation((url: string, init?: RequestInit) => {
    if (url.includes('/api/user/profile') && init?.method === 'PUT') return put();
    if (url.includes('/api/user/profile')) {
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: jsonHeaders,
        json: async () => ({ data: PROFILE }),
      });
    }
    return Promise.resolve({
      ok: false,
      status: 404,
      headers: jsonHeaders,
      json: async () => ({}),
    });
  });

const languagePuts = () =>
  (global.fetch as jest.Mock).mock.calls.filter(
    ([url, init]) => String(url).includes('/api/user/profile') && init?.method === 'PUT'
  );

const chooseBulgarian = async () => {
  const user = userEvent.setup();
  render(<PreferencesPage />, { wrapper: ChakraProvider });
  const select = await screen.findByLabelText('Language');
  await user.selectOptions(select, 'bg');
  await waitFor(() => expect(languagePuts()).toHaveLength(1));
  return select as HTMLSelectElement;
};

beforeEach(() => {
  jest.clearAllMocks();
  document.cookie = 'NEXT_LOCALE=en;path=/';
});

describe('Settings → Language, when the save fails', () => {
  it.each([
    [
      'the server refuses it (500)',
      () =>
        Promise.resolve({ ok: false, status: 500, headers: jsonHeaders, json: async () => ({}) }),
    ],
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('%s: the person is told, and the page does not pretend', async (_label, put) => {
    serve(put);
    const select = await chooseBulgarian();

    // Told.
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Failed to update preferences', status: 'error' })
      )
    );
    expect(logger.warn).toHaveBeenCalledWith(
      'Settings',
      '[LANGUAGE_SAVE_FAILED] bg',
      expect.anything()
    );
    // Not pretended: no cookie for the new language, no reload, the select still
    // shows the current language, and it can be used again.
    expect(document.cookie).toContain('NEXT_LOCALE=en');
    expect(document.cookie).not.toContain('NEXT_LOCALE=bg');
    expect(reloadPage).not.toHaveBeenCalled();
    expect(select.value).toBe('en');
    await waitFor(() => expect(select).toBeEnabled());
  });
});

describe('Settings → Language, CONTROL: the save succeeds', () => {
  it('sets the cookie and reloads into the new language, with no error shown', async () => {
    serve(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: jsonHeaders,
        json: async () => ({ data: PROFILE }),
      })
    );
    await chooseBulgarian();

    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1));
    expect(document.cookie).toContain('NEXT_LOCALE=bg');
    expect(JSON.parse(String(languagePuts()[0]?.[1]?.body))).toEqual({
      preferences: { language: 'bg' },
    });
    expect(mockToast).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
  });
});
