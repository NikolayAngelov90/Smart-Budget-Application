/**
 * GET /api/attention (17-6; spec section 4): the ONE item of the home page's attention slot, in
 * the fixed order notices > first transaction > welcome back > comeback; the feature
 * introductions only when none of those applies (the budget step is the client's). Any failed
 * source is a 500, never an empty slot cached as "nothing needs attention".
 */

jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    })),
  },
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
jest.mock('@/lib/attention/sources', () => ({
  loadNotices: jest.fn(),
  loadReengagement: jest.fn(),
  loadComeback: jest.fn(),
  loadDisclosure: jest.fn(),
}));
jest.mock('@/lib/utils/logger', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));

import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import {
  loadComeback,
  loadDisclosure,
  loadNotices,
  loadReengagement,
} from '@/lib/attention/sources';
import { GET } from '../route';

const mockCreateClient = createClient as jest.MockedFunction<typeof createClient>;
const notices = loadNotices as jest.Mock;
const reengagement = loadReengagement as jest.Mock;
const comeback = loadComeback as jest.Mock;
const disclosure = loadDisclosure as jest.Mock;

const future = new Date(Date.now() + 3 * 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();
const activeChallenge = { id: 'ch1', status: 'active', expires_at: future, target_count: 3 };
const DISCLOSURE = { transactionsCount: 9, daysActive: 4, unlocked: [], pending: ['heatmap'] };

function setup({
  prefs = {},
  count = 12,
  countError = null,
  prefsError = null,
}: {
  prefs?: Record<string, unknown>;
  count?: number;
  countError?: { message: string } | null;
  prefsError?: { message: string } | null;
} = {}) {
  const db = createSupabaseMock({
    user: { id: 'u1' },
    tables: {
      user_profiles: { data: prefsError ? null : { preferences: prefs }, error: prefsError },
      transactions: { data: null, error: countError, count },
    },
  });
  mockCreateClient.mockResolvedValue(db.client as never);
  return db;
}

beforeEach(() => {
  jest.clearAllMocks();
  notices.mockResolvedValue([]);
  reengagement.mockResolvedValue({ summary: null });
  comeback.mockResolvedValue({ challenge: null, loggedCount: 0 });
  disclosure.mockResolvedValue(DISCLOSURE);
});

async function body() {
  const res = await GET();
  return { status: res.status, body: await res.json() };
}

describe('GET /api/attention', () => {
  it('401 without a session', async () => {
    const db = createSupabaseMock({ user: null });
    mockCreateClient.mockResolvedValue(db.client as never);
    expect((await GET()).status).toBe(401);
  });

  it('1. account notices first, over everything else', async () => {
    setup({ count: 0 });
    notices.mockResolvedValue([{ id: 'n1' }]);
    reengagement.mockResolvedValue({ summary: { lapsed_days: 30 } });
    comeback.mockResolvedValue({ challenge: activeChallenge, loggedCount: 1 });
    expect(await body()).toEqual({
      status: 200,
      body: { item: { kind: 'notices', notices: [{ id: 'n1' }] } },
    });
  });

  it('2. the first transaction when there is none, over welcome back and comeback', async () => {
    const db = setup({ count: 0 });
    reengagement.mockResolvedValue({ summary: { lapsed_days: 30 } });
    comeback.mockResolvedValue({ challenge: activeChallenge, loggedCount: 1 });
    expect((await body()).body).toEqual({ item: { kind: 'firstTransaction' } });
    // The count is the person's own transactions, a head count.
    expect(db.callsTo('transactions', 'eq')).toContainEqual(['user_id', 'u1']);
    expect(db.callsTo('transactions', 'select')).toContainEqual([
      'id',
      { count: 'exact', head: true },
    ]);
  });

  it('3. welcome back, over the comeback challenge', async () => {
    setup();
    const r = { summary: { lapsed_days: 30 } };
    reengagement.mockResolvedValue(r);
    comeback.mockResolvedValue({ challenge: activeChallenge, loggedCount: 1 });
    expect((await body()).body).toEqual({ item: { kind: 'welcomeBack', reengagement: r } });
  });

  it('4. the comeback challenge when active and not expired', async () => {
    setup();
    const c = { challenge: activeChallenge, loggedCount: 1 };
    comeback.mockResolvedValue(c);
    expect((await body()).body).toEqual({ item: { kind: 'comeback', comeback: c } });
  });

  it('an expired or finished challenge is no item; then the feature introductions', async () => {
    setup();
    comeback.mockResolvedValue({
      challenge: { ...activeChallenge, expires_at: past },
      loggedCount: 0,
    });
    expect((await body()).body).toEqual({ item: null, disclosure: DISCLOSURE });
    comeback.mockResolvedValue({
      challenge: { ...activeChallenge, status: 'completed' },
      loggedCount: 3,
    });
    expect((await body()).body).toEqual({ item: null, disclosure: DISCLOSURE });
  });

  it('gamification off: no comeback challenge is read or created', async () => {
    setup({ prefs: { gamification_enabled: false } });
    comeback.mockResolvedValue({ challenge: activeChallenge, loggedCount: 1 });
    expect((await body()).body).toEqual({ item: null, disclosure: DISCLOSURE });
    expect(comeback).not.toHaveBeenCalled();
  });

  it('reads the profile of this person, and passes its preferences on', async () => {
    const db = setup({ prefs: { disclosure_show_all: true } });
    await GET();
    expect(db.callsTo('user_profiles', 'eq')).toContainEqual(['id', 'u1']);
    expect(disclosure).toHaveBeenCalledWith('u1', { disclosure_show_all: true });
    expect(reengagement).toHaveBeenCalledWith(expect.anything(), 'u1', {
      disclosure_show_all: true,
    });
  });

  it.each([
    ['the notices', () => notices.mockRejectedValue(new Error('x'))],
    ['welcome back', () => reengagement.mockRejectedValue(new Error('x'))],
    ['the comeback challenge', () => comeback.mockRejectedValue(new Error('x'))],
    ['the feature introductions', () => disclosure.mockRejectedValue(new Error('x'))],
  ])('500 when %s cannot be read (never an empty slot)', async (_what, fail) => {
    setup();
    fail();
    expect((await GET()).status).toBe(500);
  });

  it('500 when the transactions count or the preferences cannot be read', async () => {
    setup({ countError: { message: 'x' } });
    expect((await GET()).status).toBe(500);
    setup({ prefsError: { message: 'x' } });
    expect((await GET()).status).toBe(500);
  });
});
