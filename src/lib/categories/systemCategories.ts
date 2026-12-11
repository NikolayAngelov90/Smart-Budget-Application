/**
 * The categories OUR CODE makes, and the exact names it writes (Phase D).
 *
 * Such a category carries its key in `categories.system_key`, written by the code
 * that creates it. Nothing recognises one by its name or colour: a person can make
 * a "Savings" of their own in the same green, and one did.
 *
 * The database has the same list (the CHECK on categories.system_key and
 * seed_user_categories); category-system-key.rls.test.ts compares them.
 */
export const SYSTEM_CATEGORY_NAMES = {
  dining: 'Dining',
  transport: 'Transport',
  entertainment: 'Entertainment',
  utilities: 'Utilities',
  shopping: 'Shopping',
  healthcare: 'Healthcare',
  rent: 'Rent',
  salary: 'Salary',
  freelance: 'Freelance',
  investment: 'Investment',
  gift: 'Gift',
  savings: 'Savings',
} as const;

export type SystemCategoryKey = keyof typeof SYSTEM_CATEGORY_NAMES;
