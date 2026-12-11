/**
 * The texts of global-error.tsx, which replaces the root layout when that fails:
 * there is no provider to translate with, and importing the message files would
 * put every text of the app into its bundle. They are copies, so
 * src/app/__tests__/status-pages.test.tsx checks them against messages/{en,bg}.json.
 */
import type { SupportedLocale } from './config';

export const GLOBAL_ERROR_TEXTS: Record<
  SupportedLocale,
  { title: string; body: string; retry: string; goHome: string }
> = {
  en: {
    title: "This page couldn't be shown",
    body: 'Something went wrong while showing it. Try again, or go to the home page.',
    retry: 'Retry',
    goHome: 'Go to the home page',
  },
  bg: {
    title: 'Страницата не можа да се покаже',
    body: 'Възникна грешка при показването ѝ. Опитайте отново или отидете на началната страница.',
    retry: 'Опитай отново',
    goHome: 'Към началната страница',
  },
};
