/** @jest-environment node */
import { GET } from '../route';

const before = { ...process.env };
afterEach(() => {
  process.env = { ...before };
});

test('says which Supabase the build talks to, and whether it has a Redis', async () => {
  process.env.UPSTASH_REDIS_REST_URL = 'https://x.upstash.io';
  expect(await GET().json()).toEqual({ supabase: 'https://test.supabase.co', redis: true });
  process.env.UPSTASH_REDIS_REST_URL = '';
  expect(await GET().json()).toEqual({ supabase: 'https://test.supabase.co', redis: false });
});
