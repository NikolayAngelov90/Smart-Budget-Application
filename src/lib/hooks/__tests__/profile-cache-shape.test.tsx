/**
 * The header's hook and the preferences hook share ONE SWR cache entry. Real SWR,
 * both hooks at once, as on every page: whichever writes last, the person's own
 * currency and date format must be what is read.
 */
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { refreshProfile, useUserProfile } from '@/hooks/useUserProfile';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';

const PROFILE = {
  id: 'u1',
  display_name: 'Test',
  preferences: { currency_format: 'USD', date_format: 'DD/MM/YYYY' },
};

function Page() {
  const { data: header } = useUserProfile();
  const { preferences } = useUserPreferences();
  return (
    <p>
      {header?.display_name ?? 'no header'} {preferences?.currency_format}{' '}
      {preferences?.date_format}
    </p>
  );
}

test('MUST-FIND: a person on USD keeps USD after the header has written the cache', async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    headers: new Map([['content-type', 'application/json']]),
    json: async () => ({ data: PROFILE }),
  })) as never;
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <Page />
    </SWRConfig>
  );
  await waitFor(() => expect(screen.getByText('Test USD DD/MM/YYYY')).toBeInTheDocument());
  // The header writes last, as it does when a profile is refreshed.
  await act(async () => {
    refreshProfile();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(screen.getByText('Test USD DD/MM/YYYY')).toBeInTheDocument();
});
