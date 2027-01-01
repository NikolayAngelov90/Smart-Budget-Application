/**
 * useSubscriptions hands the removed list through (Niki, 2026-12-24): the component's tests
 * mock this hook, so without this a `removed: []` here would hide the "Removed" list in the
 * real app with every test green.
 */
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { useSubscriptions } from '@/lib/hooks/useSubscriptions';

const wrapper = ({ children }: { children: ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
);

const answer = (body: unknown) =>
  ((global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => body,
  }));

const gym = { id: 'sub-9', merchant_pattern: 'gym', status: 'dismissed' };

describe('useSubscriptions', () => {
  it('hands the removed list through, apart from the counted list', async () => {
    answer({ data: [], removed: [gym], hasHistory: true, count: 0 });
    const { result } = renderHook(() => useSubscriptions(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.removed).toEqual([gym]);
    expect(result.current.removedKnown).toBe(true);
    expect(result.current.subscriptions).toEqual([]);
    expect(global.fetch).toHaveBeenCalledWith('/api/subscriptions');
  });

  it.each([
    ['a response cached by an older build (no `removed`)', {}],
    ['a removed list that could not be read (`removed: null`)', { removed: null }],
  ])('%s: an empty list, nothing breaks, and it is not known to be empty', async (_, extra) => {
    answer({ data: [], hasHistory: true, count: 0, ...extra });
    const { result } = renderHook(() => useSubscriptions(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.removed).toEqual([]);
    // So nothing says "none found yet" or "all removed" on it.
    expect(result.current.removedKnown).toBe(false);
  });

  it('an empty removed list that was read is known to be empty', async () => {
    answer({ data: [], removed: [], hasHistory: true, count: 0 });
    const { result } = renderHook(() => useSubscriptions(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.removedKnown).toBe(true);
  });

  it.each([
    ['null: the server could not read it', { removed: null }, true],
    ['missing: an answer cached by an older build', {}, false],
    ['read', { removed: [] }, false],
  ])('the removed list failed only when the server says so (%s)', async (_, extra, failed) => {
    answer({ data: [], hasHistory: true, count: 0, ...extra });
    const { result } = renderHook(() => useSubscriptions(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.removedFailed).toBe(failed);
  });

  it('hands the day of the latest expense through; missing in an older answer is null', async () => {
    answer({ data: [], removed: [], hasHistory: true, count: 0, lastExpenseOn: '2026-12-20' });
    const given = renderHook(() => useSubscriptions(), { wrapper });
    await waitFor(() => expect(given.result.current.lastExpenseOn).toBe('2026-12-20'));
    answer({ data: [], removed: [], hasHistory: true, count: 0 });
    const old = renderHook(() => useSubscriptions(), { wrapper });
    await waitFor(() => expect(old.result.current.isLoading).toBe(false));
    expect(old.result.current.lastExpenseOn).toBeNull();
  });

  it('a first load that fails: no history, nothing listed, and an error (what the card sees)', async () => {
    (global as { fetch: unknown }).fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });
    const { result } = renderHook(() => useSubscriptions(), { wrapper });
    await waitFor(() => expect(result.current.error).toBeDefined());
    expect(result.current).toMatchObject({
      subscriptions: [],
      removed: [],
      hasHistory: false,
      removedFailed: false,
    });
  });
});
