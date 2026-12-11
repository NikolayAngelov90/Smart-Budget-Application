/**
 * The text of every push notification, in the RECIPIENT's language (Phase B).
 *
 * The person who causes a push is often not the person who reads it: an admin
 * invites, a member contributes, a cron runs with nobody signed in. So no caller
 * writes text. A caller says WHAT HAPPENED (a PushMessage) and the dispatch gate
 * renders it in the language stored for the recipient
 * (user_profiles.preferences.language), from the same messages as the app.
 *
 * LocalisedText is the only text a push accepts, and only `localise` makes one:
 * an English sentence at a call site is a type error.
 */

import { createTranslator } from 'next-intl';
import en from '../../../messages/en.json';
import bg from '../../../messages/bg.json';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type SupportedLocale } from '@/i18n/config';
import { nudgeText } from '@/lib/nudges/nudgeText';
import type { NudgePayload } from '@/types/database.types';

const MESSAGES = { en, bg } as const;

/** The same in every language (docs/bg-glossary-and-style.md, fixed words). */
const APP_NAME = 'Smart Budget';

/** Web push payloads are small (about 4 KB); a long name or list must not exceed it. */
const TITLE_MAX = 120;
const BODY_MAX = 400;

declare const localised: unique symbol;
/** A title and body that came from the message files. Made only by `localise`. */
export interface LocalisedText {
  title: string;
  body: string;
  readonly [localised]: true;
}

/** What happened. The names are what people typed; everything else is in the messages. */
export type PushMessage =
  | { event: 'nudge'; nudge: NudgePayload }
  | { event: 'goal_milestone'; percent: number; goal: string }
  | { event: 'welcome_back' }
  | { event: 'achievements'; count: number }
  | { event: 'weekly_digest' }
  /** `household` is null when its name could not be read. */
  | { event: 'invited'; household: string | null }
  | { event: 'member_joined'; email: string }
  | { event: 'removed_from_household'; household: string | null }
  | { event: 'test' };

type Translate = (key: string, values?: Record<string, string | number>) => string;

export function toSupportedLocale(language: unknown): SupportedLocale {
  return SUPPORTED_LOCALES.includes(language as SupportedLocale)
    ? (language as SupportedLocale)
    : DEFAULT_LOCALE;
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Writes a title and body in `locale`. Null when the translator reports an error:
 * a missing key would otherwise come back as its path, and be pushed.
 */
export function localise(
  locale: SupportedLocale,
  write: (t: Translate) => { title: string; body: string }
): LocalisedText | null {
  let failed = false;
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    onError: () => {
      failed = true;
    },
  }) as unknown as Translate;
  const { title, body } = write(t);
  if (failed) return null;
  return { title: clip(title, TITLE_MAX), body: clip(body, BODY_MAX) } as LocalisedText;
}

export function renderPushMessage(
  locale: SupportedLocale,
  message: PushMessage
): LocalisedText | null {
  return localise(locale, (t) => {
    switch (message.event) {
      case 'nudge':
        return nudgeText(message.nudge, (key, values) => t(`smartNudge.${key}`, values), locale);
      case 'goal_milestone': {
        const values = { percent: message.percent, goal: message.goal };
        return { title: t('push.milestoneTitle', values), body: t('push.milestoneBody', values) };
      }
      case 'welcome_back':
        return { title: t('push.welcomeBackTitle'), body: t('push.welcomeBackBody') };
      case 'achievements':
        return {
          title: t('achievements.toastTitle'),
          body: t('push.achievementsBody', { count: message.count }),
        };
      case 'weekly_digest':
        return { title: t('push.digestTitle'), body: t('push.digestBody') };
      case 'invited':
        return {
          title: t('push.invitedTitle'),
          body: message.household
            ? t('invitations.invitedToJoin', { household: message.household })
            : t('push.invitedBodyNoName'),
        };
      case 'member_joined':
        return {
          title: t('push.memberJoinedTitle'),
          body: t('push.memberJoinedBody', { email: message.email }),
        };
      case 'removed_from_household':
        return {
          title: t('push.removedTitle'),
          body: message.household
            ? t('push.removedBody', { household: message.household })
            : t('push.removedBodyNoName'),
        };
      case 'test':
        return { title: APP_NAME, body: t('push.testBody') };
    }
  });
}
