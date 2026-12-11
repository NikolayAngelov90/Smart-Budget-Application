/**
 * Texts from the message files, on the server, in ANY language: for pushes (the
 * recipient's) and for answers that depend on what the reader sees (search). Keys are
 * full paths, 'insights.title'.
 *
 * Server only: it imports both message files (messages-stay-on-the-server.test.ts).
 */
import { createTranslator } from 'next-intl';
import en from '../../messages/en.json';
import bg from '../../messages/bg.json';
import type { SupportedLocale } from './config';

const MESSAGES = { en, bg } as const;

export type Translate = (key: string, values?: Record<string, string | number>) => string;

/** A missing key comes back as its own path and is reported to `onError`. */
export function serverTranslator(locale: SupportedLocale, onError?: () => void): Translate {
  return createTranslator({
    locale,
    messages: MESSAGES[locale],
    ...(onError && { onError }),
  }) as unknown as Translate;
}
