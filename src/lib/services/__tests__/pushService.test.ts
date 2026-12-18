/**
 * pushService Tests — Story 12.3
 */

jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: jest.fn(),
}));

import webpush from 'web-push';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { localise, type LocalisedText } from '@/lib/push/pushText';
import bgMessages from '../../../../messages/bg.json';
import enMessages from '../../../../messages/en.json';
import {
  dispatchCategorizedPush,
  isWithinQuietHours,
  sendPushToUser,
  type PushRequest,
} from '../pushService';
import { logger } from '@/lib/utils/logger';

const mockServiceClient = createServiceRoleClient as jest.MockedFunction<
  typeof createServiceRoleClient
>;

const mockSendNotification = webpush.sendNotification as jest.MockedFunction<
  typeof webpush.sendNotification
>;

// ============================================================================
// isWithinQuietHours
// ============================================================================

describe('isWithinQuietHours', () => {
  let dateSpy: jest.SpyInstance;

  afterEach(() => {
    dateSpy?.mockRestore();
  });

  function mockHour(utcHour: number) {
    dateSpy = jest.spyOn(Date.prototype, 'getUTCHours').mockReturnValue(utcHour);
  }

  describe('overnight range (22–08)', () => {
    it('is quiet at 22:00 (start boundary)', () => {
      mockHour(22);
      expect(isWithinQuietHours(22, 8)).toBe(true);
    });

    it('is quiet at 23:00 (within range)', () => {
      mockHour(23);
      expect(isWithinQuietHours(22, 8)).toBe(true);
    });

    it('is quiet at 00:00 (midnight)', () => {
      mockHour(0);
      expect(isWithinQuietHours(22, 8)).toBe(true);
    });

    it('is quiet at 07:00 (within range)', () => {
      mockHour(7);
      expect(isWithinQuietHours(22, 8)).toBe(true);
    });

    it('is NOT quiet at 08:00 (end boundary — exclusive)', () => {
      mockHour(8);
      expect(isWithinQuietHours(22, 8)).toBe(false);
    });

    it('is NOT quiet at 12:00 (daytime)', () => {
      mockHour(12);
      expect(isWithinQuietHours(22, 8)).toBe(false);
    });

    it('is NOT quiet at 21:00 (just before start)', () => {
      mockHour(21);
      expect(isWithinQuietHours(22, 8)).toBe(false);
    });
  });

  describe('same-day range (02–06)', () => {
    it('is quiet at 02:00 (start)', () => {
      mockHour(2);
      expect(isWithinQuietHours(2, 6)).toBe(true);
    });

    it('is quiet at 04:00 (mid range)', () => {
      mockHour(4);
      expect(isWithinQuietHours(2, 6)).toBe(true);
    });

    it('is NOT quiet at 06:00 (end — exclusive)', () => {
      mockHour(6);
      expect(isWithinQuietHours(2, 6)).toBe(false);
    });

    it('is NOT quiet at 12:00', () => {
      mockHour(12);
      expect(isWithinQuietHours(2, 6)).toBe(false);
    });
  });

  describe('degenerate range (equal start/end)', () => {
    it('never quiet when start === end', () => {
      mockHour(8);
      expect(isWithinQuietHours(8, 8)).toBe(false);
    });
  });
});

// ============================================================================
// sendPushToUser
// ============================================================================

describe('sendPushToUser', () => {
  const payload = {
    type: 'nudge' as const,
    text: localise('en', () => ({ title: 'Test', body: 'Body' })) as LocalisedText,
    data: { url: '/dashboard' },
  };

  const sub1 = {
    id: 'sub-1',
    endpoint: 'https://push.example.com/1',
    p256dh: 'pk1',
    auth: 'auth1',
  };
  const sub2 = {
    id: 'sub-2',
    endpoint: 'https://push.example.com/2',
    p256dh: 'pk2',
    auth: 'auth2',
  };

  /*
   * MIGRATED 2026-11-18 to `@/test-utils/supabaseChain`. push_subscriptions is
   * a QUEUE: the subscriptions read, then one delete per dead subscription (a
   * dry queue repeats its last entry, so every delete gets `deleteError`). The
   * hand-rolled `_deleteFn`/`_deleteEq` side-channels are now allCallsTo.
   */
  function makeSupabaseMock(subs: (typeof sub1)[], deleteError: unknown = null) {
    return createSupabaseMock({
      tables: {
        push_subscriptions: [
          { data: subs, error: null },
          { data: null, error: deleteError },
        ],
      },
    });
  }
  const deletes = (db: ReturnType<typeof makeSupabaseMock>) =>
    db.allCallsTo('push_subscriptions', 'delete');

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.VAPID_SUBJECT = 'mailto:test@test.dev';
    process.env.VAPID_PRIVATE_KEY = 'test-private';
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'test-public';
  });

  afterEach(() => {
    delete process.env.VAPID_SUBJECT;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  });

  it('calls sendNotification for each subscription', async () => {
    mockSendNotification.mockResolvedValue({} as never);
    const supabase = makeSupabaseMock([sub1, sub2]);
    await sendPushToUser(supabase.client as never, 'user-1', payload);
    expect(mockSendNotification).toHaveBeenCalledTimes(2);
    // What the service worker reads (worker/index.ts): title and body at the top level.
    expect(JSON.parse(mockSendNotification.mock.calls[0]![1] as string)).toEqual({
      type: 'nudge',
      title: 'Test',
      body: 'Body',
      data: { url: '/dashboard' },
    });
  });

  it('does nothing when user has no subscriptions', async () => {
    const supabase = makeSupabaseMock([]);
    await sendPushToUser(supabase.client as never, 'user-1', payload);
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it('deletes stale subscription on 410 response', async () => {
    mockSendNotification.mockRejectedValue({ statusCode: 410 });
    const supabase = makeSupabaseMock([sub1]);
    await sendPushToUser(supabase.client as never, 'user-1', payload);
    expect(deletes(supabase).length).toBeGreaterThan(0);
    expect(supabase.allCallsTo('push_subscriptions', 'eq')).toContainEqual(['id', 'sub-1']);
  });

  it('deletes stale subscription on 404 response', async () => {
    mockSendNotification.mockRejectedValue({ statusCode: 404 });
    const supabase = makeSupabaseMock([sub1]);
    await sendPushToUser(supabase.client as never, 'user-1', payload);
    expect(deletes(supabase).length).toBeGreaterThan(0);
  });

  it('does not delete on non-410/404 errors', async () => {
    mockSendNotification.mockRejectedValue({ statusCode: 500 });
    const supabase = makeSupabaseMock([sub1]);
    await sendPushToUser(supabase.client as never, 'user-1', payload);
    // PAIRED: the subscriptions were read, so "no delete" is a decision, not a
    // path that never started.
    expect(supabase.from).toHaveBeenCalledWith('push_subscriptions');
    expect(deletes(supabase)).toEqual([]);
  });

  it('returns early without VAPID keys', async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    const supabase = makeSupabaseMock([sub1]);
    await sendPushToUser(supabase.client as never, 'user-1', payload);
    expect(mockSendNotification).not.toHaveBeenCalled();
  });
});

// ============================================================================
// dispatchCategorizedPush — Story 15.5 (the single gate: AC5)
// ============================================================================

describe('dispatchCategorizedPush', () => {
  const OLD_ENV = process.env;
  let hourSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    // RESET, NOT JUST CLEAR. `jest.clearAllMocks()` clears recorded CALLS but
    // leaves mock IMPLEMENTATIONS in place, and the sendPushToUser tests above set
    // `mockSendNotification.mockRejectedValue({ statusCode: 410 | 404 | 500 })`.
    // Those rejections leaked into every dispatch test that ran after them.
    //
    // It was invisible until 2026-09-24 because dispatchCategorizedPush returned
    // 'sent' whether the send succeeded or failed — so a test asserting 'sent'
    // passed against a fixture where nothing could have been sent. Making the
    // outcome honest made the leak fail loudly, which is the only reason it was
    // ever found.
    mockSendNotification.mockReset();
    process.env = {
      ...OLD_ENV,
      VAPID_SUBJECT: 'mailto:test@test.dev',
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
    };
    // Daytime by default (not quiet hours 22-8)
    hourSpy = jest.spyOn(Date.prototype, 'getUTCHours').mockReturnValue(12);
  });

  afterEach(() => {
    process.env = OLD_ENV;
    hourSpy?.mockRestore();
  });

  /** Two tables: user_profiles (the prefs gate), then push_subscriptions (the send). */
  function makeGateClient(preferences: Record<string, unknown> | null, prefsError: unknown = null) {
    return createSupabaseMock({
      tables: {
        user_profiles: { data: preferences === null ? null : { preferences }, error: prefsError },
        push_subscriptions: {
          data: [{ id: 's1', endpoint: 'https://e/1', p256dh: 'k', auth: 'a' }],
          error: null,
        },
      },
    }).client;
  }

  const payload = {
    type: 'achievement' as const,
    message: { event: 'achievements' as const, count: 1 },
    data: { url: '/settings' },
  };

  it("sends when the category is enabled (explicit flag) and returns 'sent'", async () => {
    mockServiceClient.mockReturnValue(makeGateClient({ push_milestones_enabled: true }) as never);
    await expect(dispatchCategorizedPush('u-1', 'milestones', payload)).resolves.toBe('sent');
    expect(mockSendNotification).toHaveBeenCalledTimes(1);
  });

  it("does NOT send when the category flag is off and returns 'suppressed'", async () => {
    mockServiceClient.mockReturnValue(makeGateClient({ push_milestones_enabled: false }) as never);
    await expect(dispatchCategorizedPush('u-1', 'milestones', payload)).resolves.toBe('suppressed');
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it('defaults: milestones/household/digest ON, nudges/reengagement opt-in OFF', async () => {
    mockServiceClient.mockReturnValue(makeGateClient({}) as never);
    expect(await dispatchCategorizedPush('u-1', 'milestones', payload)).toBe('sent');
    expect(await dispatchCategorizedPush('u-1', 'household', payload)).toBe('sent');
    expect(await dispatchCategorizedPush('u-1', 'digest', payload)).toBe('sent');
    expect(mockSendNotification).toHaveBeenCalledTimes(3);

    mockSendNotification.mockClear();
    expect(await dispatchCategorizedPush('u-1', 'nudges', payload)).toBe('suppressed');
    expect(await dispatchCategorizedPush('u-1', 'reengagement', payload)).toBe('suppressed');
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it('respects quiet hours for EVERY category', async () => {
    hourSpy.mockReturnValue(23); // inside default 22-8
    // All flags explicitly ON so only quiet hours can suppress
    mockServiceClient.mockReturnValue(
      makeGateClient({
        push_nudges_enabled: true,
        push_milestones_enabled: true,
        push_household_enabled: true,
        push_digest_enabled: true,
        push_reengagement_enabled: true,
      }) as never
    );
    const categories = ['nudges', 'milestones', 'household', 'digest', 'reengagement'] as const;
    for (const category of categories) {
      // DW-4: quiet hours DEFER, they do not suppress. The distinction is the
      // whole fix — conflating them is what turned "not now" into "never" and
      // made the telemetry claim the user had opted out.
      expect(await dispatchCategorizedPush('u-1', category, payload)).toBe('deferred');
    }
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it('suppresses ACHIEVEMENT pushes when gamification is opted out (Story 15.6)', async () => {
    mockServiceClient.mockReturnValue(
      makeGateClient({ push_milestones_enabled: true, gamification_enabled: false }) as never
    );
    await expect(dispatchCategorizedPush('u-1', 'milestones', payload)).resolves.toBe('suppressed');
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it('achievement pushes still send when the gamification flag is absent (default on)', async () => {
    mockServiceClient.mockReturnValue(makeGateClient({ push_milestones_enabled: true }) as never);
    await expect(dispatchCategorizedPush('u-1', 'milestones', payload)).resolves.toBe('sent');
  });

  it("suppresses the reengagement COMEBACK push ('Your streak is waiting') when gamification is opted out (Story 15.6)", async () => {
    mockServiceClient.mockReturnValue(
      makeGateClient({ push_reengagement_enabled: true, gamification_enabled: false }) as never
    );
    const comebackPush = {
      type: 'comeback' as const,
      message: { event: 'welcome_back' as const },
      data: { url: '/dashboard' },
    };
    await expect(dispatchCategorizedPush('u-1', 'reengagement', comebackPush)).resolves.toBe(
      'suppressed'
    );
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it('the comeback push still sends when the gamification flag is absent (default on)', async () => {
    mockServiceClient.mockReturnValue(makeGateClient({ push_reengagement_enabled: true }) as never);
    const comebackPush = {
      type: 'comeback' as const,
      message: { event: 'welcome_back' as const },
      data: { url: '/dashboard' },
    };
    await expect(dispatchCategorizedPush('u-1', 'reengagement', comebackPush)).resolves.toBe(
      'sent'
    );
  });

  it("non-achievement 'milestones' pushes (shared-goal milestone) are UNAFFECTED by the gamification flag", async () => {
    mockServiceClient.mockReturnValue(
      makeGateClient({ push_milestones_enabled: true, gamification_enabled: false }) as never
    );
    const goalMilestone = {
      type: 'milestone' as const,
      message: { event: 'goal_milestone' as const, percent: 50, goal: 'Vacation' },
      data: { url: '/household' },
    };
    await expect(dispatchCategorizedPush('u-1', 'milestones', goalMilestone)).resolves.toBe('sent');
    expect(mockSendNotification).toHaveBeenCalledTimes(1);
  });

  describe("the text is in the RECIPIENT's stored language", () => {
    const invite: PushRequest = {
      type: 'household_event',
      message: { event: 'member_joined', email: 'a@x.test' },
    };
    const sent = () => JSON.parse(mockSendNotification.mock.calls[0]![1] as string);

    it.each([
      ['bg', bgMessages],
      ['en', enMessages],
      [undefined, enMessages], // never chosen
      ['de', enMessages], // not one of ours
    ])('language %s', async (language, messages) => {
      const client = makeGateClient({ language });
      mockServiceClient.mockReturnValue(client as never);
      expect(await dispatchCategorizedPush('recipient', 'household', invite)).toBe('sent');
      expect(sent()).toEqual({
        type: 'household_event',
        title: messages.push.memberJoinedTitle,
        body: messages.push.memberJoinedBody.replace('{email}', 'a@x.test'),
      });
    });

    it('a text the caller already localised is sent as it is', async () => {
      mockServiceClient.mockReturnValue(makeGateClient({ language: 'en' }) as never);
      const text = localise('bg', () => ({ title: 'Заглавие', body: 'Текст' }))!;
      expect(
        await dispatchCategorizedPush('u-1', 'household', {
          type: 'household_event',
          message: text,
        })
      ).toBe('sent');
      expect(sent()).toMatchObject({ title: 'Заглавие', body: 'Текст' });
    });

    it('a missing message is never pushed as its key path, and not reported as sent', async () => {
      mockServiceClient.mockReturnValue(makeGateClient({ language: 'bg' }) as never);
      const push = bgMessages.push as Partial<typeof bgMessages.push>;
      const { memberJoinedBody } = bgMessages.push;
      delete push.memberJoinedBody;
      try {
        expect(await dispatchCategorizedPush('u-1', 'household', invite)).toBe('failed');
      } finally {
        push.memberJoinedBody = memberJoinedBody;
      }
      expect(mockSendNotification).not.toHaveBeenCalled();
    });

    it('raw text is a type error, so no caller can send an English sentence', () => {
      const raw = { title: 'New household member', body: 'Somebody joined.' };
      // @ts-expect-error - only the message files make a LocalisedText
      const request: PushRequest = { type: 'household_event', message: raw };
      expect(request).toBeDefined();
    });
  });

  it("prefs read failure -> no send, never throws, returns 'failed' (unknowable != consent)", async () => {
    mockServiceClient.mockReturnValue(makeGateClient(null, { message: 'boom' }) as never);
    await expect(dispatchCategorizedPush('u-1', 'household', payload)).resolves.toBe('failed');
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  // detector: expected-swallow — the best-effort contract IS the subject: an internal error is swallowed, logged and returned as 'failed'
  it("internal errors are swallowed and return 'failed' (best-effort by policy)", async () => {
    mockServiceClient.mockImplementation(() => {
      throw new Error('no client');
    });
    await expect(dispatchCategorizedPush('u-1', 'digest', payload)).resolves.toBe('failed');
    expect(logger.warn).toHaveBeenCalledWith(
      'PushService',
      expect.stringContaining('(non-fatal)'),
      expect.objectContaining({ message: 'no client' })
    );
  });
});
