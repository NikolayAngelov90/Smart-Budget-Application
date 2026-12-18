import { getEnabledCurrencies } from '@/lib/config/currencies';

/**
 * Latin words that are Latin in Bulgarian too: brands (glossary rule 9), and the
 * ISO codes of the currencies the app offers (glossary section 4, 2026-12-17),
 * read from the ONE currency list rather than a second one here.
 */
const ALLOWED = new Set([
  'Smart',
  'Budget',
  'Google',
  'GitHub',
  'AI',
  ...getEnabledCurrencies().map((c) => c.code),
]);
const READABLE_ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];

/**
 * Every Latin word a person could read or hear under `root` (text, readable
 * attributes, and any `extra` strings), outside the brands. The scanner of the
 * Bulgarian render checks in src/i18n/__tests__.
 */
export function latinWords(root: HTMLElement, extra: string[] = []): string[] {
  const texts = [root.textContent ?? ''];
  root.querySelectorAll('*').forEach((el) => {
    READABLE_ATTRS.forEach((a) => {
      const v = el.getAttribute(a);
      if (v) texts.push(v);
    });
  });
  texts.push(...extra);
  return (
    texts
      .join(' ')
      .replace(/\S+@\S+\.\S+/g, ' ') // an email address is not a word
      .match(/[A-Za-z]{2,}/g)
      ?.filter((w) => !ALLOWED.has(w)) ?? []
  );
}
