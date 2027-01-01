/**
 * Subscriptions API Route Tests
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 *
 * Task 7.4: Integration tests for GET /api/subscriptions
 */

/**
 * @jest-environment node
 */

// The day of the person's latest expense (Niki, 2026-12-25: what tells a kept subscription that
// stopped from a person who recorded nothing). Yesterday by default.
const mockLatestExpenseOn = jest.fn();
jest.mock('@/lib/subscriptions/latestExpense', () => ({
  getLatestExpenseOn: (...args: unknown[]) => mockLatestExpenseOn(...args),
}));
jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body: unknown, init?: { status?: number }) => ({
      status: init?.status || 200,
      json: async () => body,
    })),
  },
}));

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
}));

jest.mock('@/lib/services/subscriptionService', () => ({
  getSubscriptionsForUser: jest.fn(),
  getRemovedSubscriptionsForUser: jest.fn(),
  hasEnoughHistory: jest.fn(),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  getSubscriptionsForUser,
  getRemovedSubscriptionsForUser,
  hasEnoughHistory,
} from '@/lib/services/subscriptionService';
import { localDayAgo } from '@/test-utils/calendarDays';

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const mockGetSubscriptions = getSubscriptionsForUser as jest.MockedFunction<
  typeof getSubscriptionsForUser
>;
const mockGetRemoved = getRemovedSubscriptionsForUser as jest.MockedFunction<
  typeof getRemovedSubscriptionsForUser
>;
const mockHasEnoughHistory = hasEnoughHistory as jest.MockedFunction<typeof hasEnoughHistory>;
const mockJsonResponse = NextResponse.json as jest.MockedFunction<typeof NextResponse.json>;

let GET: () => Promise<unknown>;

beforeAll(async () => {
  const mod = await import('../route');
  GET = mod.GET as unknown as () => Promise<unknown>;
});

beforeEach(() => {
  mockLatestExpenseOn.mockResolvedValue(localDayAgo(1));
});

describe('GET /api/subscriptions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRemoved.mockResolvedValue([]);
  });

  it('returns 401 when user is not authenticated', async () => {
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: jest
          .fn()
          .mockResolvedValue({ data: { user: null }, error: { message: 'Not authenticated' } }),
      },
    } as unknown as Awaited<ReturnType<typeof createClient>>);

    await GET();

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ error: { message: 'Unauthorized' } }),
      expect.objectContaining({ status: 401 })
    );
  });

  it('returns subscriptions for authenticated user', async () => {
    const mockUser = { id: 'user-1', email: 'test@example.com' };
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: jest.fn().mockResolvedValue({ data: { user: mockUser }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createClient>>);

    const subs = [
      {
        id: 'sub-1',
        merchant_pattern: 'netflix',
        estimated_amount: 9.99,
        frequency: 'monthly',
        status: 'active',
      },
    ];
    mockGetSubscriptions.mockResolvedValue(
      subs as Awaited<ReturnType<typeof getSubscriptionsForUser>>
    );
    mockHasEnoughHistory.mockResolvedValue(true);

    await GET();

    expect(mockGetSubscriptions).toHaveBeenCalledWith(expect.anything(), 'user-1');
    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        data: subs,
        removed: [],
        hasHistory: true,
        count: 1,
      })
    );
  });

  it('returns the removed ones in their own list, never in `data` or `count`', async () => {
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createClient>>);
    const removed = [{ id: 'sub-9', merchant_pattern: 'gym', status: 'dismissed' }];
    mockGetSubscriptions.mockResolvedValue([]);
    mockGetRemoved.mockResolvedValue(
      removed as Awaited<ReturnType<typeof getRemovedSubscriptionsForUser>>
    );
    mockHasEnoughHistory.mockResolvedValue(true);

    await GET();

    expect(mockGetRemoved).toHaveBeenCalledWith(expect.anything(), 'user-1');
    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ data: [], removed, count: 0 })
    );
  });

  it('when only the removed list cannot be read: the list and totals load, `removed` is null', async () => {
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createClient>>);
    const subs = [{ id: 'sub-1', merchant_pattern: 'netflix', status: 'active' }];
    mockGetSubscriptions.mockResolvedValue(
      subs as Awaited<ReturnType<typeof getSubscriptionsForUser>>
    );
    mockGetRemoved.mockRejectedValue(new Error('db down'));
    mockHasEnoughHistory.mockResolvedValue(true);

    await GET();

    // null, never []: an empty list would claim nothing was removed.
    expect(mockJsonResponse).toHaveBeenCalledWith({
      data: subs,
      removed: null,
      hasHistory: true,
      lastExpenseOn: expect.any(String),
      count: 1,
    });
  });

  it('sends the day of the latest expense (the one rule needs it); a failed read is a 500', async () => {
    const mockUser = { id: 'user-1', email: 'test@example.com' };
    const client = {
      auth: {
        getUser: jest.fn().mockResolvedValue({ data: { user: mockUser }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createClient>>;
    mockCreateClient.mockResolvedValue(client);
    mockGetSubscriptions.mockResolvedValue([]);
    mockGetRemoved.mockResolvedValue([]);
    mockHasEnoughHistory.mockResolvedValue(true);
    mockLatestExpenseOn.mockResolvedValue('2026-12-20');

    await GET();
    expect(mockLatestExpenseOn).toHaveBeenCalledWith(client, 'user-1');
    expect(mockJsonResponse).toHaveBeenLastCalledWith(
      expect.objectContaining({ lastExpenseOn: '2026-12-20' })
    );

    mockLatestExpenseOn.mockRejectedValue(new Error('db down'));
    await GET();
    expect(mockJsonResponse).toHaveBeenLastCalledWith(expect.anything(), { status: 500 });
  });

  it('returns hasHistory: false when user lacks 3 months of data', async () => {
    const mockUser = { id: 'user-1', email: 'test@example.com' };
    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: jest.fn().mockResolvedValue({ data: { user: mockUser }, error: null }),
      },
    } as unknown as Awaited<ReturnType<typeof createClient>>);

    mockGetSubscriptions.mockResolvedValue([]);
    mockHasEnoughHistory.mockResolvedValue(false);

    await GET();

    expect(mockJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [],
        hasHistory: false,
        count: 0,
      })
    );
  });
});
