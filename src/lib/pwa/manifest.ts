/**
 * The installed app's manifest, one per language (Phase B, PR 4).
 *
 * The browser requests a manifest WITHOUT cookies, so the language is in the
 * address (/manifest/bg) and the page links to the one it is in. `id` is the same
 * in both, so they are one app: changing the language does not make a second one.
 */
import type { MetadataRoute } from 'next';
import type { SupportedLocale } from '@/i18n/config';
import en from '../../../messages/en.json';
import bg from '../../../messages/bg.json';

/** The brand, never translated (glossary rule 9). */
export const APP_SHORT_NAME = 'Smart Budget';

const MESSAGES = { en, bg } satisfies Record<SupportedLocale, unknown>;

const icon = (size: number, purpose: 'any' | 'maskable') => ({
  src: `/icon-${size}x${size}.png`,
  sizes: `${size}x${size}`,
  type: 'image/png',
  purpose,
});
const shortcutIcons = [{ src: '/icon-192x192.png', sizes: '192x192', type: 'image/png' }];

export function buildManifest(locale: SupportedLocale): MetadataRoute.Manifest {
  const { common, auth, navigation, dashboard } = MESSAGES[locale];
  return {
    name: common.appName,
    short_name: APP_SHORT_NAME,
    description: auth.landingTagline,
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F6F5F2',
    theme_color: '#0B5E4A',
    orientation: 'portrait-primary',
    lang: locale,
    dir: 'ltr',
    icons: [icon(192, 'any'), icon(192, 'maskable'), icon(512, 'any'), icon(512, 'maskable')],
    categories: ['finance', 'productivity'],
    shortcuts: [
      {
        name: navigation.addTransaction,
        short_name: navigation.add,
        url: '/dashboard?action=add-transaction',
        icons: shortcutIcons,
      },
      {
        name: navigation.dashboard,
        description: dashboard.subtitle,
        url: '/dashboard',
        icons: shortcutIcons,
      },
    ],
  };
}
