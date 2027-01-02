/**
 * useHousehold: "in no household" and "nobody has answered yet" are both `household: null`;
 * `isKnown` tells them apart, and a failed refresh does not take it back (17-7).
 */
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { useHousehold } from '../useHousehold';

const wrapper = ({ children }: { children: ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
    {children}
  </SWRConfig>
);
const answer = (ok: boolean, data: unknown = null) =>
  (global.fetch = jest.fn(async () => ({ ok, json: async () => ({ data }) })) as never);

it('a first read that fails: nothing is known', async () => {
  answer(false);
  const { result } = renderHook(() => useHousehold(), { wrapper });
  await waitFor(() => expect(result.current.error).toBeDefined());
  expect(result.current).toMatchObject({ household: null, isKnown: false });
});

it('in no household: known, and still known when a refresh fails', async () => {
  answer(true);
  const { result } = renderHook(() => useHousehold(), { wrapper });
  expect(result.current).toMatchObject({ isKnown: false, isLoading: true, isValidating: true });
  await waitFor(() => expect(result.current.isKnown).toBe(true));
  await waitFor(() => expect(result.current.isValidating).toBe(false));
  answer(false);
  await result.current.mutate().catch(() => {});
  await waitFor(() => expect(result.current.error).toBeDefined());
  expect(result.current).toMatchObject({ household: null, isKnown: true });
});
