/**
 * @jest-environment node
 *
 * POST /api/goals/[id]/contribute: how a refusal for want of a rate reaches the
 * person (currencies step 3). The service is replaced; the real path (database,
 * ECB fixture) is proven in currency-goals.rls.test.ts.
 */
import { NextRequest } from 'next/server';
import { ContributionRateUnavailableError } from '@/lib/services/contributionRate';

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u-1' } }, error: null }) },
  }),
}));
jest.mock('@/lib/services/goalService', () => ({ addContribution: jest.fn() }));
jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

/* eslint-disable import/first */
import { POST } from '../route';
import { addContribution } from '@/lib/services/goalService';
/* eslint-enable import/first */

const mockAdd = addContribution as jest.Mock;
const contribute = () =>
  POST(
    new NextRequest('http://localhost/api/goals/g-1/contribute', {
      method: 'POST',
      body: JSON.stringify({ amount: 50 }),
    }),
    { params: Promise.resolve({ id: 'g-1' }) }
  );

beforeEach(() => mockAdd.mockReset());

describe('POST /api/goals/[id]/contribute: no rate, no contribution', () => {
  it.each([
    ['our refusal', () => new ContributionRateUnavailableError('USD', 'EUR')],
    [
      'the database’s own (a race)',
      () =>
        Object.assign(new Error('CONTRIBUTION_RATE_REQUIRED: USD to EUR needs an exchange rate'), {
          code: 'P0001',
        }),
    ],
  ])('%s -> 503 CONTRIBUTION_RATE_UNAVAILABLE', async (_label, error) => {
    mockAdd.mockRejectedValue(error());
    const res = await contribute();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: 'CONTRIBUTION_RATE_UNAVAILABLE' } });
  });

  it('CONTROL: any other failure stays a 500', async () => {
    mockAdd.mockRejectedValue(new Error('boom'));
    expect((await contribute()).status).toBe(500);
  });

  it('CONTROL: a converted contribution returns the goal', async () => {
    mockAdd.mockResolvedValue({ id: 'g-1', current_amount: 46.21, currency: 'EUR' });
    const res = await contribute();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ current_amount: 46.21, currency: 'EUR' });
  });
});
