/**
 * @jest-environment node
 *
 * The edit route's category rules, without a database: what it asks, and what it
 * writes. The same rules through the real policies, including who can then SEE the
 * row, are in src/lib/test-utils/__tests__/transaction-edit.rls.test.ts.
 */
// The ECB conversion after a write is its own seam, tested on the real stack
// (currency-save-path.rls.test.ts); this suite is about other behaviour.
jest.mock('@/lib/services/transactionConversion', () => ({
  convertAfterWrite: jest.fn().mockResolvedValue('converted'),
  convertPendingTransactions: jest.fn(),
}));

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));
jest.mock('@/lib/services/subscriptionService', () => ({ moveKeptLastCharge: jest.fn() }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type { NextRequest } from 'next/server';
import { createClient, createServiceRoleClient } from '@/lib/supabase/server';
import { createSupabaseMock, type SupabaseMock } from '@/test-utils/supabaseChain';
import { moveKeptLastCharge } from '@/lib/services/subscriptionService';
import { logger } from '@/lib/utils/logger';
import { PUT } from '../[id]/route';

const USER = 'member';
const SHARED = { id: 'shared', name: 'Храна', type: 'expense', household_id: 'hh-1' };
const PERSONAL = { id: 'mine', name: 'Кафе', type: 'expense', household_id: null };
const STORED = { category_id: 'mine', type: 'expense', allowance_id: null };

let db: SupabaseMock;
/** What the update answers with: the stored transaction after the edit. */
let saved: object = { id: 't1' };
beforeEach(() => {
  saved = { id: 't1' };
  (moveKeptLastCharge as jest.Mock).mockReset().mockResolvedValue(1);
});
/** `current`: the stored transaction, or null/an error. `category`: what the policies let the caller see. */
async function edit(
  body: object,
  current: object | null,
  category: object | null = null,
  currentError: unknown = null
) {
  db = createSupabaseMock({
    user: { id: USER },
    tables: {
      transactions: [
        { data: current, error: currentError },
        { data: saved, error: null },
      ],
      categories: { data: category, error: null },
    },
  });
  (createClient as jest.Mock).mockResolvedValue(db.client);
  const res = await PUT({ json: async () => ({ amount: 5, ...body }) } as unknown as NextRequest, {
    params: Promise.resolve({ id: 't1' }),
  });
  const { code } = await res.json();
  return code === undefined ? res.status : `${res.status} ${code}`;
}
const written = () => db.allCallsTo('transactions', 'update')[0]?.[0];

test('the category lookup is left to the policies; the transaction stays the caller’s own', async () => {
  expect(await edit({ category_id: 'shared' }, STORED, SHARED)).toBe(200);
  expect(db.allCallsTo('categories', 'eq')).toEqual([['id', 'shared']]);
  expect(db.allCallsTo('transactions', 'eq')).toEqual([
    ['id', 't1'],
    ['user_id', USER],
    ['id', 't1'],
    ['user_id', USER],
  ]);
});

test('household_id follows a move, both ways', async () => {
  await edit({ category_id: 'shared' }, STORED, SHARED);
  expect(written()).toMatchObject({ category_id: 'shared', household_id: 'hh-1' });
  await edit({ category_id: 'mine' }, { ...STORED, category_id: 'shared' }, PERSONAL);
  expect(written()).toMatchObject({ category_id: 'mine', household_id: null });
});

test('no move: household_id is not written, and the category is not even looked up', async () => {
  const inShared = { ...STORED, category_id: 'shared' };
  expect(await edit({ category_id: 'shared', type: 'expense' }, inShared)).toBe(200);
  expect(written()).not.toHaveProperty('household_id');
  expect(db.allCallsTo('categories', 'eq')).toEqual([]);
});

test.each([
  [
    'a category the caller cannot see',
    { category_id: 'x' },
    STORED,
    null,
    '400 CATEGORY_NOT_FOUND',
  ],
  [
    'a category of the other type',
    { category_id: 'shared', type: 'income' },
    STORED,
    SHARED,
    '400 CATEGORY_TYPE_MISMATCH',
  ],
  [
    'the type changed, the category not',
    { category_id: 'mine', type: 'income' },
    STORED,
    PERSONAL,
    '400 CATEGORY_TYPE_MISMATCH',
  ],
  [
    'a move to a category that does not fit the stored type',
    { category_id: 'shared' },
    { ...STORED, type: 'income' },
    SHARED,
    '400 CATEGORY_TYPE_MISMATCH',
  ],
  [
    'allowance spending into a shared category',
    { category_id: 'shared' },
    { ...STORED, allowance_id: 'a1' },
    SHARED,
    '400 ALLOWANCE_NOT_ALLOWED',
  ],
  [
    'a transaction that is not theirs',
    { category_id: 'shared' },
    null,
    SHARED,
    '404 TRANSACTION_NOT_FOUND',
  ],
])('refused, and nothing is written: %s', async (_what, body, current, category, status) => {
  expect(await edit(body, current, category)).toBe(status);
  expect(written()).toBeUndefined();
});

test('allowance spending may move between personal categories', async () => {
  const stored = { ...STORED, category_id: 'other', allowance_id: 'a1' };
  expect(await edit({ category_id: 'mine' }, stored, PERSONAL)).toBe(200);
});

test('a failed read is a 500, not "not found"', async () => {
  expect(await edit({ category_id: 'mine' }, null, null, { message: 'timeout' })).toBe(
    '500 INTERNAL_ERROR'
  );
  expect(written()).toBeUndefined();
});

describe('a kept subscription of the merchant counts again at once after an edit too (Niki, 2026-12-25)', () => {
  const netflix = { id: 't1', type: 'expense', notes: 'Netflix', date: '2026-12-20' };

  test('with the day and the merchant as SAVED, whichever of them was edited', async () => {
    saved = netflix;
    expect(await edit({ category_id: 'mine', date: '2026-12-20' }, STORED)).toBe(200);
    expect(moveKeptLastCharge).toHaveBeenCalledWith(db.client, USER, 'Netflix', '2026-12-20');
  });

  test.each([
    ['income', { ...netflix, type: 'income' }],
    ['no merchant', { ...netflix, notes: null }],
  ])('%s: nothing to move', async (_what, row) => {
    saved = row;
    expect(await edit({ category_id: 'mine', amount: 6 }, STORED)).toBe(200);
    expect(moveKeptLastCharge).not.toHaveBeenCalled();
  });

  test('a failed move never fails the edit', async () => {
    saved = netflix;
    (moveKeptLastCharge as jest.Mock).mockRejectedValue(new Error('db down'));
    expect(await edit({ category_id: 'mine', amount: 6 }, STORED)).toBe(200);
    expect(logger.warn).toHaveBeenCalledWith(
      'Transactions',
      expect.stringContaining('[SUBS_KEPT]'),
      expect.any(Error)
    );
  });
});

describe('the policy refuses the row: the person has left its household', () => {
  const REFUSED = { data: null, error: { code: '42501', message: 'row-level security' } };
  const KEPT = { category_id: 'theirs', type: 'expense', allowance_id: null };
  async function put(body: object, refusal: typeof REFUSED, serverError: unknown = null) {
    db = createSupabaseMock({
      user: { id: USER },
      tables: {
        transactions: [
          { data: KEPT, error: null },
          refusal,
          { data: { id: 't1', category: null }, error: null },
        ],
        categories: { data: PERSONAL, error: null },
      },
    });
    const server = createSupabaseMock({
      tables: { transactions: { data: null, error: serverError } },
    });
    (createClient as jest.Mock).mockResolvedValue(db.client);
    (createServiceRoleClient as jest.Mock).mockReset().mockReturnValue(server.client);
    const res = await PUT({ json: async () => body } as unknown as NextRequest, {
      params: Promise.resolve({ id: 't1' }),
    });
    return { status: res.status, body: await res.json(), server };
  }

  test('the server writes it, as the owner of the row; the person reads it back', async () => {
    const { status, body, server } = await put({ amount: 7, category_id: 'theirs' }, REFUSED);
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ id: 't1', category: null });
    expect(server.allCallsTo('transactions', 'eq')).toEqual([
      ['id', 't1'],
      ['user_id', USER],
    ]);
    const [[sent]] = server.allCallsTo('transactions', 'update') as [[object]];
    expect(sent).toMatchObject({ amount: 7, category_id: 'theirs' });
    expect(sent).not.toHaveProperty('household_id');
    // The answer does not come from the server's client, which could read the category.
    expect(server.allCallsTo('transactions', 'select')).toEqual([]);
  });

  test('not for an edit that sets a household, nor for any other error', async () => {
    const moved = await put({ amount: 7, category_id: 'mine' }, REFUSED);
    expect(moved.status).toBe(500);
    expect(createServiceRoleClient).not.toHaveBeenCalled();
    const broken = await put(
      { amount: 7, category_id: 'theirs' },
      { data: null, error: { code: '57014', message: 'timeout' } }
    );
    expect(broken.status).toBe(500);
    expect(createServiceRoleClient).not.toHaveBeenCalled();
  });

  test('the server fails too: an error, never a success', async () => {
    expect((await put({ amount: 7, category_id: 'theirs' }, REFUSED, { code: 'x' })).status).toBe(
      500
    );
  });
});
