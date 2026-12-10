/**
 * LIBRARY ENGLISH (Phase B): the words Chakra hard-codes, in Bulgarian.
 *
 * Chakra puts English on the page that no message file holds: a spinner's
 * "Loading...", a close button's "Close", six toast regions called
 * "Notifications-top" ... The sign-in render check cannot see the last two,
 * because jest.setup.js stubs useToast and no provider is rendered there. Here
 * the app's REAL Providers render with the REAL next-intl, bg.json and toasts,
 * and the whole body is scanned, portals included.
 *
 * The must-finds render the same things with plain Chakra: if the scan were
 * blind, or Chakra stopped hard-coding these words, they would say so.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import bg from '../../../messages/bg.json';
import en from '../../../messages/en.json';
import { latinWords } from '@/test-utils/latinWords';

jest.unmock('next-intl');
// The real Chakra, toasts included: jest.setup.js replaces useToast.
jest.mock('@chakra-ui/react', () => jest.requireActual('@chakra-ui/react'));
jest.mock('@/hooks/usePWAAnalytics', () => ({ usePWAAnalytics: () => {} }));
jest.mock('@/i18n/detectLocale', () => ({ detectAndSetLocale: () => {} }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');

/* eslint-disable import/first */
import {
  Button,
  ChakraProvider,
  CloseButton,
  Modal,
  ModalContent,
  useToast,
} from '@chakra-ui/react';
import { Providers } from '@/app/providers';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { GoalForm } from '@/components/goals/GoalForm';
import { ConfirmDeleteModal } from '@/components/settings/ConfirmDeleteModal';
/* eslint-enable import/first */

const REGIONS = '[id^="chakra-toast-manager-"]';
const regionNames = () =>
  [...document.querySelectorAll(REGIONS)].map((r) => r.getAttribute('aria-label') ?? '');

/** The regions mount in a portal and are named a tick after the first paint. */
const regionsNamed = () => waitFor(() => expect(regionNames()).toContain(bg.common.toastRegionTop));

function tree(locale: 'bg' | 'en', ui: React.ReactElement) {
  return (
    <NextIntlClientProvider locale={locale} messages={locale === 'bg' ? bg : en}>
      <Providers>{ui}</Providers>
    </NextIntlClientProvider>
  );
}

function ToastProbe({ onClosed }: { onClosed?: () => void }) {
  const toast = useToast();
  return (
    <button
      onClick={() =>
        toast({
          title: 'Запазено',
          description: 'Готово',
          status: 'success',
          duration: null,
          isClosable: true,
          onCloseComplete: onClosed,
        })
      }
    >
      покажи
    </button>
  );
}

describe('library English, through the real providers in Bulgarian', () => {
  it('the six toast regions have distinct Bulgarian names', async () => {
    render(tree('bg', <p>Начало</p>));
    await waitFor(() => expect(regionNames()).toContain(bg.common.toastRegionTop));
    expect(regionNames()).toHaveLength(6);
    expect(new Set(regionNames()).size).toBe(6);
    expect(latinWords(document.body)).toEqual([]);
  });

  it('the region names follow a language change', async () => {
    const { rerender } = render(tree('en', <p>x</p>));
    await waitFor(() => expect(regionNames()).toContain(en.common.toastRegionTop));
    rerender(tree('bg', <p>x</p>));
    await waitFor(() => expect(regionNames()).toContain(bg.common.toastRegionTop));
    expect(regionNames()).not.toContain(en.common.toastRegionTop);
  });

  it('a closable toast: shown, read in Bulgarian, and its close button works', async () => {
    const closed = jest.fn();
    render(tree('bg', <ToastProbe onClosed={closed} />));
    fireEvent.click(screen.getByText('покажи'));
    await screen.findByText('Запазено');
    expect(screen.getByText('Готово')).toBeInTheDocument();
    expect(latinWords(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: bg.common.close }));
    await waitFor(() => expect(screen.queryByText('Запазено')).toBeNull());
  });

  it('a loading button and a page spinner', async () => {
    render(
      tree(
        'bg',
        <>
          <Button isLoading spinner={<LocalizedSpinner />}>
            Запази
          </Button>
          <LocalizedSpinner size="xl" />
        </>
      )
    );
    await regionsNamed();
    expect(screen.getAllByText(bg.common.loading)).toHaveLength(2);
    expect(latinWords(document.body)).toEqual([]);
  });

  it('dialogs: the goal form and the account deletion', async () => {
    const goal = render(tree('bg', <GoalForm isOpen onClose={() => {}} onSuccess={() => {}} />));
    expect(await screen.findByRole('button', { name: bg.common.close })).toBeInTheDocument();
    expect(latinWords(document.body)).toEqual([]);
    goal.unmount();

    render(
      tree(
        'bg',
        <ConfirmDeleteModal
          isOpen
          onClose={() => {}}
          onConfirm={async () => {}}
          isDeleting={false}
        />
      )
    );
    expect(await screen.findByRole('button', { name: bg.common.close })).toBeInTheDocument();
    // DELETE is the typed confirmation word, English in both languages until
    // Niki decides otherwise (glossary rule 9); CSV is a file format.
    expect(latinWords(document.body).filter((w) => !['DELETE', 'CSV'].includes(w))).toEqual([]);
  });
});

describe('library English: its must-finds, with plain Chakra', () => {
  it('reports the toast regions, a close button, a toast and a loading button', async () => {
    render(
      <ChakraProvider>
        <CloseButton />
        <Button isLoading>Запази</Button>
        <ToastProbe />
      </ChakraProvider>
    );
    fireEvent.click(screen.getByText('покажи'));
    await screen.findByText('Запазено');
    const words = latinWords(document.body);
    expect(words.filter((w) => w === 'Notifications')).toHaveLength(6);
    expect(words.filter((w) => w === 'Close')).toHaveLength(2); // the button, the toast
    expect(words).toContain('Loading');
  });

  it('a Modal adds no English of its own', async () => {
    render(
      tree(
        'bg',
        <Modal isOpen onClose={() => {}}>
          <ModalContent>Текст</ModalContent>
        </Modal>
      )
    );
    await regionsNamed();
    expect(latinWords(document.body)).toEqual([]);
  });
});
