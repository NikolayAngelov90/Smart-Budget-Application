/**
 * The transaction form's allowance read (17-6, spec section 3 "Data on load"): the form is mounted
 * closed on every page, so the allowance is asked for only once it is open.
 */
import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { useAllowance } from '@/lib/hooks/useAllowance';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
);

beforeEach(() => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ data: { allowance: { id: 'a1' }, spent: 0, remaining: 150 } }),
  })) as never;
});

test('closed (enabled: false): no request', async () => {
  renderHook(() => useAllowance({ enabled: false }), { wrapper });
  await new Promise((r) => setTimeout(r, 30));
  expect(global.fetch).not.toHaveBeenCalled();
});

test('open: the allowance is read', async () => {
  const { result } = renderHook(() => useAllowance({ enabled: true }), { wrapper });
  await waitFor(() => expect(result.current.status?.allowance?.id).toBe('a1'));
  expect(global.fetch).toHaveBeenCalledWith('/api/allowance');
});

test('the transaction form passes whether it is open', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('fs') as typeof import('fs');
  const source = fs.readFileSync('src/components/transactions/TransactionEntryModal.tsx', 'utf8');
  expect(source).toMatch(/useAllowance\(\{ enabled: isOpen \}\)/);
});
