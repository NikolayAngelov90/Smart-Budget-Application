/**
 * THE NAME A PERSON SEES FOR A CATEGORY (Phase D). Every screen, push and exported
 * file gets it from here; spec-default-category-names.md has the decisions.
 *
 * The 11 default categories and our "Savings" are translated ON DISPLAY ONLY. What
 * is stored never changes, so each member of a household sees their own language.
 *
 * THE MECHANISM: a stored name has the type StoredCategoryName, which the compiler
 * does not accept where text is wanted (at run time it is the string). Rendering
 * one, putting it in a message or passing it to a push is a type error. Two ways
 * out: categoryName() for people, and storedName() for matching on the server
 * (categoryNameGuard.test.ts pins who may call that one, and also finds a name
 * inside a `template string`, which the compiler alone allows).
 */
import en from '../../../messages/en.json';
import bg from '../../../messages/bg.json';
import type { SupportedLocale } from '@/i18n/config';
import { SYSTEM_CATEGORY_NAMES, type SystemCategoryKey } from '@/lib/categories/systemCategories';

// Only these texts reach the browser: each file is read through one static path.
const TEXTS = { en: en.categoryNames, bg: bg.categoryNames } satisfies Record<
  SupportedLocale,
  Record<SystemCategoryKey | 'default' | 'shared', string>
>;

declare const stored: unique symbol;
/** A category's name as it is in the database. Not text for a person: use categoryName(). */
export interface StoredCategoryName {
  readonly [stored]: 'category name';
}

/** The stored name itself, for matching. Never for a person. */
export const storedName = (name: StoredCategoryName): string => name as unknown as string;

/** A name that is known to come from the database or from a stored snapshot of it. */
export const asStoredName = (name: string): StoredCategoryName =>
  name as unknown as StoredCategoryName;

/** What tells a category's name and its marker, in each of the shapes our answers have. */
export type NamedCategory = (
  | { name: StoredCategoryName; system_key?: SystemCategoryKey | null }
  | { category_name: StoredCategoryName; category_key?: SystemCategoryKey | null }
  | { categoryName: StoredCategoryName; categoryKey?: SystemCategoryKey | null }
) & {
  /** False when another member of the household shares it. */
  isOwn?: boolean;
  type?: string;
};

function parts(category: NamedCategory): [name: string, key: SystemCategoryKey | null | undefined] {
  if ('category_name' in category) {
    return [storedName(category.category_name), category.category_key];
  }
  if ('categoryName' in category) return [storedName(category.categoryName), category.categoryKey];
  return [storedName(category.name), category.system_key];
}

/**
 * The translated name, or null when the name is a person's own: there is no marker,
 * or a person renamed it. Our code also writes "Dining 2", when a category moves to
 * somebody who has a "Dining"; it never does that to a Savings it leaves marked.
 */
function translated(category: NamedCategory, locale: SupportedLocale): string | null {
  const [name, key] = parts(category);
  // A key this version does not know (an older app, a newer database) is no key.
  if (!key || !Object.hasOwn(SYSTEM_CATEGORY_NAMES, key)) return null;
  const ours = SYSTEM_CATEGORY_NAMES[key];
  if (name === ours) return TEXTS[locale][key];
  const suffix = key !== 'savings' && name.startsWith(ours) ? name.slice(ours.length) : '';
  return /^ \d+$/.test(suffix) ? TEXTS[locale][key] + suffix : null;
}

/**
 * @param among the categories this one is shown next to, where the person chooses or
 *   compares. Only there can two equal names confuse, and then OUR category gets an
 *   addition; a name that a person typed is never touched.
 */
export function categoryName(
  category: NamedCategory,
  locale: SupportedLocale,
  among: readonly NamedCategory[] = []
): string {
  const ours = translated(category, locale);
  if (ours === null) return parts(category)[0];

  const same = among.filter(
    (other) =>
      (translated(other, locale) ?? parts(other)[0]) === ours &&
      (!other.type || !category.type || other.type === category.type)
  );
  if (same.length < 2) return ours;
  const add = (text: string) => text.replace('{name}', () => ours);
  if (category.isOwn === false) return add(TEXTS[locale].shared);
  return same.some((other) => translated(other, locale) === null)
    ? add(TEXTS[locale].default)
    : ours;
}

/** Sorts by the shown name, in the reader's alphabet. Returns a new list. */
export function sortByCategoryName<T extends NamedCategory>(
  categories: readonly T[],
  locale: SupportedLocale
): T[] {
  return [...categories].sort((a, b) =>
    categoryName(a, locale, categories).localeCompare(categoryName(b, locale, categories), locale)
  );
}

/** The different categories of a list of transactions: what `among` needs in a file. */
export function uniqueCategories<T extends NamedCategory & { id: string }>(
  transactions: ReadonlyArray<{ category: T | null }>
): T[] {
  return [
    ...new Map(
      transactions.flatMap(({ category }) => (category ? [[category.id, category] as const] : []))
    ).values(),
  ];
}
