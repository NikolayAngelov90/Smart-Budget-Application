/**
 * The word a person types to delete their account: DELETE in English, „ИЗТРИЙ“ in
 * Bulgarian (docs/bg-glossary-and-style.md, rule 9). The screen shows the word from
 * the message files; this decides whether what was typed is it.
 *
 * Spaces around it and lower case are accepted, in the language's own upper case
 * (`toLocaleUpperCase`), and so is a word typed with a separate accent (NFC).
 *
 * In Bulgarian, DELETE is accepted too. Deleting an account is a right, and a person
 * on a keyboard without Cyrillic must not be stuck; the word is there to make the
 * step deliberate, and DELETE does that as well. In English only DELETE: an English
 * reader is never shown the Bulgarian word.
 */
import type { SupportedLocale } from '@/i18n/config';

/** The English word, accepted in every language. The same as messages/en.json. */
export const ENGLISH_WORD = 'DELETE';

export function confirmsDeletion(typed: string, word: string, locale: SupportedLocale): boolean {
  const said = typed.normalize('NFC').trim().toLocaleUpperCase(locale);
  return said === word || said === ENGLISH_WORD;
}
