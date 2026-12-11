/**
 * PWA Manifest Configuration Tests
 * Story 10-7: Enhanced PWA for Mobile Production
 * AC-10.7.11: Unit tests for manifest configuration
 *
 * One manifest per language since 2026-12-11 (src/lib/pwa/manifest.ts); every
 * check below runs on both.
 */

import * as fs from 'fs';
import * as path from 'path';
import { SUPPORTED_LOCALES } from '@/i18n/config';
import { buildManifest } from '@/lib/pwa/manifest';
import { GET, generateStaticParams } from '@/app/manifest/[locale]/route';
import { latinWords } from '@/test-utils/latinWords';
import en from '../../messages/en.json';
import bg from '../../messages/bg.json';

const APP_NAME = { en: en.common.appName, bg: bg.common.appName };

describe.each(SUPPORTED_LOCALES)('PWA Manifest Configuration (%s)', (locale) => {
  const manifest = buildManifest(locale) as unknown as Record<string, unknown>;

  describe('AC-10.7.1: Required manifest fields', () => {
    it('has name field', () => {
      expect(manifest.name).toBe(APP_NAME[locale]);
    });

    it('has short_name field', () => {
      expect(manifest.short_name).toBe('Smart Budget');
    });

    it('has description field', () => {
      expect(manifest.description).toBeTruthy();
    });

    it('has start_url field', () => {
      expect(manifest.start_url).toBe('/');
    });

    it('has scope field', () => {
      expect(manifest.scope).toBe('/');
    });

    it('has id field', () => {
      expect(manifest.id).toBe('/');
    });

    it('has theme_color field (Quiet Ledger evergreen, not the pre-redesign blue)', () => {
      expect(manifest.theme_color).toBe('#0B5E4A');
    });

    it('has background_color field (warm paper, so the splash is not a white flash)', () => {
      expect(manifest.background_color).toBe('#F6F5F2');
    });

    it('has lang field', () => {
      expect(manifest.lang).toBe(locale);
    });

    it('has dir field', () => {
      expect(manifest.dir).toBe('ltr');
    });
  });

  describe('AC-10.7.3: Standalone display mode', () => {
    it('display is set to standalone', () => {
      expect(manifest.display).toBe('standalone');
    });
  });

  describe('AC-10.7.1: Icon configuration', () => {
    const icons = () =>
      manifest.icons as Array<{ src: string; sizes: string; type: string; purpose: string }>;

    it('has at least 4 icon entries', () => {
      expect(icons().length).toBeGreaterThanOrEqual(4);
    });

    it('has 192x192 icon with purpose "any"', () => {
      const icon = icons().find((i) => i.sizes === '192x192' && i.purpose === 'any');
      expect(icon).toBeDefined();
      expect(icon!.type).toBe('image/png');
    });

    it('has 192x192 icon with purpose "maskable"', () => {
      const icon = icons().find((i) => i.sizes === '192x192' && i.purpose === 'maskable');
      expect(icon).toBeDefined();
    });

    it('has 512x512 icon with purpose "any"', () => {
      const icon = icons().find((i) => i.sizes === '512x512' && i.purpose === 'any');
      expect(icon).toBeDefined();
      expect(icon!.type).toBe('image/png');
    });

    it('has 512x512 icon with purpose "maskable"', () => {
      const icon = icons().find((i) => i.sizes === '512x512' && i.purpose === 'maskable');
      expect(icon).toBeDefined();
    });

    it('icon files exist on disk', () => {
      const iconPaths = [...new Set(icons().map((i) => i.src))];
      for (const iconSrc of iconPaths) {
        const iconPath = path.join(process.cwd(), 'public', iconSrc);
        expect(fs.existsSync(iconPath)).toBe(true);
      }
    });
  });

  describe('Shortcuts configuration', () => {
    const shortcuts = () => manifest.shortcuts as Array<{ name: string; url: string }>;

    it('has at least one shortcut', () => {
      expect(shortcuts().length).toBeGreaterThanOrEqual(1);
    });

    it('has Add Transaction shortcut', () => {
      const addShortcut = shortcuts().find((s) => s.url.includes('add-transaction'));
      expect(addShortcut!.name).toBe({ en, bg }[locale].navigation.addTransaction);
    });

    it('has Dashboard shortcut', () => {
      const dashShortcut = shortcuts().find((s) => s.url === '/dashboard');
      expect(dashShortcut!.name).toBe({ en, bg }[locale].navigation.dashboard);
    });
  });
});

describe('one manifest per language', () => {
  const textsOf = (m: ReturnType<typeof buildManifest>) =>
    [
      m.name,
      m.short_name,
      m.description,
      ...(m.shortcuts ?? []).flatMap((x) => [x.name, x.short_name, x.description]),
    ].filter((x): x is string => typeof x === 'string');

  it('the Bulgarian one has no English a person reads', () => {
    expect(latinWords(document.createElement('div'), textsOf(buildManifest('bg')))).toEqual([]);
  });

  it('both describe ONE app: everything except the texts and the language is the same', () => {
    const shape = (locale: 'en' | 'bg') => {
      const texts = new Set(textsOf(buildManifest(locale)));
      return JSON.stringify({ ...buildManifest(locale), lang: '' }, (_k, v) =>
        texts.has(v) ? 'TEXT' : v
      );
    };
    expect(shape('bg')).toBe(shape('en'));
  });

  it('is served per language, as a manifest, and only for the app languages', async () => {
    const json = jest.fn((body: unknown, init?: ResponseInit) => ({ body, init }));
    const original = global.Response;
    global.Response = { json } as unknown as typeof Response;
    try {
      expect(generateStaticParams()).toEqual([{ locale: 'en' }, { locale: 'bg' }]);
      await GET({} as Request, { params: Promise.resolve({ locale: 'bg' }) });
    } finally {
      global.Response = original;
    }
    expect(json).toHaveBeenCalledWith(buildManifest('bg'), {
      headers: { 'Content-Type': 'application/manifest+json' },
    });
  });
});
