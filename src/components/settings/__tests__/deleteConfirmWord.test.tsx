/**
 * The word typed to delete an account, in both languages, through the REAL message
 * files and next-intl: the prompt shows the word, and only an accepted word enables
 * the button (docs/bg-glossary-and-style.md, rule 9).
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import { confirmsDeletion } from '@/components/settings/deleteConfirmWord';

jest.unmock('next-intl');
let mockLocale: 'bg' | 'en' = 'bg';
jest.mock('@/i18n/useAppLocale', () => ({ useAppLocale: () => mockLocale }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');
// eslint-disable-next-line import/first
import { ConfirmDeleteModal } from '@/components/settings/ConfirmDeleteModal';

function open(locale: 'bg' | 'en') {
  mockLocale = locale;
  const onConfirm = jest.fn(async () => {});
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'bg' ? bg : en}>
      <ChakraProvider>
        <ConfirmDeleteModal isOpen onClose={() => {}} onConfirm={onConfirm} isDeleting={false} />
      </ChakraProvider>
    </NextIntlClientProvider>
  );
  const messages = locale === 'bg' ? bg : en;
  const button = screen.getByRole('button', { name: messages.settings.confirmDeletion });
  const type = (word: string) =>
    fireEvent.change(screen.getByTestId('delete-confirm-word'), { target: { value: word } });
  return { button, type, onConfirm };
}

test('the prompt shows the word of the language', () => {
  open('bg');
  expect(screen.getByText(/Въведете „ИЗТРИЙ“ за потвърждение/)).toBeInTheDocument();
});

test('the export is on the Data page: named and linked, in Bulgarian', () => {
  open('bg');
  expect(
    screen.getByText(/експортирайте данните си с бутона „Експорт на всички транзакции \(CSV\)“/)
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Експорт на данни' })).toHaveAttribute(
    'href',
    '/settings/data'
  );
  expect(screen.queryByText(/по-горе/)).not.toBeInTheDocument();
});

test('in English, as before: DELETE', () => {
  open('en');
  expect(screen.getByText(/Type DELETE to confirm/)).toBeInTheDocument();
});

describe.each([
  [
    'bg',
    [
      'ИЗТРИЙ',
      'изтрий',
      '  Изтрий  ',
      'изтрии\u0306' /* й as и + a separate accent */,
      'DELETE',
      'delete',
    ],
    ['ИЗТРИ', 'ИЗТРИЙ!', 'DELET', 'изтрий изтрий', ''],
  ],
  ['en', ['DELETE', 'delete', ' Delete '], ['ИЗТРИЙ', 'изтрий', 'DELET', 'DELETE IT', '']],
] as const)('%s', (locale, accepted, refused) => {
  test.each(accepted)('%j enables the button', (word) => {
    const { button, type } = open(locale);
    expect(button).toBeDisabled();
    type(word);
    expect(button).not.toBeDisabled();
  });

  test.each(refused)('%j does not', (word) => {
    const { button, type } = open(locale);
    type(word);
    expect(button).toBeDisabled();
  });
});

test('pressing the button after the word sends the password', async () => {
  const { button, type, onConfirm } = open('bg');
  fireEvent.change(screen.getByPlaceholderText(bg.settings.yourPassword), {
    target: { value: 'secret' },
  });
  type('изтрий');
  fireEvent.click(button);
  expect(onConfirm).toHaveBeenCalledWith('secret');
});

test('the Bulgarian upper case of „й“ is „Й“, not the Turkish rules', () => {
  expect(confirmsDeletion('изтрий', 'ИЗТРИЙ', 'bg')).toBe(true);
  expect('изтрий'.toLocaleUpperCase('bg')).toBe('ИЗТРИЙ'); // CONTROL
});
