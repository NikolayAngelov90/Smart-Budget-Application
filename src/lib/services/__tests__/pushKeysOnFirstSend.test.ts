/**
 * @jest-environment node
 *
 * The push keys are applied on the FIRST SEND, never when pushService loads
 * (Niki, 2026-12-16). `next build` loads every route while collecting page data, and
 * a preview build, whose private key `vercel pull` does not hand over as it is,
 * failed there with "Vapid private key must be a URL safe Base 64".
 *
 * The REAL web-push validates the keys here; only the network send is stubbed.
 */
const mockSend = jest.fn();
jest.mock('web-push', () => {
  const actual = jest.requireActual('web-push');
  return {
    __esModule: true,
    default: {
      ...actual,
      setVapidDetails: jest.fn((...args: unknown[]) => actual.setVapidDetails(...args)),
      sendNotification: (...args: unknown[]) => mockSend(...args),
    },
  };
});
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: jest.fn() }));

import { createSupabaseMock } from '@/test-utils/supabaseChain';
import type { LocalisedText } from '@/lib/push/pushText';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const realWebPush = jest.requireActual('web-push') as typeof import('web-push');
const PAIR = realWebPush.generateVAPIDKeys();
const KEYS = {
  VAPID_SUBJECT: 'mailto:test@test.dev',
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: PAIR.publicKey,
  VAPID_PRIVATE_KEY: PAIR.privateKey,
};
const payload = {
  type: 'test' as const,
  text: { title: 'T', body: 'B' } as LocalisedText,
  data: { url: '/dashboard' },
};

/** A fresh pushService (and web-push mock) for this environment, as a cold start would load it. */
function load(env: Record<string, string | undefined>) {
  const before = process.env;
  process.env = { ...before };
  for (const name of Object.keys(KEYS)) delete process.env[name];
  Object.assign(process.env, env);
  let mod!: typeof import('../pushService');
  let webpush!: { setVapidDetails: jest.Mock };
  let logger!: { error: jest.Mock };
  let serviceClient!: jest.Mock;
  // require(), not import: isolateModules needs a fresh copy of each module per load.
  /* eslint-disable @typescript-eslint/no-require-imports */
  jest.isolateModules(() => {
    mod = require('../pushService');
    webpush = require('web-push').default;
    logger = require('@/lib/utils/logger').logger;
    serviceClient = require('@/lib/supabase/server').createServiceRoleClient;
  });
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { mod, webpush, logger, serviceClient, restore: () => (process.env = before) };
}

const withOneSubscription = () =>
  createSupabaseMock({
    tables: {
      push_subscriptions: {
        data: [{ id: 's1', endpoint: 'https://push.example/1', p256dh: 'p', auth: 'a' }],
        error: null,
      },
    },
  }).client as never;

beforeEach(() => mockSend.mockReset());

test('loading the module never touches the keys, even an invalid one (what a build does)', () => {
  const { webpush, restore } = load({ ...KEYS, VAPID_PRIVATE_KEY: 'not-a-key=' });
  try {
    expect(webpush.setVapidDetails).not.toHaveBeenCalled();
  } finally {
    restore();
  }
});

test('CONTROL: with valid keys a send works, and applies them once', async () => {
  const { mod, webpush, restore } = load(KEYS);
  try {
    mockSend.mockResolvedValue({});
    expect(await mod.sendPushToUser(withOneSubscription(), 'u', payload)).toBe('accepted');
    expect(await mod.sendPushToUser(withOneSubscription(), 'u', payload)).toBe('accepted');
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(webpush.setVapidDetails).toHaveBeenCalledTimes(1);
  } finally {
    restore();
  }
});

test('MUST-FIND: without the private key a send fails closed, with a logged reason', async () => {
  const { mod, logger, restore } = load({ ...KEYS, VAPID_PRIVATE_KEY: undefined });
  try {
    expect(await mod.sendPushToUser(withOneSubscription(), 'u', payload)).toBe('unconfigured');
    expect(mockSend).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      'PushService',
      'push not sent [PUSH_KEYS_MISSING]: VAPID_PRIVATE_KEY not set'
    );
    // The crons ask the same question before touching anyone.
    expect(mod.isPushConfigured()).toBe(false);
  } finally {
    restore();
  }
});

test('MUST-FIND: an invalid private key fails closed at send time, not at load', async () => {
  const { mod, logger, restore } = load({ ...KEYS, VAPID_PRIVATE_KEY: 'not-a-key=' });
  try {
    expect(await mod.sendPushToUser(withOneSubscription(), 'u', payload)).toBe('unconfigured');
    expect(mockSend).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      'PushService',
      expect.stringMatching(/^push not sent \[PUSH_KEYS_INVALID\]: Vapid private key/)
    );
    expect(mod.isPushConfigured()).toBe(false);
  } finally {
    restore();
  }
});

test('the dispatcher reports not_configured, so callers record it and write no marker', async () => {
  const { mod, serviceClient, restore } = load({ ...KEYS, VAPID_PRIVATE_KEY: undefined });
  // Midday, so quiet hours cannot be the reason it does not send.
  const hour = jest.spyOn(Date.prototype, 'getUTCHours').mockReturnValue(12);
  try {
    serviceClient.mockReturnValue(
      createSupabaseMock({
        tables: {
          user_profiles: {
            data: { preferences: { push_milestones_enabled: true, language: 'en' } },
            error: null,
          },
          push_subscriptions: {
            data: [{ id: 's1', endpoint: 'https://push.example/1', p256dh: 'p', auth: 'a' }],
            error: null,
          },
        },
      }).client
    );
    const outcome = await mod.dispatchCategorizedPush('u', 'milestones', {
      type: 'achievement',
      message: { event: 'achievements', count: 1 },
    });
    expect(outcome).toBe('not_configured');
    expect(mockSend).not.toHaveBeenCalled();
  } finally {
    hour.mockRestore();
    restore();
  }
});
