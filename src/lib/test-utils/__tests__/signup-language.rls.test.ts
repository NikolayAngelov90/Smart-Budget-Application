/**
 * @jest-environment node
 *
 * A NEW ACCOUNT'S STORED LANGUAGE IS THE ONE THE PERSON SAW (Niki, 2026-12-11).
 *
 * Pushes are written in user_profiles.preferences.language. The sign-up trigger
 * used to store 'en' for everybody, so somebody who signed up in Bulgarian got
 * English pushes until they happened to use the language switch.
 *
 * Email sign-up: the sign-up page sends its language, the trigger stores it.
 * Google: nothing is known when the account is made, so nothing is stored; the
 * sign-in callback then stores the app's language, once, and never over another.
 */
jest.mock('web-push', () => ({ setVapidDetails: jest.fn(), sendNotification: jest.fn() }));
jest.unmock('next-intl');

import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { Client } from 'pg';
import webpush from 'web-push';
import { emailLocaleData } from '@/lib/auth/emailLocale';
import { SUPPORTED_LOCALES } from '@/i18n/config';
import {
  assertAppPinnedToLocalStack,
  createServiceClient,
  deleteTestUser,
  pinAppServiceRoleToLocalStack,
  rlsDescribe,
  seedSingle,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

let caller: SupabaseClient;
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { GET as signInCallback } from '@/app/auth/callback/route';
import { deliverAccountNoticePushes } from '@/lib/services/accountNoticeService';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const stamp = Date.now();
let n = 0;

rlsDescribe('the stored language of a new account', () => {
  let svc: SupabaseClient;
  let restoreEnv: () => void;
  const users: string[] = [];
  const env = { ...process.env };

  const stored = async (id: string) => {
    const { preferences } = await seedSingle<{ preferences: Record<string, unknown> }>(
      svc.from('user_profiles').select('preferences').eq('id', id).single(),
      'profile'
    );
    return preferences;
  };

  /** What the sign-up page does: supabase.auth.signUp, with the page's language. */
  const signUp = async (data: Record<string, unknown>) => {
    const email = `rls-sl-${++n}-${stamp}@example.test`;
    const client = createSupabaseClient(
      process.env.RLS_TEST_SUPABASE_URL!,
      process.env.RLS_TEST_SUPABASE_ANON_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
    const { data: result, error } = await client.auth.signUp({
      email,
      password: PWD,
      options: { data },
    });
    if (error || !result.user) throw new Error(`sign-up failed: ${error?.message}`);
    users.push(result.user.id);
    return { id: result.user.id, email };
  };

  /**
   * An account Google made: our sign-up page was not involved. Inserted as the auth
   * server inserts it, with the provider already in the row. (The admin API cannot
   * stand in: it inserts every account as "email" and corrects it afterwards, too
   * late for the trigger.)
   */
  const googleAccount = async (metadata: Record<string, unknown> = {}) => {
    const email = `rls-sl-${++n}-${stamp}@example.test`;
    const url = process.env.LOCAL_DB_URL;
    if (!url) throw new Error('NOT MEASURED - LOCAL_DB_URL is unset');
    const pg = new Client({ connectionString: url });
    await pg.connect();
    try {
      const { rows } = await pg.query<{ id: string }>(
        `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password,
           email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
           confirmation_token, recovery_token, email_change_token_new, email_change)
         VALUES ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated',
           'authenticated', $1, extensions.crypt($2, extensions.gen_salt('bf')), now(),
           '{"provider":"google","providers":["google"]}', $3, now(), now(), '', '', '', '')
         RETURNING id`,
        [email, PWD, JSON.stringify({ full_name: 'Иван Петров', ...metadata })]
      );
      users.push(rows[0]!.id);
      return { id: rows[0]!.id, email };
    } finally {
      await pg.end();
    }
  };

  /** The app's own callback, for this person, with the language the app is in. */
  const comeBackFromGoogle = async (account: { email: string }, cookie?: string) => {
    caller = await signInAsTestUser(account.email, PWD);
    const { data } = await caller.auth.getUser();
    caller.auth.exchangeCodeForSession = (async () => ({ data, error: null })) as never;
    const res = await signInCallback(
      new Request('http://localhost:3000/auth/callback?code=x', {
        headers: cookie ? { cookie } : {},
      }) as never
    );
    expect(res.headers.get('location')).toBe('http://localhost:3000/');
  };

  beforeAll(() => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    process.env.VAPID_SUBJECT = 'mailto:test@test.dev';
    process.env.VAPID_PRIVATE_KEY = 'test-private';
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'test-public';
    svc = createServiceClient();
  });
  afterAll(async () => {
    for (const id of users) await deleteTestUser(id);
    restoreEnv?.();
    process.env.VAPID_SUBJECT = env.VAPID_SUBJECT;
    process.env.VAPID_PRIVATE_KEY = env.VAPID_PRIVATE_KEY;
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  });

  test.each(SUPPORTED_LOCALES)('email sign-up on the page in %s stores it', async (locale) => {
    const { id } = await signUp(emailLocaleData(locale));
    expect(await stored(id)).toEqual({
      currency_format: 'EUR',
      date_format: 'MM/DD/YYYY',
      onboarding_completed: false,
      language: locale,
    });
  });

  test('somebody who signed up in Bulgarian gets their first push in Bulgarian', async () => {
    const { id } = await signUp(emailLocaleData('bg'));
    // Any hour is fine for this test, so no quiet hours.
    const preferences = { ...(await stored(id)), quiet_hours_start: 0, quiet_hours_end: 0 };
    await svc.from('user_profiles').update({ preferences }).eq('id', id);
    const endpoint = `https://push.example.test/${id}`;
    await seedSingle(
      svc
        .from('push_subscriptions')
        .insert({ user_id: id, endpoint, p256dh: 'k', auth: 'a' })
        .select('id')
        .single(),
      'push subscription'
    );
    await seedSingle(
      svc
        .from('account_notices')
        .insert({
          recipient_id: id,
          kind: 'household_now_yours',
          cause: 'ownership_transferred',
          params: { household: 'Вкъщи' },
        })
        .select('id')
        .single(),
      'notice'
    );
    assertAppPinnedToLocalStack();
    (webpush.sendNotification as jest.Mock).mockResolvedValue({ statusCode: 201 });
    await deliverAccountNoticePushes();

    const sent = (webpush.sendNotification as jest.Mock).mock.calls
      .filter(([subscription]) => subscription.endpoint === endpoint)
      .map(([, body]) => JSON.parse(body as string).title);
    expect(sent).toEqual(['Домакинството „Вкъщи“ вече е ваше']);
  });

  test('a sign-up without a language we have stores none, instead of claiming English', async () => {
    for (const data of [{}, { locale: 'de' }, { locale: { a: 1 } }]) {
      const { id } = await signUp(data);
      expect(await stored(id)).not.toHaveProperty('language');
    }
  });

  describe('Google', () => {
    test("nothing is stored with the account, not even the provider's own locale", async () => {
      const { id } = await googleAccount({ locale: 'en' });
      expect(await stored(id)).not.toHaveProperty('language');
    });

    test('the first sign-in stores the language the app is in, and later ones keep it', async () => {
      const account = await googleAccount();
      await comeBackFromGoogle(account, 'NEXT_LOCALE=bg');
      expect(await stored(account.id)).toMatchObject({ language: 'bg', currency_format: 'EUR' });
      await comeBackFromGoogle(account, 'NEXT_LOCALE=en'); // another device
      expect(await stored(account.id)).toMatchObject({ language: 'bg' });
    });

    test("an existing account's stored English is left alone", async () => {
      const account = await googleAccount();
      const preferences = { ...(await stored(account.id)), language: 'en' };
      await svc.from('user_profiles').update({ preferences }).eq('id', account.id);
      await comeBackFromGoogle(account, 'NEXT_LOCALE=bg');
      expect(await stored(account.id)).toMatchObject({ language: 'en' });
    });

    test('the app language not known: still nothing stored, and the sign-in works', async () => {
      const account = await googleAccount();
      await comeBackFromGoogle(account);
      expect(await stored(account.id)).not.toHaveProperty('language');
    });
  });
});
