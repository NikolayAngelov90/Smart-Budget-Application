/**
 * The root page's onboarding SKIP (silent-catch story, 2026-12-16). Skipping
 * writes the "onboarding done" flag twice: auth metadata (the ONLY copy the page
 * reads) and the profile preference. Neither failure blocks the way to the
 * dashboard; both used to vanish without a trace (the metadata result was never
 * read, and the profile PUT sat in an empty catch that also ignored !ok). Now
 * each failure is logged with a stable code.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { logger } from '@/lib/utils/logger';

// No onboarding_completed in user_metadata, so the page offers onboarding.
const db = createSupabaseMock({ user: { id: 'user-1' } });
db.client.auth.updateUser = jest.fn();
db.client.auth.onAuthStateChange = jest.fn(() => ({
  data: { subscription: { unsubscribe: jest.fn() } },
}));
jest.mock('@/lib/supabase/client', () => ({ createClient: () => db.client }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

/* eslint-disable import/first */
import Home from '@/app/page';
/* eslint-enable import/first */

const skip = async () => {
  render(<Home />, { wrapper: ChakraProvider });
  fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
};

beforeEach(() => {
  jest.clearAllMocks();
  (db.client.auth.updateUser as jest.Mock).mockResolvedValue({ data: {}, error: null });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
});

describe('onboarding skip, when saving "onboarding done" fails', () => {
  it('a refused auth-metadata write is logged', async () => {
    (db.client.auth.updateUser as jest.Mock).mockResolvedValue({
      data: {},
      error: { message: 'metadata refused' },
    });
    await skip();
    await waitFor(() =>
      expect(logger.warn).toHaveBeenCalledWith(
        'Onboarding',
        '[ONBOARDING_FLAG_SAVE_FAILED]',
        expect.objectContaining({ message: 'metadata refused' })
      )
    );
  });

  it.each([
    [
      'refused (500)',
      () => Promise.resolve({ ok: false, status: 500 }),
      ['[ONBOARDING_PREF_SAVE_FAILED] status 500'],
    ],
    [
      'unreachable',
      () => Promise.reject(new TypeError('Failed to fetch')),
      ['[ONBOARDING_PREF_SAVE_FAILED]', expect.objectContaining({ message: 'Failed to fetch' })],
    ],
  ])('a profile write that is %s is logged', async (_label, put, logged: unknown[]) => {
    (global.fetch as jest.Mock).mockImplementation(put);
    await skip();
    await waitFor(() => expect(logger.warn).toHaveBeenCalledWith('Onboarding', ...logged));
  });

  it('CONTROL: both writes succeed, nothing is logged', async () => {
    await skip();
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith('/api/user/profile', expect.anything())
    );
    expect(db.client.auth.updateUser).toHaveBeenCalledWith({
      data: { onboarding_completed: true },
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
