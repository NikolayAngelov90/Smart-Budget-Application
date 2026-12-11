/**
 * Transactions API Route Integration Tests
 * Story 8.1: Export Transactions to CSV - API Support
 *
 * Tests for ?all=true parameter to bypass pagination for CSV export
 */

/**
 * @jest-environment node
 */

// Mock Next.js server before importing route
jest.mock('next/server', () => ({
  // The route schedules insight generation with `after()`. Running the
  // callback here matches production: the work happens, just not before
  // the response. A no-op stub would silently skip the trigger entirely.
  after: (fn: () => unknown) => {
    void fn();
  },
  NextResponse: {
    json: jest.fn((data, init) => ({
      json: async () => data,
      status: init?.status || 200,
      headers: new Headers(),
    })),
  },
}));

import { GET } from '@/app/api/transactions/route';
import { createClient } from '@/lib/supabase/server';
import {
  createSupabaseMock,
  type QueryResult,
  type SupabaseMock,
} from '@/test-utils/supabaseChain';

// Mock Supabase
jest.mock('@/lib/supabase/server');
const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;

// Mock insight service
jest.mock('@/lib/services/insightService', () => ({
  checkAndTriggerForTransactionCount: jest.fn(),
}));

// Helper to create mock NextRequest
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createMockRequest(url: string): any {
  return {
    url,
    method: 'GET',
    headers: new Headers(),
  };
}

describe('GET /api/transactions - Story 8.1: ?all=true support', () => {
  /*
   * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. One hand-rolled
   * client-and-chain served every test, with a home-made `mockResolvedValue`
   * hook to swap its result. The route under test reads only `transactions`, so "swap
   * the result" is "rebuild the client with this result" (`dbReturn`), and the
   * filter assertions read that table's calls.
   */
  let db: SupabaseMock;
  function dbReturn(result: QueryResult) {
    db = createSupabaseMock({ tables: { transactions: result }, user: { id: 'user-123' } });
    mockCreateClient.mockResolvedValue(db.client);
  }
  const calls = (method: string) => db.allCallsTo('transactions', method);

  beforeEach(() => {
    // Reset mocks
    jest.clearAllMocks();

    dbReturn({ data: [], error: null, count: 0 });
  });

  // AC-8.1.5: Test ?all=true bypasses pagination and returns all user transactions
  test('returns all transactions without pagination when all=true', async () => {
    // Mock 150 transactions (more than default limit of 100)
    const mockTransactions = Array.from({ length: 150 }, (_, i) => ({
      id: `tx-${i}`,
      amount: 10.0 + i,
      type: i % 2 === 0 ? 'income' : 'expense',
      date: '2025-12-14',
      notes: `Transaction ${i}`,
      created_at: '2025-12-14T10:30:00Z',
      user_id: 'user-123',
      category_id: 'cat-1',
      category: {
        id: 'cat-1',
        name: 'Test Category',
        color: '#FF0000',
        type: 'expense',
      },
    }));

    // Mock query to return all transactions
    dbReturn({
      data: mockTransactions,
      error: null,
      count: 150,
    });

    const request = createMockRequest('http://localhost:3001/api/transactions?all=true');
    const response = await GET(request);
    const data = await response.json();

    // Not the default page of 100: read from the start, until everything is there
    expect(calls('range')).toEqual([[0, 999]]);

    // Verify all transactions returned
    expect(data.data).toHaveLength(150);
    expect(data.count).toBe(150);
  });

  // Test default behavior without ?all=true (pagination should work)
  test('applies pagination when all=true is not provided', async () => {
    const mockTransactions = Array.from({ length: 100 }, (_, i) => ({
      id: `tx-${i}`,
      amount: 10.0 + i,
      type: 'expense',
      date: '2025-12-14',
      notes: null,
      created_at: '2025-12-14T10:30:00Z',
      user_id: 'user-123',
      category_id: 'cat-1',
      category: {
        id: 'cat-1',
        name: 'Test Category',
        color: '#FF0000',
        type: 'expense',
      },
    }));

    dbReturn({
      data: mockTransactions,
      error: null,
      count: 150,
    });

    const request = createMockRequest('http://localhost:3001/api/transactions');
    await GET(request);

    // Verify range WAS called (pagination applied)
    expect(calls('range')).toContainEqual([0, 99]); // offset 0, limit 100
  });

  // Test with explicit all=false (pagination should work)
  test('applies pagination when all=false', async () => {
    const mockTransactions = Array.from({ length: 100 }, (_, i) => ({
      id: `tx-${i}`,
      amount: 10.0,
      type: 'expense',
      date: '2025-12-14',
      notes: null,
      created_at: '2025-12-14T10:30:00Z',
      user_id: 'user-123',
      category_id: 'cat-1',
      category: {
        id: 'cat-1',
        name: 'Test Category',
        color: '#FF0000',
        type: 'expense',
      },
    }));

    dbReturn({
      data: mockTransactions,
      error: null,
      count: 150,
    });

    const request = createMockRequest('http://localhost:3001/api/transactions?all=false');
    await GET(request);

    // Verify range WAS called (pagination applied)
    expect(calls('range').length).toBeGreaterThan(0);
  });

  // AC-8.1.5: Test RLS enforcement (user A cannot export user B's transactions via all=true)
  test('enforces RLS when all=true (user can only export own transactions)', async () => {
    dbReturn({
      data: [],
      error: null,
      count: 0,
    });

    const request = createMockRequest('http://localhost:3001/api/transactions?all=true');
    await GET(request);

    // Verify eq('user_id', user.id) was called (RLS enforcement)
    expect(calls('eq')).toContainEqual(['user_id', 'user-123']);
  });

  // Test maintaining sort order with ?all=true
  test('maintains date descending sort order when all=true', async () => {
    dbReturn({
      data: [],
      error: null,
      count: 0,
    });

    const request = createMockRequest('http://localhost:3001/api/transactions?all=true');
    await GET(request);

    // Verify order was called with correct parameters
    expect(calls('order')).toContainEqual(['date', { ascending: false }]);
    expect(calls('order')).toContainEqual(['created_at', { ascending: false }]);
    // The last word: without it, rows that tie could be skipped or repeated between pages.
    expect(calls('order').at(-1)).toEqual(['id']);
  });

  // Test combining ?all=true with other filters
  test('combines all=true with date filters', async () => {
    dbReturn({
      data: [],
      error: null,
      count: 0,
    });

    const request = createMockRequest(
      'http://localhost:3001/api/transactions?all=true&startDate=2025-01-01&endDate=2025-12-31'
    );
    await GET(request);

    // Verify filters were applied
    expect(calls('gte')).toContainEqual(['date', '2025-01-01']);
    expect(calls('lte')).toContainEqual(['date', '2025-12-31']);

    // Everything in the period, not the default page of 100
    expect(calls('range')).toEqual([[0, 999]]);
  });

  // Test combining ?all=true with category filter
  test('combines all=true with category filter', async () => {
    dbReturn({
      data: [],
      error: null,
      count: 0,
    });

    const request = createMockRequest(
      'http://localhost:3001/api/transactions?all=true&category=cat-123'
    );
    await GET(request);

    // Verify category filter was applied
    expect(calls('eq')).toContainEqual(['category_id', 'cat-123']);

    // Everything in the period, not the default page of 100
    expect(calls('range')).toEqual([[0, 999]]);
  });

  // Test combining ?all=true with type filter
  test('combines all=true with type filter', async () => {
    dbReturn({
      data: [],
      error: null,
      count: 0,
    });

    const request = createMockRequest(
      'http://localhost:3001/api/transactions?all=true&type=expense'
    );
    await GET(request);

    // Verify type filter was applied
    expect(calls('eq')).toContainEqual(['type', 'expense']);

    // Everything in the period, not the default page of 100
    expect(calls('range')).toEqual([[0, 999]]);
  });

  // Test unauthorized access with ?all=true
  test('returns 401 for unauthorized user with all=true', async () => {
    db.client.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: new Error('Unauthorized'),
    });

    const request = createMockRequest('http://localhost:3001/api/transactions?all=true');
    const response = await GET(request);

    expect(response.status).toBe(401);
    const data = await response.json();
    expect(data.error).toBe('Unauthorized');
  });

  // Test error handling with ?all=true
  test('handles database error when all=true', async () => {
    dbReturn({
      data: null,
      error: new Error('Database error'),
      count: null,
    });

    const request = createMockRequest('http://localhost:3001/api/transactions?all=true');
    const response = await GET(request);

    expect(response.status).toBe(500);
    const data = await response.json();
    expect(data.error).toBe('Failed to fetch transactions');
  });

  // Test empty result set with ?all=true
  test('returns empty array when no transactions exist with all=true', async () => {
    dbReturn({
      data: [],
      error: null,
      count: 0,
    });

    const request = createMockRequest('http://localhost:3001/api/transactions?all=true');
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.data).toEqual([]);
    expect(data.count).toBe(0);
  });
});
