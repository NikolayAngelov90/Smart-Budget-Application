/**
 * Revoking a device's access, the click path (Settings → Security).
 *
 * With the inactivity logout deleted (Niki, 2026-12-23), this is what is left for a shared or a
 * lost device: sign that device out from another one. The API route and sessionService have their
 * own tests; this one clicks through the screen: the current device cannot be revoked, another
 * one is, by the request for THAT device, and a failure says so.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig } from 'swr';
import en from '../../../../messages/en.json';
import { ActiveDevicesSection } from '../ActiveDevicesSection';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');

const toast = jest.fn();
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: () => toast,
}));

jest.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const channel = { on: () => channel, subscribe: () => channel };
    return { channel: () => channel, removeChannel: jest.fn() };
  },
}));

const now = new Date().toISOString();
const session = (id: string, token: string, name: string) => ({
  id,
  user_id: 'u1',
  session_token: token,
  device_name: name,
  device_type: 'desktop',
  browser: 'Firefox',
  ip_address: null,
  last_active: now,
  created_at: now,
});
const LIST = {
  data: [session('s-other', 'other', 'Laptop at work'), session('s-mine', 'mine', 'This phone')],
  current_session_token: 'mine',
};

let fetchMock: jest.Mock;
const realFetch = global.fetch;
beforeEach(() => {
  toast.mockClear();
  fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') return { ok: deleteOk, json: async () => ({}) };
    return { ok: true, json: async () => LIST };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
});
let deleteOk = true;

const renderList = () =>
  render(
    <ChakraProvider>
      <NextIntlClientProvider locale="en" messages={en}>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <ActiveDevicesSection />
        </SWRConfig>
      </NextIntlClientProvider>
    </ChakraProvider>
  );

/** The revoke button in the row of the device called `name`: the nearest one naming it alone. */
async function revokeButtonOf(name: string) {
  await screen.findByText(name);
  const names = LIST.data.map((d) => d.device_name);
  const buttons = screen.getAllByRole('button', { name: en.devices.revokeAccess });
  const match = buttons.filter((button) => {
    for (let el: HTMLElement | null = button; el; el = el.parentElement) {
      const text = el.textContent ?? '';
      const named = names.filter((n) => text.includes(n));
      if (named.length > 0) return named.length === 1 && named[0] === name;
    }
    return false;
  });
  expect(match).toHaveLength(1);
  return match[0]!;
}

it('the device you are using cannot be revoked from itself', async () => {
  renderList();
  expect(await revokeButtonOf('This phone')).toBeDisabled();
  expect(await revokeButtonOf('Laptop at work')).toBeEnabled();
});

it('revoking another device asks first, then signs out THAT device', async () => {
  deleteOk = true;
  renderList();
  fireEvent.click(await revokeButtonOf('Laptop at work'));
  const dialog = await screen.findByRole('dialog', { name: en.devices.revokeModalTitle });
  fireEvent.click(within(dialog).getByRole('button', { name: en.devices.revokeAccess }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith('/api/user/sessions/s-other', { method: 'DELETE' })
  );
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: en.devices.deviceRevoked, status: 'success' })
    )
  );
  expect(fetchMock).not.toHaveBeenCalledWith('/api/user/sessions/s-mine', expect.anything());
});

it('a revoke that fails says so', async () => {
  deleteOk = false;
  renderList();
  fireEvent.click(await revokeButtonOf('Laptop at work'));
  const dialog = await screen.findByRole('dialog', { name: en.devices.revokeModalTitle });
  fireEvent.click(within(dialog).getByRole('button', { name: en.devices.revokeAccess }));
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: en.devices.deviceRevokeFailed, status: 'error' })
    )
  );
});
