/**
 * In a household already (Niki, 2027-01-02): creating one or accepting an invitation says so, in
 * the reader's language, and the screen then shows the household instead of the form that can only
 * be refused again. Through the real components; English messages from jest.setup.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { useSearchParams } from 'next/navigation';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { HouseholdCreateCard } from '../HouseholdCreateCard';
import { PendingInviteBanner } from '../PendingInviteBanner';
import bg from '../../../../messages/bg.json';

const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: () => mockToast,
}));
const toasts = () => mockToast.mock.calls.map(([t]) => [t.status, t.title]);

const mockHouseholdMutate = jest.fn();
const mockGlobalMutate = jest.fn();
let mockInvites: object[] = [];
jest.mock('@/lib/hooks/useHousehold', () => ({
  useHousehold: () => ({ household: null, mutate: mockHouseholdMutate }),
}));
jest.mock('@/lib/hooks/useMyInvitations', () => ({
  useMyInvitations: () => ({ invitations: mockInvites, isLoading: false, mutate: jest.fn() }),
}));
jest.mock('swr', () => ({ useSWRConfig: () => ({ mutate: mockGlobalMutate }) }));
const db = createSupabaseMock({ user: { id: 'user-1' } });
jest.mock('@/lib/supabase/client', () => ({ createClient: () => db.client }));

/* eslint-disable import/first */
import JoinPage from '@/app/join/page';
/* eslint-enable import/first */

const ALREADY = 'You already belong to a household.';
// A plain response: this jsdom has no usable Response constructor.
const answer = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 300, status, json: async () => body });
const refused = (code: string, status = 409) =>
  answer(status, { error: { code, message: 'English for the log' } });

const create = () => {
  render(<HouseholdCreateCard />, { wrapper: ChakraProvider });
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Our place' } });
  fireEvent.click(screen.getByRole('button', { name: /create/i }));
};
const accept = () => {
  mockInvites = [{ id: 'i-1', token: 't-1', householdName: 'Home' }];
  render(<PendingInviteBanner />, { wrapper: ChakraProvider });
  fireEvent.click(screen.getByRole('button'));
};

beforeEach(() => {
  jest.clearAllMocks();
  mockInvites = [];
});

it('the text exists in Bulgarian', () => {
  expect(bg.join.errorAlreadyMember).toBe('Вече принадлежите към домакинство.');
});

it('creating: the reason, and the household is read again', async () => {
  global.fetch = jest.fn(() => refused('ALREADY_IN_HOUSEHOLD')) as never;
  create();
  await waitFor(() => expect(toasts()).toEqual([['error', ALREADY]]));
  expect(mockHouseholdMutate).toHaveBeenCalledTimes(1);
});

it('accepting from the banner: the same', async () => {
  global.fetch = jest.fn(() => refused('ALREADY_IN_HOUSEHOLD')) as never;
  accept();
  await waitFor(() => expect(toasts()).toEqual([['error', ALREADY]]));
  expect(mockGlobalMutate).toHaveBeenCalledWith('/api/households');
});

it('accepting from the link: the page says it too, with no „Accept“ left', async () => {
  (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams('token=tok-1'));
  global.fetch = jest.fn((_url: string, init?: RequestInit) =>
    init?.method === 'POST'
      ? refused('ALREADY_IN_HOUSEHOLD')
      : answer(200, { data: { valid: true, householdName: 'Home' } })
  ) as never;
  render(<JoinPage />, { wrapper: ChakraProvider });
  fireEvent.click(await screen.findByRole('button', { name: 'Accept invitation' }));
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).not.toBeInTheDocument()
  );
  expect(screen.getByText(ALREADY)).toBeInTheDocument();
  expect(toasts()).toEqual([['error', ALREADY]]);
  expect(mockGlobalMutate).toHaveBeenCalledWith('/api/households');
});

it('CONTROL: any other failure keeps its own text and reads nothing again', async () => {
  global.fetch = jest.fn(() => refused('INTERNAL_ERROR', 500)) as never;
  create();
  await waitFor(() =>
    expect(toasts()).toEqual([['error', "Couldn't create the household. Please try again."]])
  );
  expect(mockHouseholdMutate).not.toHaveBeenCalled();
});
