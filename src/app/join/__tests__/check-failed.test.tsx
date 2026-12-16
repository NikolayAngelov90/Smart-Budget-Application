/**
 * /join when the invitation CHECK fails (silent-catch story, 2026-12-16).
 *
 * Before: any failure (network, a 5xx, an answer without data) was shown as
 * "This invitation link is invalid.", which the code did not know. Now "invalid"
 * appears only when the server ANSWERED invalid. A failed check says so
 * (join.errorUnverified, approved by Niki) and offers Retry (common.retry).
 * Through the real page: JoinPage -> validate -> fetch, with English messages.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { useSearchParams } from 'next/navigation';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { logger } from '@/lib/utils/logger';

const db = createSupabaseMock({ user: { id: 'user-1' } });
jest.mock('@/lib/supabase/client', () => ({ createClient: () => db.client }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

/* eslint-disable import/first */
import JoinPage from '@/app/join/page';
/* eslint-enable import/first */

const INVALID = 'This invitation link is invalid.';
const UNVERIFIED = "We couldn't check this invitation. Please try again.";

// A plain response: this jsdom has no usable Response constructor.
const answer = (status: number, body: unknown) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body });

beforeEach(() => {
  jest.clearAllMocks();
  (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams('token=tok-1'));
});

const renderPage = () => render(<JoinPage />, { wrapper: ChakraProvider });

describe('/join, when the invitation check fails', () => {
  it.each([
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the server answers 503', () => answer(503, { error: { code: 'INTERNAL_ERROR' } })],
    ['a 200 arrives without data', () => answer(200, {})],
  ])('%s: it says the check failed, never "invalid", and offers Retry', async (_l, check) => {
    global.fetch = jest.fn(check) as unknown as typeof fetch;
    renderPage();

    expect(await screen.findByText(UNVERIFIED)).toBeInTheDocument();
    expect(screen.queryByText(INVALID)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    const [tag, message] = (logger.warn as jest.Mock).mock.calls[0] ?? [];
    expect([tag, String(message).startsWith('[INVITATION_CHECK_FAILED]')]).toEqual(['Join', true]);
  });

  it('Retry checks again, and a good answer then shows the invitation', async () => {
    global.fetch = jest
      .fn()
      .mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
      .mockImplementationOnce(() =>
        answer(200, { data: { valid: true, householdName: 'Home' } })
      ) as unknown as typeof fetch;
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('button', { name: 'Accept invitation' })).toBeInTheDocument();
    expect(screen.queryByText(UNVERIFIED)).not.toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

describe('/join, CONTROL: a real invalid answer', () => {
  it('"invalid" stays for an invitation the server said is invalid, with no Retry', async () => {
    global.fetch = jest.fn(() =>
      answer(200, { data: { valid: false, reason: 'invalid' } })
    ) as unknown as typeof fetch;
    renderPage();

    expect(await screen.findByText(INVALID)).toBeInTheDocument();
    expect(screen.queryByText(UNVERIFIED)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    await waitFor(() => expect(logger.warn).not.toHaveBeenCalled());
  });
});
