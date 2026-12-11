/**
 * Roommates: bills are shared, everything else stays private. A wrong match SHOWS
 * somebody's spending to the household, so a name must contain the whole word.
 */
jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));

import { BILL_WORDS, isBillCategory } from '@/lib/services/householdService';

test.each([
  ['Rent'],
  ['rent & gas'],
  ['Utilities'],
  ['Wi-Fi'],
  ['WIFI'],
  ['Council  Tax 2026'],
  ['НАЕМ'],
  ['Сметки (ток)'],
  ['Ток/вода'],
])('%s is a bill', (name) => expect(isBillCategory(name)).toBe(true));

test.each([
  ['Parenting'], // "rent" is inside it
  ['Current account'],
  ['Trent'],
  ['Gasoline'],
  ['Powerlifting'],
  ['Watercolours'],
  ['Council'],
  ['Tax'],
  ['Стоки'], // "ток" is inside it
  ['Заводач'],
  ['Газирани напитки'],
  // Decided by Niki, 2026-12-11: wrongly private beats wrongly shown. The preset's
  // help text says that a category called "Bills" is shared by hand.
  ['Bills'],
  ['Medical bills'],
  ['Сметки'],
  ['Спестовна сметка'],
  [''],
  ['!!!'],
])('%s is not a bill', (name) => expect(isBillCategory(name)).toBe(false));

test('every word in the list is found by itself', () => {
  expect(BILL_WORDS.length).toBeGreaterThan(25);
  expect(BILL_WORDS.filter((word) => !isBillCategory(word))).toEqual([]);
});
