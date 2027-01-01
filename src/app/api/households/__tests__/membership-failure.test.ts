/**
 * @jest-environment node
 *
 * A failed membership lookup is an error, never an empty 200 (Niki, 2027-01-01): the app saves the
 * answer on the device and shows "nothing here" to a member. In no household stays an empty 200.
 */

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(),
  createServiceRoleClient: jest.fn(),
}));
jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { GET as allowance } from '../../allowance/route';
import { GET as categoryTotals } from '../category-totals/route';
import { GET as contributions } from '../contributions/route';
import { GET as insights } from '../insights/route';
import { GET as members } from '../members/route';

const answering = (household_members: { data: unknown; error: unknown }) =>
  jest.mocked(createClient).mockResolvedValue(
    createSupabaseMock({
      user: { id: 'u' },
      tables: { household_members } as never,
    }).client as never
  );

const ROUTES: [string, () => Promise<Response>][] = [
  ['category-totals', categoryTotals as never],
  ['members', members as never],
  ['insights', insights as never],
  ['contributions', contributions as never],
  ['allowance', allowance as never],
];

describe.each(ROUTES)('GET %s', (_, get) => {
  it('the membership could not be read: 500', async () => {
    answering({ data: null, error: { message: 'down' } });
    const response = await get();
    expect(response.status).toBe(500);
    expect(await response.json()).not.toHaveProperty('data');
  });

  it('in no household: 200 and nothing', async () => {
    answering({ data: null, error: null });
    const response = await get();
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(JSON.stringify(data)).not.toMatch(/"(id|user_id|category_id)"/);
  });
});
