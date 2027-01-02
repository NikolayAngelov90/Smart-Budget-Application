/** An expense whose category the person cannot read (noCategory.ts). */
import { ChakraProvider } from '@chakra-ui/react';
import { render } from '@testing-library/react';
import { CategoryBadge } from '@/components/categories/CategoryBadge';
import {
  asStoredName,
  categoryName,
  sortByCategoryName,
  uniqueCategories,
} from '@/lib/categories/categoryName';
import { NO_CATEGORY, NO_CATEGORY_COLOR, readableOrNone } from '@/lib/categories/noCategory';
import { contrastRatio } from '@/lib/utils/contrast';
import { digestHighlight } from '@/lib/utils/digestHighlight';
import theme from '@/theme';

test('its name, in each shape and language', () => {
  for (const [locale, text] of [
    ['bg', 'Без категория'],
    ['en', 'No category'],
  ] as const) {
    expect(categoryName(null, locale)).toBe(text);
    expect(categoryName(NO_CATEGORY, locale)).toBe(text);
    expect(categoryName({ category_name: null }, locale)).toBe(text);
    expect(categoryName({ categoryName: null }, locale)).toBe(text);
    // A marker without a name is still no name
    expect(categoryName({ category_name: null, category_key: 'dining' }, locale)).toBe(text);
  }
});

test('next to others it neither breaks their names nor the order', () => {
  const dining = { name: asStoredName('Dining'), system_key: 'dining' as const };
  const list = [dining, NO_CATEGORY];
  expect(categoryName(dining, 'bg', list)).toBe('Храна');
  expect(sortByCategoryName(list, 'bg')).toEqual([NO_CATEGORY, dining]);
  expect(uniqueCategories([{ category: null }])).toEqual([]);
});

test('its dot can be seen on the card, in light and in dark (3:1)', () => {
  const paper = theme.colors.paper as Record<string, string>;
  expect(contrastRatio(NO_CATEGORY_COLOR, paper['0']!)).toBeGreaterThanOrEqual(3);
  expect(contrastRatio(NO_CATEGORY_COLOR, paper['850']!)).toBeGreaterThanOrEqual(3);
});

test('readableOrNone moves only the rows of other categories, and changes none in place', () => {
  const rows = [
    { category_id: 'a', amount: 1 },
    { category_id: 'b', amount: 2 },
  ];
  expect(readableOrNone([{ id: 'a' }])(rows)).toEqual([
    { category_id: 'a', amount: 1 },
    { category_id: 'none', amount: 2 },
  ]);
  expect(rows[1]!.category_id).toBe('b');
});

test.each(['dot', 'badge', 'border'] as const)('the badge draws it: %s', (variant) => {
  const { container } = render(
    <ChakraProvider>
      <CategoryBadge category={null} variant={variant} showType />
    </ChakraProvider>
  );
  expect(container.textContent).toContain('No category');
  expect(container.textContent).not.toMatch(/\(|undefined|null/);
});

test('the weekly sentence does not send the person to look at it', () => {
  const t = (key: string) => key;
  const digest = (change: number) => ({
    total_spending: 100,
    previous_week_spending: 50,
    spending_change_pct: change,
    top_categories: [{ category_id: 'none', name: null, color: '#1', total: 90 }],
    currency: 'EUR',
  });
  expect(digestHighlight(digest(100), t, 'en')).toBe('highlightTotal');
  expect(digestHighlight(digest(0), t, 'en')).toBe('highlightTotal');
});
