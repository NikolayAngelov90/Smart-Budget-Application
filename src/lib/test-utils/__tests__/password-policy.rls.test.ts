/**
 * @jest-environment node
 *
 * THE APP'S PASSWORD RULE AGREES WITH THE SERVER'S, with real sign-ups and a real
 * password change on the local stack.
 *
 * The local stack has production's policy: Supabase Auth in production, read through
 * the Management API on 2026-12-11, wants at least 8 characters and no character
 * types, with the leaked-password check off. The first test pins that the local server
 * behaves that way, so the rest is not measured against a different policy.
 *
 * What must hold: whatever the server refuses, the app refuses too, so the app never
 * calls a password good that the server then rejects. (The app is stricter; the other
 * direction is allowed.)
 *
 * Auth versions differ in HOW they count the 8: the CLI's default image (v2.189.0) counts
 * BYTES, and a Cyrillic letter is two, so 7 Cyrillic letters passed in CI while production
 * (v2.199.0) refuses them (#147). The stacks now run production's Auth
 * (supabase/service-versions.json), and the test below pins that it counts characters.
 */
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { passwordProblems } from '@/lib/validation/password';
import { createTestUser, deleteTestUser, rlsDescribe } from '@/lib/test-utils/rlsClient';

const stamp = Date.now();
let n = 0;
const anon = (): SupabaseClient =>
  createSupabaseClient(
    process.env.RLS_TEST_SUPABASE_URL!,
    process.env.RLS_TEST_SUPABASE_ANON_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

rlsDescribe('passwords: the app and the server agree', () => {
  const users: string[] = [];
  afterAll(async () => {
    await Promise.all(users.map((id) => deleteTestUser(id)));
  });

  /** What the sign-up page sends. Null when the server accepted it. */
  const serverRefuses = async (password: string): Promise<string | null> => {
    const { data, error } = await anon().auth.signUp({
      email: `rls-pw-${++n}-${stamp}@example.test`,
      password,
    });
    if (data.user) users.push(data.user.id);
    return error ? (error.code ?? error.message) : null;
  };

  test('which Auth version answers (printed, so a CI log shows it)', async () => {
    const health = await fetch(`${process.env.RLS_TEST_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: process.env.RLS_TEST_SUPABASE_ANON_KEY! },
    });
    const { version } = (await health.json()) as { version?: string };
    process.stdout.write(`Supabase Auth ${version}\n`);
    expect(version).toMatch(/^v2\./);
  });

  test("the local server has production's policy: 8 characters, no character types", async () => {
    expect(await serverRefuses('abcdefg')).toBe('weak_password'); // 7
    expect(await serverRefuses('abcdefgh')).toBeNull(); // 8, lower case only
    expect(await serverRefuses('абвгдежз')).toBeNull(); // Cyrillic only: no character types
  });

  test('the server counts characters, as production does, not bytes', async () => {
    // 7 Cyrillic letters are 14 bytes: an Auth that counts bytes accepts them (v2.189.0).
    expect(await serverRefuses('абвгдеж')).toBe('weak_password');
    expect(await serverRefuses('абвгдежз')).toBeNull(); // 8: the CONTROL
  });

  test('a mixed Cyrillic and Latin password that the app accepts, the server accepts', async () => {
    const password = 'Парола-Strong-2026';
    expect(passwordProblems(password)).toEqual([]);
    expect(await serverRefuses(password)).toBeNull();
  });

  test.each(['Ab1!xyz', 'Ab1!x', 'Пар-1', 'Абв1!де', 'абвгд', 'аб', '', 'Абвгде-1', 'абвгдежз'])(
    '%j: if the server refuses it, the app does too',
    async (password) => {
      const server = await serverRefuses(password);
      if (server !== null) expect(passwordProblems(password)).not.toEqual([]);
    }
  );

  test('the property is not empty: Latin passwords below 8 are refused by both', async () => {
    for (const password of ['Ab1!xyz', 'Ab1!x', 'a', '']) {
      expect(await serverRefuses(password)).not.toBeNull();
      expect(passwordProblems(password)).toContain('length');
    }
  });

  test('a new password after a reset: the same server rule, and the same answer', async () => {
    const email = `rls-pw-${++n}-${stamp}@example.test`;
    const first = 'Парола-Първа-1';
    users.push(await createTestUser(email, first));
    const client = anon();
    const { error: signInError } = await client.auth.signInWithPassword({ email, password: first });
    expect(signInError).toBeNull();

    const change = async (password: string) =>
      (await client.auth.updateUser({ password })).error?.code ?? null;
    expect(await change('Ab1!xyz')).toBe('weak_password'); // 7
    expect(await change(first)).toBe('same_password');
    const next = 'Парола-Втора-2';
    expect(passwordProblems(next)).toEqual([]);
    expect(await change(next)).toBeNull();
  });
});
