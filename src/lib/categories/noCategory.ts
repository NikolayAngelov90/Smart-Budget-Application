/**
 * AN EXPENSE WHOSE CATEGORY THE PERSON CANNOT READ.
 *
 * A transaction always has a category, and a person always reads their own transactions.
 * They may still not read the category: a member is removed from the household, its owner
 * stops sharing it or makes it private. The database then answers the transaction with
 * `category: null`. It is the person's own money, so it is shown as "No category" with its
 * amount and date and counts in every total; it is never dropped.
 *
 * In a list BY CATEGORY all such expenses are one row, with this id and no name
 * (categoryName() writes it). They are not told apart: how many categories there were, or
 * which, is no longer the person's to see.
 */
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

/** The id of that row, and the value of the transactions' category filter for it. */
export const NO_CATEGORY_ID = 'none';

/** A neutral grey: at least 3:1 on the card in light and in dark. */
export const NO_CATEGORY_COLOR = '#85898A';

/** The category a transaction is shown with. ALWAYS used with `| null` (see above). */
export interface TransactionCategory {
  id: string;
  name: StoredCategoryName;
  system_key?: SystemCategoryKey | null;
  /** False when another member of the household shares it. */
  isOwn?: boolean;
  color: string;
  type: 'income' | 'expense';
}

/** The row itself, where a list of categories is walked. */
export const NO_CATEGORY = {
  id: NO_CATEGORY_ID,
  name: null,
  system_key: null,
  color: NO_CATEGORY_COLOR,
} as const;

/**
 * For code that walks the readable categories and looks its transactions up by category:
 * moves the rows of every other category to NO_CATEGORY_ID, so that they meet NO_CATEGORY.
 */
export function readableOrNone(
  readable: readonly { id: string }[]
): <R extends { category_id: string }>(rows: readonly R[]) => R[] {
  const ids = new Set(readable.map((category) => category.id));
  return (rows) =>
    rows.map((row) => (ids.has(row.category_id) ? row : { ...row, category_id: NO_CATEGORY_ID }));
}
