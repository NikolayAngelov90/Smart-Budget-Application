/**
 * usePushNotifications — Story 15.5 AC4 regression
 *
 * Users who decline permissions are NEVER re-prompted: subscribe() must not
 * call Notification.requestPermission when permission is already 'denied'.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { usePushNotifications } from '@/lib/hooks/usePushNotifications';
import { logger } from '@/lib/utils/logger';

jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

describe('usePushNotifications — AC4 never re-prompt', () => {
  const originalNotification = (global as Record<string, unknown>).Notification;
  const originalSW = Object.getOwnPropertyDescriptor(global.navigator, 'serviceWorker');
  const originalPushManager = Object.getOwnPropertyDescriptor(global, 'PushManager');

  afterEach(() => {
    (global as Record<string, unknown>).Notification = originalNotification;
    if (originalSW) Object.defineProperty(global.navigator, 'serviceWorker', originalSW);
    // Without this, later suites inherit phantom push support (review 15-5)
    if (originalPushManager) {
      Object.defineProperty(global, 'PushManager', originalPushManager);
    } else {
      delete (global as Record<string, unknown>).PushManager;
    }
    jest.restoreAllMocks();
  });

  function setupDenied() {
    const requestPermission = jest.fn().mockResolvedValue('denied');
    (global as Record<string, unknown>).Notification = {
      permission: 'denied',
      requestPermission,
    };
    Object.defineProperty(global.navigator, 'serviceWorker', {
      configurable: true,
      value: {
        ready: Promise.resolve({ pushManager: { getSubscription: async () => null } }),
        register: jest.fn(),
      },
    });
    Object.defineProperty(global, 'PushManager', { configurable: true, value: function () {} });
    return requestPermission;
  }

  it('subscribe() with permission=denied never calls requestPermission', async () => {
    const requestPermission = setupDenied();
    const { result } = renderHook(() => usePushNotifications());

    expect(result.current.permission).toBe('denied');

    await act(async () => {
      await result.current.subscribe();
    });

    expect(requestPermission).not.toHaveBeenCalled();
    expect(result.current.error).toBe('permissionDenied');
    expect(result.current.isSubscribed).toBe(false);
  });

  // The settings page shows `notifications.pushError_<code>`: each failure must
  // give its own code, and never the browser's English (Phase B, PR 3).
  describe('each failure gives its code', () => {
    const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    const subscription = {
      endpoint: 'https://push.example/1',
      unsubscribe: jest.fn(async () => true),
      toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } }),
    };
    beforeEach(() => {
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'AAAA';
      jest.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
      if (KEY === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      else process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = KEY;
      jest.useRealTimers();
    });

    function setup(answer: 'granted' | 'default', pushManager: object, ready?: Promise<unknown>) {
      setupDenied();
      (global as Record<string, unknown>).Notification = {
        permission: 'default',
        requestPermission: jest.fn().mockResolvedValue(answer),
      };
      Object.defineProperty(global.navigator, 'serviceWorker', {
        configurable: true,
        value: {
          ready: ready ?? Promise.resolve({ pushManager }),
          register: jest.fn(async () => {}),
        },
      });
      return renderHook(() => usePushNotifications()).result;
    }
    const pm = (over: object = {}) => ({
      getSubscription: async () => null,
      subscribe: async () => subscription,
      ...over,
    });

    it('the question was closed without an answer', async () => {
      const result = setup('default', pm());
      await act(() => result.current.subscribe());
      expect(result.current.error).toBe('permissionDenied');
    });

    it('no server key', async () => {
      delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      const result = setup('granted', pm());
      await act(() => result.current.subscribe());
      expect(result.current.error).toBe('notConfigured');
    });

    it('the service worker never becomes ready', async () => {
      jest.useFakeTimers();
      const result = setup('granted', pm(), new Promise(() => {}));
      await act(async () => {
        const done = result.current.subscribe();
        await jest.advanceTimersByTimeAsync(10_000);
        await done;
      });
      expect(result.current.error).toBe('notReady');
    });

    it('the browser refuses, or the server does not save it', async () => {
      const refused = setup(
        'granted',
        pm({ subscribe: async () => Promise.reject(new Error('Registration failed')) })
      );
      await act(() => refused.current.subscribe());
      expect(refused.current.error).toBe('turnOnFailed');

      global.fetch = jest.fn(async () => ({ ok: false, status: 500 })) as unknown as typeof fetch;
      const unsaved = setup('granted', pm());
      await act(() => unsaved.current.subscribe());
      expect(unsaved.current.error).toBe('turnOnFailed');
      expect(unsaved.current.isSubscribed).toBe(false);
    });

    it('a failed service-worker registration is logged, and subscribing still goes on', async () => {
      global.fetch = jest.fn(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
      const result = setup('granted', pm());
      (navigator.serviceWorker.register as jest.Mock).mockRejectedValueOnce(new Error('sw.js 404'));
      await act(() => result.current.subscribe());

      expect(logger.warn).toHaveBeenCalledWith(
        'Push',
        '[SW_REGISTER_FAILED]',
        expect.objectContaining({ message: 'sw.js 404' })
      );
      // A worker registered earlier became ready, so the subscription went through.
      expect(result.current.isSubscribed).toBe(true);
    });

    it('an unreadable subscription state is logged, and shown as off', async () => {
      const result = setup(
        'granted',
        pm({ getSubscription: async () => Promise.reject(new Error('state unreadable')) })
      );
      await waitFor(() =>
        expect(logger.warn).toHaveBeenCalledWith(
          'Push',
          '[PUSH_STATE_UNKNOWN] could not read this device subscription',
          expect.objectContaining({ message: 'state unreadable' })
        )
      );
      expect(result.current.isSubscribed).toBe(false);
    });

    it('turning off fails', async () => {
      global.fetch = jest.fn(async () =>
        Promise.reject(new TypeError('Failed to fetch'))
      ) as unknown as typeof fetch;
      const result = setup('granted', pm({ getSubscription: async () => subscription }));
      await act(() => result.current.unsubscribe());
      expect(result.current.error).toBe('turnOffFailed');
    });
  });
});
