/**
 * Titles, the 404 page and the two error pages, in Bulgarian, through the REAL
 * next-intl (Phase B, PR 4). Next.js serves its own English ones otherwise.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import en from '../../../messages/en.json';
import bg from '../../../messages/bg.json';
import { latinWords } from '@/test-utils/latinWords';
import { GLOBAL_ERROR_TEXTS } from '@/i18n/globalErrorTexts';

jest.unmock('next-intl');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');
jest.mock('next/font/local', () => () => ({ variable: 'font' }));
jest.mock('@vercel/speed-insights/next', () => ({ SpeedInsights: () => null }));
jest.mock('@vercel/analytics/next', () => ({ Analytics: () => null }));
jest.mock('@/components/layout/AppLayout', () => ({ AppLayout: () => null }));
jest.mock('@/components/household/HouseholdRealtimeProvider', () => ({
  HouseholdRealtimeProvider: () => null,
}));
jest.mock('next-intl/server', () => {
  const messages = jest.requireActual('../../../messages/bg.json');
  return {
    getLocale: async () => 'bg',
    getMessages: async () => messages,
    getTranslations:
      async (ns?: string) =>
      (key: string): string => {
        const value = `${ns ? `${ns}.` : ''}${key}`
          .split('.')
          .reduce((m: Record<string, unknown>, k) => m?.[k] as never, messages);
        if (typeof value !== 'string') throw new Error(`no message: ${ns}.${key}`);
        return value;
      },
  };
});

/* eslint-disable import/first */
import { generateMetadata as rootMetadata } from '@/app/layout';
import { generateMetadata as dashboardMetadata } from '@/app/dashboard/layout';
import { generateMetadata as householdMetadata } from '@/app/household/layout';
import { generateMetadata as insightsMetadata } from '@/app/insights/layout';
import NotFound, { generateMetadata as notFoundMetadata } from '@/app/not-found';
import ErrorPage from '@/app/error';
import GlobalError from '@/app/global-error';
/* eslint-enable import/first */

const words = (...texts: unknown[]) =>
  latinWords(
    document.createElement('div'),
    texts.map((t) => String(t))
  );
const inBg = (ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale="bg" messages={bg}>
      {ui}
    </NextIntlClientProvider>
  );

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  jest.restoreAllMocks();
  document.cookie = 'NEXT_LOCALE=;max-age=0;path=/';
});

describe('titles and descriptions', () => {
  test('the root: the app name, a template for the sections, and the manifest of the language', async () => {
    const m = await rootMetadata();
    expect(m.title).toEqual({ default: bg.common.appName, template: '%s | Smart Budget' });
    expect(m.manifest).toBe('/manifest/bg');
    expect(words(JSON.stringify(m.title), m.description, 'control')).toEqual([
      // the keys of the title object, and the planted control: the scanner does scan
      'default',
      'template',
      'control',
    ]);
  });

  test.each([
    ['dashboard', dashboardMetadata, bg.navigation.dashboard],
    ['household', householdMetadata, bg.navigation.household],
    ['insights', insightsMetadata, bg.insights.pageTitle],
    ['404', notFoundMetadata, bg.pages.notFoundTitle],
  ])('%s', async (_name, metadata, title) => {
    const m = await metadata();
    expect(m.title).toBe(title);
    expect(words(m.title, m.description ?? '')).toEqual([]);
  });
});

test('404: in Bulgarian, with a way home and nothing to retry', () => {
  const { container } = inBg(<NotFound />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(bg.pages.notFoundTitle);
  expect(screen.getByRole('link', { name: bg.pages.goHome })).toHaveAttribute('href', '/');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(latinWords(container)).toEqual([]);
});

test('a page that failed: in Bulgarian, without the error text, and it can try again', () => {
  const reset = jest.fn();
  const { container } = inBg(<ErrorPage error={new Error('Cannot read x')} reset={reset} />);
  expect(latinWords(container)).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: bg.common.retry }));
  expect(reset).toHaveBeenCalledTimes(1);
  // The text goes to the console, for the developer.
  expect(console.error).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ message: 'Cannot read x' })
  );
});

describe('the root layout failed', () => {
  /** It renders a whole document, so it gets one of its own. */
  const show = async (cookie: string) => {
    document.cookie = `${cookie};path=/`;
    const page = document.implementation.createHTMLDocument();
    page.documentElement.remove();
    const root = createRoot(page);
    await act(async () =>
      root.render(<GlobalError error={new Error('Cannot read x')} reset={jest.fn()} />)
    );
    return { lang: page.documentElement.lang, title: page.title, body: page.body };
  };

  test('in the language of the cookie', async () => {
    const { lang, title, body } = await show('NEXT_LOCALE=bg');
    expect(lang).toBe('bg');
    expect(title).toBe(bg.pages.errorTitle);
    expect(body.textContent).toContain(bg.pages.errorBody);
    expect(latinWords(body)).toEqual([]);
  });

  test('English when there is no cookie', async () => {
    const { lang, body } = await show('other=1');
    expect(lang).toBe('en');
    expect(body.textContent).toContain(en.pages.errorBody);
  });

  test('its texts are the ones in the message files', () => {
    for (const [locale, { pages, common }] of [
      ['en', en],
      ['bg', bg],
    ] as const) {
      expect(GLOBAL_ERROR_TEXTS[locale]).toEqual({
        title: pages.errorTitle,
        body: pages.errorBody,
        retry: common.retry,
        goHome: pages.goHome,
      });
    }
  });

  test('it renders with no provider at all (there is none left)', () => {
    expect(() =>
      renderToString(<GlobalError error={new Error('x')} reset={() => {}} />)
    ).not.toThrow();
  });
});
