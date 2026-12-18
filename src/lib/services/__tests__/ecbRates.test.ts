/**
 * @jest-environment node
 *
 * ecbRates: ECB reference rates from Frankfurter (Niki, 2026-12-17). The fixtures
 * are Frankfurter's REAL responses, saved 2026-12-17 (fixtures/frankfurter/).
 */
import { readFileSync } from 'fs';
import path from 'path';
import { ECB_RATES_URL, fetchEcbLatest, fetchEcbRates } from '../ecbRates';

jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'frankfurter', name), 'utf8'));

const respond = (status: number, body: unknown) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body });

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;

beforeEach(() => mockFetch.mockReset());

describe('fetchEcbRates', () => {
  it('Saturday -> Friday: the stored date is the day the ECB published, not the day asked', async () => {
    mockFetch.mockImplementation(() => respond(200, fixture('rates-saturday-usd-eur.json')));
    const rates = await fetchEcbRates('USD', '2026-12-12', ['EUR']);
    expect(rates?.get('EUR')).toEqual({ rate: 0.92421, rateDate: '2026-12-11' });
    expect(mockFetch).toHaveBeenCalledWith(
      `${ECB_RATES_URL}?date=2026-12-12&base=USD&quotes=EUR&providers=ecb`,
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('several quotes in one request', async () => {
    mockFetch.mockImplementation(() => respond(200, fixture('rates-friday-usd-eur-gbp.json')));
    const rates = await fetchEcbRates('USD', '2026-12-11', ['EUR', 'GBP']);
    expect(rates?.get('GBP')).toEqual({ rate: 0.77177, rateDate: '2026-12-11' });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('a quote equal to the base is exactly 1, without a request', async () => {
    const rates = await fetchEcbRates('EUR', '2026-12-17', ['EUR']);
    expect(rates?.get('EUR')).toEqual({ rate: 1, rateDate: '2026-12-17' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the source refuses the currency (422)',
      () => respond(422, fixture('rates-invalid-currency-422.json')),
    ],
    ['the source is down (503)', () => respond(503, {})],
    ['the network fails', () => Promise.reject(new TypeError('fetch failed'))],
    ['an object instead of the array', () => respond(200, { rates: { EUR: 0.9 } })],
    ['a quote is missing', () => respond(200, [])],
    [
      'a rate dated AFTER the day asked',
      () => respond(200, [{ date: '2026-12-13', base: 'USD', quote: 'EUR', rate: 0.9 }]),
    ],
    [
      'a zero rate',
      () => respond(200, [{ date: '2026-12-11', base: 'USD', quote: 'EUR', rate: 0 }]),
    ],
    [
      'another base than asked',
      () => respond(200, [{ date: '2026-12-11', base: 'GBP', quote: 'EUR', rate: 1.2 }]),
    ],
  ])('must-find: %s gives null, never a fallback rate', async (_label, answer) => {
    mockFetch.mockImplementation(answer);
    await expect(fetchEcbRates('USD', '2026-12-12', ['EUR'])).resolves.toBeNull();
  });

  it('refuses a date that is not yyyy-MM-dd, before asking anyone', async () => {
    await expect(fetchEcbRates('USD', '12/12/2026', ['EUR'])).rejects.toThrow('not a yyyy-MM-dd');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('refuses to run in a browser', async () => {
    const g = globalThis as { window?: unknown };
    g.window = {};
    try {
      await expect(fetchEcbRates('USD', '2026-12-12', ['EUR'])).rejects.toThrow('server-only');
      await expect(fetchEcbLatest('USD')).rejects.toThrow('server-only');
    } finally {
      delete g.window;
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('fetchEcbLatest (display only)', () => {
  it('maps the real latest response, dated by the ECB', async () => {
    mockFetch.mockImplementation(() => respond(200, fixture('rates-latest-eur.json')));
    const latest = await fetchEcbLatest('EUR');
    expect(latest?.date).toBe('2026-12-16');
    expect(latest?.rates.EUR).toBe(1);
    expect(latest?.rates.USD).toBeGreaterThan(0);
  });

  it('gives null when the source is down', async () => {
    mockFetch.mockImplementation(() => respond(503, {}));
    await expect(fetchEcbLatest('EUR')).resolves.toBeNull();
  });

  it.each([
    [
      'an entry that is not a rate',
      () => respond(200, [{ date: '2026-12-16', base: 'EUR', quote: 'USD', rate: -1 }]),
    ],
    ['an empty answer', () => respond(200, [])],
    ['the network fails', () => Promise.reject(new TypeError('fetch failed'))],
  ])('must-find: %s gives null', async (_label, answer) => {
    mockFetch.mockImplementation(answer);
    await expect(fetchEcbLatest('EUR')).resolves.toBeNull();
  });
});
