/**
 * useFeatureDisclosure().acknowledge when the server cannot record it (silent-catch
 * story, 2026-12-16). The intro is allowed to come back on the next load, which is
 * the honest outcome; what must not happen is a failure nobody can see. Both the
 * refusal and the network failure are logged with DISCLOSURE_ACK_FAILED, and the
 * cached state is left alone.
 */
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { useFeatureDisclosure } from '@/lib/hooks/useFeatureDisclosure';
import { logger } from '@/lib/utils/logger';
import type { FeatureKey } from '@/lib/ai/disclosureCatalog';

jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const KEY: FeatureKey = 'heatmap';
const STATE = { unlocked: [KEY], pending: [KEY] };

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
);

const serve = (ack: () => Promise<unknown>) => {
  global.fetch = jest.fn((url: string, init?: RequestInit) =>
    init?.method === 'POST'
      ? ack()
      : Promise.resolve({ ok: true, status: 200, json: async () => STATE })
  ) as unknown as typeof fetch;
};

beforeEach(() => jest.clearAllMocks());

describe('useFeatureDisclosure().acknowledge, when it cannot be recorded', () => {
  it.each([
    [
      'refused (500)',
      () => Promise.resolve({ ok: false, status: 500, json: async () => ({}) }),
      [`[DISCLOSURE_ACK_FAILED] ${KEY}: status 500`],
    ],
    [
      'unreachable',
      () => Promise.reject(new TypeError('Failed to fetch')),
      [`[DISCLOSURE_ACK_FAILED] ${KEY}`, expect.objectContaining({ message: 'Failed to fetch' })],
    ],
  ])(
    '%s: logged with its code, the pending intro stays',
    async (_label, ack, logged: unknown[]) => {
      serve(ack);
      const { result } = renderHook(() => useFeatureDisclosure(), { wrapper });
      await waitFor(() => expect(result.current.pending).toEqual([KEY]));

      await act(() => result.current.acknowledge(KEY));

      expect(logger.warn).toHaveBeenCalledWith('Disclosure', ...logged);
      expect(result.current.pending).toEqual([KEY]);
    }
  );

  it('CONTROL: an accepted acknowledgement scrubs the intro and logs nothing', async () => {
    serve(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ unlocked: [KEY], pending: [] }),
      })
    );
    const { result } = renderHook(() => useFeatureDisclosure(), { wrapper });
    await waitFor(() => expect(result.current.pending).toEqual([KEY]));

    await act(() => result.current.acknowledge(KEY));

    await waitFor(() => expect(result.current.pending).toEqual([]));
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
