import { useCallback } from 'react';
import { useAppLocale } from '@/i18n/useAppLocale';
import { categoryName, type NamedCategory } from '@/lib/categories/categoryName';

/** categoryName() in the language the app is in. */
export function useCategoryName(): (
  category: NamedCategory | null,
  among?: readonly NamedCategory[]
) => string {
  const locale = useAppLocale();
  return useCallback((category, among) => categoryName(category, locale, among), [locale]);
}
