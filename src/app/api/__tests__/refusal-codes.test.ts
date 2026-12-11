/**
 * @jest-environment node
 *
 * WHICH code each refusal carries (Phase B, PR 3). The screen shows the code's
 * text and nothing else, so a wrong code is a wrong reason told to a person, and
 * no other test would notice: the type only says the code exists.
 */
jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));
jest.mock('@/lib/services/insightService', () => ({
  checkAndTriggerForTransactionCount: jest.fn(),
}));
jest.mock('@/lib/ai/nudgeEngine', () => ({ evaluateNudge: jest.fn() }));
jest.mock('@/lib/services/pushService', () => ({ dispatchCategorizedPush: jest.fn() }));
jest.mock('@/lib/services/householdService', () => ({ getCurrentHousehold: jest.fn() }));
jest.mock('@/lib/services/valuesService', () => ({
  createValue: jest.fn(),
  updateValue: jest.fn(),
  deleteValue: jest.fn(),
  getValuesPlan: jest.fn(),
}));
jest.mock('@/lib/services/invitationService', () => ({
  ...jest.requireActual('@/lib/services/invitationService'),
  acceptInvitation: jest.fn(),
}));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock, type SupabaseMockOptions } from '@/test-utils/supabaseChain';
import { POST as createTransaction } from '../transactions/route';
import { PUT as updateTransaction } from '../transactions/[id]/route';
import { POST as createCategory } from '../categories/route';
import { DELETE as deleteCategory } from '../categories/[id]/route';
import { POST as createValue } from '../values/route';
import { PATCH as updateValue } from '../values/[id]/route';
import { POST as acceptInvitation } from '../invitations/accept/route';
import {
  createValue as createValueRow,
  updateValue as updateValueRow,
} from '@/lib/services/valuesService';
import * as invitations from '@/lib/services/invitationService';

const USER = 'user-1';
const ctx = { params: Promise.resolve({ id: 'x1' }) };
const req = (body: unknown) =>
  ({
    url: 'http://localhost/api/x',
    json: async () => body,
  }) as unknown as NextRequest;

function db(
  tables: SupabaseMockOptions['tables'] = {},
  user: { id: string } | null = { id: USER }
) {
  (createClient as jest.Mock).mockResolvedValue(createSupabaseMock({ user, tables }).client);
}
const row = (data: unknown) => ({ data, error: null });
async function refusal(res: Response) {
  const body = await res.json();
  return [res.status, body.code ?? body.error.code]; // the flat and the nested shape
}

const FOOD = { id: 'c1', name: 'Храна', type: 'expense', household_id: null, is_predefined: false };
const TX = { amount: 12.5, type: 'expense', category_id: 'c1', date: '2026-01-15' };

beforeEach(() => jest.clearAllMocks());

describe('POST /api/transactions', () => {
  test.each([
    ['no amount', { amount: 0 }, 'AMOUNT_NOT_POSITIVE'],
    ['three decimals', { amount: 12.505 }, 'AMOUNT_TOO_PRECISE'],
    ['an unknown type', { type: 'gift' }, 'INVALID_INPUT'],
    ['no category', { category_id: '' }, 'CATEGORY_REQUIRED'],
    ['no date', { date: '' }, 'DATE_REQUIRED'],
    ['a future date', { date: '2999-01-01' }, 'DATE_IN_FUTURE'],
    ['a long note', { notes: 'x'.repeat(101) }, 'INVALID_INPUT'],
  ])('%s', async (_what, change, code) => {
    db({ categories: row(FOOD) });
    expect(await refusal(await createTransaction(req({ ...TX, ...change })))).toEqual([400, code]);
  });

  test.each([
    ['a category that is not there', null, {}, 'CATEGORY_NOT_FOUND'],
    ['a category of the other type', { ...FOOD, type: 'income' }, {}, 'CATEGORY_TYPE_MISMATCH'],
    [
      'income counted toward the allowance',
      { ...FOOD, type: 'income' },
      { type: 'income', allowance_id: 'a1' },
      'ALLOWANCE_NOT_ALLOWED',
    ],
    [
      'a shared category counted toward the allowance',
      { ...FOOD, household_id: 'hh-1' },
      { allowance_id: 'a1' },
      'ALLOWANCE_NOT_ALLOWED',
    ],
    ["someone else's allowance", FOOD, { allowance_id: 'a1' }, 'ALLOWANCE_NOT_ALLOWED'],
  ])('%s', async (_what, category, change, code) => {
    db({ categories: row(category), personal_allowances: row(null) });
    expect(await refusal(await createTransaction(req({ ...TX, ...change })))).toEqual([400, code]);
  });
});

describe('PUT /api/transactions/[id]', () => {
  test.each([
    ['nothing to change', {}, FOOD, 'INVALID_INPUT'],
    ['a negative amount', { amount: -1 }, FOOD, 'AMOUNT_NOT_POSITIVE'],
    ['three decimals', { amount: 12.505 }, FOOD, 'AMOUNT_TOO_PRECISE'],
    ['an unknown type', { type: 'gift' }, FOOD, 'INVALID_INPUT'],
    ['a category that is not there', { category_id: 'c9' }, null, 'CATEGORY_NOT_FOUND'],
    [
      'a category of the other type',
      { category_id: 'c1', type: 'income' },
      FOOD,
      'CATEGORY_TYPE_MISMATCH',
    ],
    ['a future date', { date: '2999-01-01' }, FOOD, 'DATE_IN_FUTURE'],
    ['a long note', { notes: 'x'.repeat(101) }, FOOD, 'INVALID_INPUT'],
    ['an unknown currency', { amount: 1, currency: 'XYZ' }, FOOD, 'INVALID_INPUT'],
  ])('%s', async (_what, body, category, code) => {
    // The route compares with the stored transaction before it looks the category up.
    const stored = { category_id: 'c1', type: 'expense', allowance_id: null };
    db({ categories: row(category), transactions: row(stored) });
    expect(await refusal(await updateTransaction(req(body), ctx))).toEqual([400, code]);
  });

  test('allowance spending into a shared category', async () => {
    db({
      categories: row({ ...FOOD, id: 'c2', household_id: 'hh-1' }),
      transactions: row({ category_id: 'c1', type: 'expense', allowance_id: 'a1' }),
    });
    expect(await refusal(await updateTransaction(req({ category_id: 'c2' }), ctx))).toEqual([
      400,
      'ALLOWANCE_NOT_ALLOWED',
    ]);
  });

  test('a transaction that is not there, found when the category is checked', async () => {
    db({ transactions: row(null) });
    expect(await refusal(await updateTransaction(req({ category_id: 'c1' }), ctx))).toEqual([
      404,
      'TRANSACTION_NOT_FOUND',
    ]);
  });

  test('a transaction that is not there', async () => {
    db({ transactions: { data: null, error: { code: 'PGRST116' } } });
    expect(await refusal(await updateTransaction(req({ amount: 5 }), ctx))).toEqual([
      404,
      'TRANSACTION_NOT_FOUND',
    ]);
  });
});

describe('categories', () => {
  const NEW = { name: 'Храна', color: '#4299e1', type: 'expense' };

  test('creating: a refused name, no household, a name already used', async () => {
    db();
    expect(await refusal(await createCategory(req({ ...NEW, name: '' })))).toEqual([
      400,
      'INVALID_INPUT',
    ]);
    db({ household_members: row(null) });
    expect(await refusal(await createCategory(req({ ...NEW, shared: true })))).toEqual([
      403,
      'HOUSEHOLD_REQUIRED',
    ]);
    db({ categories: row({ id: 'c1', name: 'Храна' }) });
    expect(await refusal(await createCategory(req(NEW)))).toEqual([409, 'CATEGORY_NAME_TAKEN']);
  });

  test.each([
    [
      'one that is not there',
      [{ data: null, error: { code: 'PGRST116' } }],
      '',
      404,
      'CATEGORY_NOT_FOUND',
    ],
    ['a built-in one', [row({ ...FOOD, is_predefined: true })], '', 403, 'CATEGORY_PREDEFINED'],
    ['one in use', [row(FOOD)], '', 409, 'CATEGORY_HAS_TRANSACTIONS'],
    ['moving to itself', [row(FOOD)], 'x1', 400, 'REASSIGN_TARGET_INVALID'],
    ['moving to one that is gone', [row(FOOD), row(null)], 'c2', 400, 'REASSIGN_TARGET_INVALID'],
    [
      'moving to one of the other type',
      [row(FOOD), row({ id: 'c2', type: 'income' })],
      'c2',
      400,
      'REASSIGN_TARGET_INVALID',
    ],
  ])('deleting: %s', async (_what, categories, reassignTo, status, code) => {
    db({ categories, transactions: { data: null, error: null, count: 3 } });
    expect(
      await refusal(await deleteCategory(req(reassignTo ? { reassignTo } : null), ctx))
    ).toEqual([status, code]);
  });
});

test('values: a name already used, and one the service refuses', async () => {
  db();
  for (const [message, expected] of [
    ['A value with that name already exists', [409, 'VALUE_NAME_TAKEN']],
    ['Value name must be 1–50 characters', [400, 'INVALID_INPUT']],
    ['connection lost', [500, 'INTERNAL_ERROR']],
  ] as const) {
    (createValueRow as jest.Mock).mockRejectedValueOnce(new Error(message));
    (updateValueRow as jest.Mock).mockRejectedValueOnce(new Error(message));
    expect(await refusal(await createValue(req({ name: 'Здраве' })))).toEqual(expected);
    expect(await refusal(await updateValue(req({ name: 'Здраве' }), ctx))).toEqual(expected);
  }
});

describe('accepting an invitation', () => {
  test.each([
    ['a link that is not valid', new invitations.InvalidTokenError(), 404, 'INVITATION_INVALID'],
    [
      'one already used or revoked',
      new invitations.InvitationNotPendingError(),
      409,
      'INVITATION_NOT_PENDING',
    ],
    ['an expired one', new invitations.InvitationExpiredError(), 410, 'INVITATION_EXPIRED'],
    [
      'one for another email',
      new invitations.EmailMismatchError(),
      403,
      'INVITATION_EMAIL_MISMATCH',
    ],
    [
      'already in a household',
      new invitations.AlreadyInHouseholdError(),
      409,
      'ALREADY_IN_HOUSEHOLD',
    ],
    ['anything else', new Error('connection lost'), 500, 'INTERNAL_ERROR'],
  ])('%s', async (_what, error, status, code) => {
    db();
    (invitations.acceptInvitation as jest.Mock).mockRejectedValueOnce(error);
    const token = '3f2b8a52-7c55-4d0e-9d7a-0d4a3a0c1b11';
    expect(await refusal(await acceptInvitation(req({ token })))).toEqual([status, code]);
  });
});

test('signed out: every one of them says so', async () => {
  db({}, null);
  for (const res of [
    await createTransaction(req(TX)),
    await updateTransaction(req({ amount: 1 }), ctx),
    await createCategory(req({})),
    await deleteCategory(req(null), ctx),
  ]) {
    expect(await refusal(res)).toEqual([401, 'UNAUTHORIZED']);
  }
});
