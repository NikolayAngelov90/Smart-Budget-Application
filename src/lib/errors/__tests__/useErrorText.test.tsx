/**
 * What a person reads when something fails, through the REAL next-intl and the
 * REAL bg.json: the server's code in Bulgarian, and never a word of the server's
 * or the browser's English (Phase B, PR 3).
 */
import React from 'react';
import { renderHook, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useToast } from '@chakra-ui/react';
import { useSearchParams } from 'next/navigation';
import bg from '../../../../messages/bg.json';
import { latinWords } from '@/test-utils/latinWords';
import { ApiError, ShownError, apiErrorFrom, apiErrorFromBody } from '../clientErrors';
import { ERROR_MESSAGE_KEYS, errorBody, flatErrorBody } from '../errorCodes';
import { useErrorText } from '../useErrorText';

jest.unmock('next-intl');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');
jest.mock('@/lib/hooks/useHousehold', () => ({
  useHousehold: () => ({ household: null, isLoading: false, error: null }),
}));

jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
}));

/* eslint-disable import/first */
import JoinPage from '@/app/join/page';
import { CategoryModal } from '@/components/categories/CategoryModal';
import { GoalForm } from '@/components/goals/GoalForm';
import { SetBudgetButton } from '@/components/budgets/BudgetEditor';
import { asStoredName } from '@/lib/categories/categoryName';
/* eslint-enable import/first */

const Bg = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="bg" messages={bg}>
    {children}
  </NextIntlClientProvider>
);
const errorText = () => renderHook(() => useErrorText(), { wrapper: Bg }).result.current;
const words = (s: string) => latinWords(document.createElement('div'), [s]);

const toasts: Array<{ title?: unknown; description?: unknown }> = [];
beforeEach(() => {
  toasts.length = 0;
  (useToast as jest.Mock).mockReturnValue(jest.fn((o) => toasts.push(o)));
});

/** A refused request, with the body the route really sends. */
function refuse(status: number, body: unknown) {
  global.fetch = jest.fn(async () => ({
    ok: false,
    status,
    json: async () => {
      if (body === 'not json') throw new SyntaxError('Unexpected token < in JSON');
      return body;
    },
  })) as unknown as typeof fetch;
}

describe('useErrorText, in Bulgarian', () => {
  test.each(Object.entries(ERROR_MESSAGE_KEYS))('%s: no English', (code, key) => {
    const text = errorText()(new ApiError(400, code));
    expect(words(text)).toEqual([]);
    // Its own text when it has one; the generic one when it adds nothing.
    if (key === null) expect(text).toBe(bg.errors.generic);
    else expect(text).not.toBe(bg.errors.generic);
  });

  test.each([
    ["the browser's own network error", new TypeError('Failed to fetch')],
    ['a code this version does not know', new ApiError(400, 'ADDED_LATER')],
    ['a response with no code', new ApiError(500, undefined)],
    ['not an error at all', 'Something English'],
  ])('%s: the generic text, or the fallback of the screen', (_what, error) => {
    expect(errorText()(error)).toBe(bg.errors.generic);
    expect(errorText()(error, 'Резервен текст')).toBe('Резервен текст');
  });

  test('a known code wins over the fallback; a code without a text does not', () => {
    expect(errorText()(new ApiError(404, 'GOAL_NOT_FOUND'), 'Резервен текст')).toBe(
      bg.errors.goalNotFound
    );
    expect(errorText()(new ApiError(500, 'INTERNAL_ERROR'), 'Резервен текст')).toBe(
      'Резервен текст'
    );
  });

  test('a ShownError keeps the text its thrower translated', () => {
    expect(errorText()(new ShownError('Вече преведено'), 'Резервен текст')).toBe('Вече преведено');
  });
});

describe('reading the code from a response', () => {
  const response = (body: unknown) =>
    ({ status: 409, json: async () => body }) as unknown as Response;

  test('from both body shapes', async () => {
    const nested = await apiErrorFrom(response(errorBody('VALUE_NAME_TAKEN', 'x')));
    const flat = await apiErrorFrom(response(flatErrorBody('CATEGORY_NAME_TAKEN', 'x')));
    expect([nested.code, flat.code, nested.status]).toEqual([
      'VALUE_NAME_TAKEN',
      'CATEGORY_NAME_TAKEN',
      409,
    ]);
  });

  test('a body that is not JSON, or is empty, gives no code and does not throw', async () => {
    const html = {
      status: 502,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    } as unknown as Response;
    expect((await apiErrorFrom(html)).code).toBeUndefined();
    for (const body of [null, undefined, {}, { error: null }, { error: 'x' }, 'text']) {
      expect(apiErrorFromBody(500, body).code).toBeUndefined();
    }
  });
});

describe('on screen, in Bulgarian', () => {
  const CATEGORY = {
    id: 'c1',
    user_id: 'u1',
    name: asStoredName('Храна'),
    color: '#4299e1',
    type: 'expense',
    is_predefined: false,
    created_at: '2026-01-01',
  } as React.ComponentProps<typeof CategoryModal>['category'];

  // The old form said "Cannot modify predefined categories" for every 403.
  test.each([
    [403, 'CATEGORY_PREDEFINED', bg.errors.categoryPredefined],
    [403, 'CATEGORY_ADMIN_ONLY', bg.errors.categoryAdminOnly],
    [403, 'CATEGORY_OWNER_ONLY', bg.errors.categoryOwnerOnly],
    [409, 'CATEGORY_NAME_TAKEN', bg.errors.categoryNameTaken],
  ] as const)('the category form: %i %s says why', async (status, code, text) => {
    refuse(status, flatErrorBody(code, 'English for the logs'));
    render(<CategoryModal isOpen editMode category={CATEGORY} onClose={jest.fn()} />, {
      wrapper: Bg,
    });
    fireEvent.submit(document.querySelector('form')!);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(latinWords(document.body)).toEqual([]);
  });

  test('the goal form: validation messages, then a refusal', async () => {
    refuse(400, errorBody('DEADLINE_NOT_FUTURE', 'deadline must be a valid future date'));
    render(<GoalForm currency="EUR" isOpen onClose={jest.fn()} onSuccess={jest.fn()} />, {
      wrapper: Bg,
    });
    const form = document.querySelector('form')!;
    fireEvent.submit(form);
    expect(await screen.findByText(bg.validation.amountRequired)).toBeInTheDocument();
    expect(latinWords(document.body)).toEqual([]);

    fireEvent.change(document.querySelector('input[name="name"]')!, { target: { value: 'Море' } });
    fireEvent.change(document.querySelector('input[name="target_amount"]')!, {
      target: { value: '100' },
    });
    fireEvent.submit(form);
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]!.title).toBe(bg.validation.deadlineFuture);
  });

  test.each([
    [
      'a refusal with a code',
      400,
      errorBody('EXPENSE_CATEGORY_ONLY', 'English'),
      bg.errors.expenseCategoryOnly,
    ],
    ['a platform error page', 502, 'not json', bg.errors.generic],
  ])('the budget editor: %s', async (_what, status, body, text) => {
    refuse(status, body);
    render(<SetBudgetButton choices={[{ id: 'c1', name: 'Храна' }]} onChanged={jest.fn()} />, {
      wrapper: Bg,
    });
    fireEvent.click(screen.getByText(bg.budgets.setBudget));
    fireEvent.change(await screen.findByLabelText(bg.transactions.category), {
      target: { value: 'c1' },
    });
    fireEvent.change(await screen.findByPlaceholderText('0.00'), { target: { value: '50' } });
    fireEvent.click(screen.getByText(bg.budgets.save));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]).toMatchObject({ title: bg.budgets.saveFailed, description: text });
  });

  // The link is checked when the page opens, and can expire before the click.
  test('the join page: the invitation expired between opening and accepting', async () => {
    (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams('token=t1'));
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? { ok: false, status: 410, json: async () => errorBody('INVITATION_EXPIRED', 'expired') }
        : { ok: true, json: async () => ({ data: { valid: true, householdName: 'Дом' } }) }
    ) as unknown as typeof fetch;
    render(<JoinPage />, { wrapper: Bg });
    fireEvent.click(await screen.findByText(bg.join.accept));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]!.title).toBe(bg.join.errorExpired);
  });
});
