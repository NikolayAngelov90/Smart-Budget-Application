/**
 * The password rule (src/lib/validation/password.ts): Cyrillic letters are letters,
 * and no rule of before is dropped.
 */
import { passwordProblems, passwordStrength, serverPasswordRefusal } from '../password';

test.each([
  ['Парола-1234', []],
  ['Strong1!pass', []],
  ['Сигурна-Парола-2026', []],
  // Cyrillic letters used to count as special characters, and never as upper case.
  ['Парола1234', ['special']],
  ['парола-1234', ['upper']],
  ['ПАРОЛА-1234', ['lower']],
  ['Парола-абвг', ['digit']],
  ['Пар-1', ['length']],
  // Every rule of before is still there.
  ['longenough1!', ['upper']],
  ['LONGENOUGH1!', ['lower']],
  ['Longenough!', ['digit']],
  ['Longenough1', ['special']],
  ['Ab1!', ['length']],
  ['', ['length', 'upper', 'lower', 'digit', 'special']],
])('%j lacks %j', (password, problems) => {
  expect(passwordProblems(password)).toEqual(problems);
});

test('length counts characters, not UTF-16 units', () => {
  expect(passwordProblems('Аб1!😀😀😀')).toEqual(['length']); // 7 characters, 10 units
  expect(passwordProblems('Аб1!😀😀😀😀')).toEqual([]);
});

test.each([
  ['Парола-1234', 'medium'],
  ['Сигурна-Парола-2026', 'strong'],
  ['парола', 'weak'],
  ['Strong1!pass', 'strong'],
])('the meter: %j is %s', (password, level) => {
  expect(passwordStrength(password)).toBe(level);
});

test('a refusal is known by its code, never by its English text', () => {
  expect(serverPasswordRefusal({ code: 'weak_password' })).toBe('passwordRefusedByServer');
  expect(serverPasswordRefusal({ code: 'same_password' })).toBe('passwordSameAsOld');
  expect(serverPasswordRefusal({ code: 'email_exists' })).toBeNull();
  expect(serverPasswordRefusal(null)).toBeNull();
});
