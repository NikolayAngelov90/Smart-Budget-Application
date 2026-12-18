/**
 * @jest-environment node
 *
 * Currencies, step 2: the save path (spec-currencies-goals-pdf.md 10.1-10.3), on
 * the real local stack. Frankfurter is replaced by its REAL responses (fixtures,
 * saved 2026-12-17); every other request, Supabase's included, goes through.
 *   - a pending row converts at its ENTRY DAY's ECB rate, dated as published
 *     (a Saturday entry gets Friday's rate, labelled 2026-12-11);
 *   - when Frankfurter is down the row stays pending and no rate is stored;
 *   - POST /api/transactions never stores the browser's rate, converts when it
 *     can, and says `pending` when it cannot; the next write converts it.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceClient,
  createTestUser,
  deleteTestUser,
  pinAppServiceRoleToLocalStack,
  rlsDescribe,
  signInAsTestUser,
} from '@/lib/test-utils/rlsClient';

let caller: SupabaseClient;
// `after()` (the insight generation) needs a live Next request; the rest of
// next/server is the real thing.
jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: jest.fn() }));
jest.mock('@/lib/supabase/server', () => ({
  ...jest.requireActual('@/lib/supabase/server'),
  createClient: async () => caller,
}));

/* eslint-disable import/first */
import { POST } from '@/app/api/transactions/route';
import { PUT } from '@/app/api/transactions/[id]/route';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
/* eslint-enable import/first */

const PWD = 'rls-test-passw0rd!';
const email = `rls-save-${Date.now()}@example.test`;
const SATURDAY = JSON.parse(
  readFileSync(
    path.join(
      __dirname,
      '../../services/__tests__/fixtures/frankfurter/rates-saturday-usd-eur.json'
    ),
    'utf8'
  )
);

/** What Frankfurter answers in this test; every other URL is the real network. */
let frankfurter: (url: string) => Promise<Response>;
const ecbUrls: string[] = [];
const realFetch = global.fetch;
const up = async () => new Response(JSON.stringify(SATURDAY), { status: 200 });
const down = async () => new Response('{}', { status: 503 });

type Row = {
  conversion_status: string;
  entry_rate: number | null;
  entry_rate_date: string | null;
  base_rate: number | null;
  base_rate_date: string | null;
  base_amount: number | null;
  exchange_rate: number | null;
  household_amount: number | null;
};
const COLS =
  'conversion_status, entry_rate, entry_rate_date, base_rate, base_rate_date, base_amount, exchange_rate, household_amount';

rlsDescribe('Currencies: the save path', () => {
  let svc: SupabaseClient;
  let userId: string;
  let catId: string;
  let restoreEnv: () => void;

  beforeAll(async () => {
    restoreEnv = pinAppServiceRoleToLocalStack();
    global.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('api.frankfurter.dev')) {
        ecbUrls.push(url);
        return frankfurter(url);
      }
      return realFetch(input, init);
    }) as typeof fetch;
    svc = createServiceClient();
    userId = await createTestUser(email, PWD);
    caller = await signInAsTestUser(email, PWD);
    const { data } = await svc
      .from('categories')
      .insert({ user_id: userId, name: `save-${Date.now()}`, color: '#38a169', type: 'expense' })
      .select('id')
      .single();
    catId = data!.id;
  });

  afterAll(async () => {
    global.fetch = realFetch;
    restoreEnv?.();
    if (userId) await deleteTestUser(userId);
  });

  beforeEach(() => {
    ecbUrls.length = 0;
    frankfurter = up;
  });

  const row = async (id: string): Promise<Row> =>
    (await svc.from('transactions').select(COLS).eq('id', id).single()).data as Row;

  const savedOnSaturday = async () =>
    (
      await svc
        .from('transactions')
        .insert({
          user_id: userId,
          category_id: catId,
          amount: 20,
          type: 'expense',
          date: '2026-12-12',
          currency: 'USD',
          created_at: '2026-12-12T10:00:00Z',
        })
        .select('id')
        .single()
    ).data!.id as string;

  it('a row saved on a Saturday converts at the ECB rate published that Friday, dated so', async () => {
    const id = await savedOnSaturday();
    expect((await row(id)).conversion_status).toBe('pending');

    const result = await convertPendingTransactions(svc, { userId });

    expect(result.converted).toBeGreaterThanOrEqual(1);
    expect(ecbUrls.some((u) => u.includes('date=2026-12-12') && u.includes('base=USD'))).toBe(true);
    const r = await row(id);
    expect(r).toMatchObject({
      conversion_status: 'converted',
      entry_rate_date: '2026-12-11',
      base_rate_date: '2026-12-11',
    });
    expect(Number(r.entry_rate)).toBe(0.92421);
    expect(Number(r.base_amount)).toBe(18.48); // 20 x 0.92421 = 18.4842
    expect(Number(r.exchange_rate)).toBe(0.92421); // the old column now holds the ECB rate
  });

  it('must-find: Frankfurter down -> the row stays pending and no rate is stored', async () => {
    frankfurter = down;
    const id = await savedOnSaturday();
    const result = await convertPendingTransactions(svc, { userId });
    expect(result.stillPending).toBeGreaterThanOrEqual(1);
    expect(await row(id)).toMatchObject({
      conversion_status: 'pending',
      entry_rate: null,
      base_rate: null,
      base_amount: null,
      exchange_rate: null,
    });
  });

  const post = (body: Record<string, unknown>) =>
    POST(
      new NextRequest('http://localhost/api/transactions', {
        method: 'POST',
        body: JSON.stringify({ type: 'expense', category_id: catId, date: '2026-12-17', ...body }),
      })
    );

  it('POST never stores the browser’s rate; with the ECB up it is converted', async () => {
    const res = await post({ amount: 10, currency: 'USD', exchange_rate: 99 });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { data: { id: string; conversion_status: string } };
    expect(json.data.conversion_status).toBe('converted');
    const r = await row(json.data.id);
    expect(Number(r.base_rate)).toBe(0.92421);
    expect(Number(r.exchange_rate)).toBe(0.92421); // never 99
  });

  it('must-find: POST with the ECB down saves the row as pending (never refused, never 99)', async () => {
    frankfurter = down;
    const res = await post({ amount: 7, currency: 'USD', exchange_rate: 99 });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { data: { id: string; conversion_status: string } };
    expect(json.data.conversion_status).toBe('pending');
    expect(await row(json.data.id)).toMatchObject({ base_amount: null, exchange_rate: null });

    // The person's next write converts it, once the ECB answers again.
    frankfurter = up;
    const next = await post({ amount: 3, currency: 'EUR' });
    expect(next.status).toBe(201);
    expect((await row(json.data.id)).conversion_status).toBe('converted');
  });

  it('PUT with the same currency (the form always sends it) keeps the stored rate', async () => {
    const created = (await (await post({ amount: 5, currency: 'USD' })).json()) as {
      data: { id: string };
    };
    expect(Number((await row(created.data.id)).exchange_rate)).toBe(0.92421);
    frankfurter = down; // nothing may need the ECB for a notes edit
    const res = await PUT(
      new NextRequest(`http://localhost/api/transactions/${created.data.id}`, {
        method: 'PUT',
        body: JSON.stringify({ notes: 'edited', currency: 'USD' }),
      }),
      { params: Promise.resolve({ id: created.data.id }) }
    );
    expect(res.status).toBe(200);
    const r = await row(created.data.id);
    expect(r.conversion_status).toBe('converted');
    expect(Number(r.exchange_rate)).toBe(0.92421);
  });
});
