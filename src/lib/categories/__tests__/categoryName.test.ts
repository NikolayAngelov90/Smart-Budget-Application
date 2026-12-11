/**
 * The decisions of spec-default-category-names.md, row by row.
 */
import {
  asStoredName,
  categoryName,
  sortByCategoryName,
  storedName,
  uniqueCategories,
  type NamedCategory,
} from '@/lib/categories/categoryName';
import { SYSTEM_CATEGORY_NAMES, type SystemCategoryKey } from '@/lib/categories/systemCategories';

const cat = (
  name: string,
  system_key: SystemCategoryKey | null = null,
  extra: { isOwn?: boolean; type?: string } = {}
) => ({ name: asStoredName(name), system_key, ...extra });

test.each([
  ['a default', cat('Dining', 'dining'), 'Храна', 'Dining'],
  ['moved to an owner who has one', cat('Dining 2', 'dining'), 'Храна 2', 'Dining 2'],
  ['a person’s own "Dining"', cat('Dining'), 'Dining', 'Dining'],
  ['Savings made by our code', cat('Savings', 'savings'), 'Спестявания', 'Savings'],
  ['the same, renamed', cat('Пенсия', 'savings'), 'Пенсия', 'Пенсия'],
  ['the same, renamed to "Savings 2"', cat('Savings 2', 'savings'), 'Savings 2', 'Savings 2'],
  ['a person’s own "Savings"', cat('Savings'), 'Savings', 'Savings'],
  ['a name that only begins like ours', cat('Dining out', 'dining'), 'Dining out', 'Dining out'],
  ['a key this version does not know', cat('X', 'new_key' as never), 'X', 'X'],
  ['not a key, though every object has it', cat('X', 'toString' as never), 'X', 'X'],
])('%s', (_what, category, bg, en) => {
  expect(categoryName(category, 'bg')).toBe(bg);
  expect(categoryName(category, 'en')).toBe(en);
});

test('all twelve names, as Niki approved them (2026-12-11)', () => {
  const shown = Object.entries(SYSTEM_CATEGORY_NAMES).map(([key, name]) =>
    categoryName(cat(name, key as SystemCategoryKey), 'bg')
  );
  expect(shown).toEqual([
    'Храна',
    'Транспорт',
    'Забавления',
    'Битови сметки',
    'Пазаруване',
    'Здраве',
    'Наем',
    'Заплата',
    'Свободна практика',
    'Инвестиции',
    'Подаръци',
    'Спестявания',
  ]);
});

test('every shape our answers use', () => {
  const name = asStoredName('Rent');
  const shapes: NamedCategory[] = [
    { name, system_key: 'rent' },
    { category_name: name, category_key: 'rent' },
    { categoryName: name, categoryKey: 'rent' },
  ];
  expect(shapes.map((shape) => categoryName(shape, 'bg'))).toEqual(['Наем', 'Наем', 'Наем']);
  // An answer cached before the marker existed.
  expect(categoryName({ category_name: name }, 'bg')).toBe('Rent');
});

describe('two equal names in one list', () => {
  const shown = (locale: 'bg' | 'en', ...list: NamedCategory[]) =>
    list.map((category) => categoryName(category, locale, list));
  const ours = cat('Dining', 'dining', { isOwn: true });
  const typed = cat('Храна', null, { isOwn: true });
  const shared = cat('Dining', 'dining', { isOwn: false });

  test.each([
    ['ours and their own', [ours, typed], ['Храна (стандартна)', 'Храна']],
    ['ours and one another member shares', [ours, shared], ['Храна', 'Храна (обща)']],
    ['all three', [ours, typed, shared], ['Храна (стандартна)', 'Храна', 'Храна (обща)']],
    ['their own and a shared one', [typed, shared], ['Храна', 'Храна (обща)']],
    ['different names', [ours, cat('Кафе')], ['Храна', 'Кафе']],
  ])('%s', (_what, list, expected) => {
    expect(shown('bg', ...list)).toEqual(expected);
  });

  test('in English the collision is another one', () => {
    expect(shown('en', ours, typed)).toEqual(['Dining', 'Храна']);
    expect(shown('en', ours, shared)).toEqual(['Dining', 'Dining (shared)']);
  });

  test('an income and an expense category never confuse', () => {
    const income = cat('Храна', null, { type: 'income' });
    expect(shown('bg', { ...ours, type: 'expense' }, income)).toEqual(['Храна', 'Храна']);
  });

  test('a single row has no addition, and a name with $& in it stays as typed', () => {
    expect(categoryName(ours, 'bg')).toBe('Храна');
    expect(categoryName(cat('$& и $1'), 'bg', [typed, ours])).toBe('$& и $1');
  });
});

test('sorted by the shown name, in the reader’s alphabet', () => {
  const list = [cat('Dining', 'dining'), cat('Rent', 'rent'), cat('Кафе'), cat('Ёлка')];
  const order = (locale: 'bg' | 'en') =>
    sortByCategoryName(list, locale).map((c) => categoryName(c, locale));
  expect(order('bg').filter((name) => name !== 'Ёлка')).toEqual(['Кафе', 'Наем', 'Храна']);
  expect(order('en').slice(0, 2)).toEqual(['Dining', 'Rent']);
  expect(storedName(list[0]!.name)).toBe('Dining'); // the list itself is untouched
});

test('the categories of a file, once each', () => {
  const a = { id: 'a', ...cat('Dining', 'dining') };
  const b = { id: 'b', ...cat('Храна') };
  expect(
    uniqueCategories([{ category: a }, { category: null }, { category: b }, { category: a }])
  ).toEqual([a, b]);
});
