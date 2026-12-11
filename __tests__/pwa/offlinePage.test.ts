/**
 * Offline Fallback Page Tests
 * Story 10-7 (AC-10.7.7); in both languages since 2026-12-11 (Phase B, PR 4).
 *
 * The page is a static file, because it is shown with no network, so its texts are
 * COPIES of messages/{en,bg}.json ("pages"). These tests compare them, and run the
 * page's own script to see which language a person gets.
 */
import * as fs from 'fs';
import * as path from 'path';
import { latinWords } from '@/test-utils/latinWords';
import en from '../../messages/en.json';
import bg from '../../messages/bg.json';

const html = fs.readFileSync(path.join(process.cwd(), 'public', 'offline.html'), 'utf-8');

/** Opens the page as a person would: with this cookie and this browser language. */
function open(cookie: string, language: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const script = doc.querySelector('script')!.textContent!;
  Object.defineProperty(doc, 'cookie', { value: cookie });
  new Function('document', 'navigator', script)(doc, { language });
  const lang = doc.documentElement.lang;
  return {
    title: doc.title,
    lang,
    block: doc.querySelector<HTMLElement>(`.container[lang="${lang}"]`)!,
  };
}

describe('Offline Fallback Page', () => {
  it('is a complete HTML document for a phone', () => {
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('</html>');
    expect(html).toContain('width=device-width');
    expect(html).toContain('safe-area-inset');
  });

  it('loads nothing from the network', () => {
    expect(html).not.toMatch(/\b(src|href)=|@import|url\(/);
  });

  it.each([
    ['en', en],
    ['bg', bg],
  ] as const)('the %s texts are the ones in the message files', (lang, messages) => {
    const { block } = open(`NEXT_LOCALE=${lang}`, 'de');
    const { pages, common } = messages;
    expect(block.querySelector('h1')!.textContent).toBe(pages.offlineTitle);
    expect(block.querySelector('.subtitle')!.textContent).toBe(pages.offlineBody);
    expect(block.querySelector('.hint')!.textContent).toBe(pages.offlineHint);
    expect(block.querySelector('.icon')!.getAttribute('aria-label')).toBe(pages.offlineIcon);
    expect(block.querySelector('button')!.textContent).toBe(common.retry);
    expect(block.querySelector('button')!.getAttribute('onclick')).toContain('reload()');
  });

  it.each([
    ['the cookie decides', 'a=1; NEXT_LOCALE=bg; b=2', 'en-US', 'bg'],
    ['also against a Bulgarian browser', 'NEXT_LOCALE=en', 'bg-BG', 'en'],
    ['no cookie: the browser', '', 'bg-BG', 'bg'],
    ['no cookie, another language: English', '', 'de-DE', 'en'],
    ['a cookie with a language the app does not have', 'NEXT_LOCALE=fr', 'bg', 'bg'],
    ["another cookie's name does not count", 'X_NEXT_LOCALE=bg', 'en', 'en'],
  ])('%s', (_what, cookie, browser, expected) => {
    expect(open(cookie, browser).lang).toBe(expected);
  });

  it('in Bulgarian, no English in the title or the page', () => {
    const { title, block } = open('NEXT_LOCALE=bg', 'en');
    expect(title).toContain(bg.pages.offlineTitle);
    expect(latinWords(block, [title])).toEqual([]);
  });

  it('only one language is visible, and English is the one without the script', () => {
    for (const [lang, other] of [
      ['en', 'bg'],
      ['bg', 'en'],
    ]) {
      expect(html).toMatch(
        new RegExp(`html\\[lang="${lang}"\\] \\.container\\[lang="${other}"\\]`)
      );
    }
    expect(html).toContain('<html lang="en">');
  });
});
