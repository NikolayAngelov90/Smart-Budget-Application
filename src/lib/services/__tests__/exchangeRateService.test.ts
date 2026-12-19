/**
 * @jest-environment node
 *
 * Exchange Rate Service Unit Tests
 * Story 10-5: Exchange Rate Integration & Currency Conversion
 *
 * Tests for:
 * - API fetching (AC-10.5.1)
 * - Caching behavior (AC-10.5.2)
 * - Currency conversion (AC-10.5.3)
 * - Fallback behavior (AC-10.5.4)
 * - Rate display formatting (AC-10.5.7)
 * - Rate limiting (AC-10.5.9)
 */

import {
  fetchRatesFromApi,
  getExchangeRates,
  convertCurrency,
  formatExchangeRate,
  __clearCacheForTesting,
} from '@/lib/services/exchangeRateService';

// Mock Redis client
jest.mock('@/lib/redis/client', () => ({
  getRedisClient: jest.fn().mockReturnValue(null),
  isRedisConfigured: jest.fn().mockReturnValue(false),
  getRedisProvider: jest.fn().mockReturnValue('none'),
  markRedisConnectionFailed: jest.fn(),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { getRedisClient, isRedisConfigured, markRedisConnectionFailed } from '@/lib/redis/client';
import { logger } from '@/lib/utils/logger';

/** Frankfurter v2's real response shape: one entry per quote (checked 2026-12-17). */
const ecb = (base: string, date: string, rates: Record<string, number>) =>
  Object.entries(rates)
    .filter(([quote]) => quote !== base)
    .map(([quote, rate]) => ({ date, base, quote, rate }));

// Mock global fetch
const mockFetch = jest.fn();
global.fetch = mockFetch;

describe('exchangeRateService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // mockRESET, not just clearAllMocks. `clearAllMocks` resets recorded CALLS
    // and leaves two things alive that poison the next test:
    //
    //  1. THE UNCONSUMED `...Once` QUEUE. "uses in-memory cache when API fails
    //     after successful fetch" queues `mockRejectedValueOnce(Error('API
    //     down'))` for a second call that then hits the in-memory cache and
    //     never fetches. That rejection survives into whichever test runs next,
    //     which is why "includes rate date in result" got today's date (the
    //     hardcoded fallback stamp) instead of the '2025-01-15' it had mocked.
    //
    //  2. A PERSISTENT IMPLEMENTATION. The `convertCurrency` describe's own
    //     beforeEach calls `mockFetch.mockResolvedValue(...)` — not `...Once` —
    //     so once that block has run, every later test in the file gets a
    //     successful fetch. That is the only thing here that can supply a
    //     RESOLVED value, and it is why "falls back to hardcoded rates when API
    //     and cache are unavailable" saw `cached: false`.
    //
    // mockReset drains the queue AND drops the implementation. Measured: the
    // file failed at seeds 1, 3, 4 and 7 and passes at all six seeds tried with
    // this line. Same family as #66's pushService leak, different member.
    mockFetch.mockReset();
    __clearCacheForTesting();
  });

  // ============================================================
  // AC-10.5.1: Integrate free exchange rate API
  // ============================================================
  describe('fetchRatesFromApi', () => {
    test('fetches rates from API and returns structured data', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ecb('EUR', '2025-01-15', { USD: 1.08, GBP: 0.86, EUR: 1 }),
      });

      const result = await fetchRatesFromApi('EUR');

      expect(result).not.toBeNull();
      expect(result!.base).toBe('EUR');
      expect(result!.date).toBe('2025-01-15');
      expect(result!.rates.USD).toBe(1.08);
      expect(result!.rates.GBP).toBe(0.86);
      expect(result!.fetchedAt).toBeDefined();
    });

    test('returns null when API returns non-OK response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      });

      const result = await fetchRatesFromApi('EUR');
      expect(result).toBeNull();
    });

    test('returns null when API returns invalid data', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ invalid: 'data' }),
      });

      const result = await fetchRatesFromApi('EUR');
      expect(result).toBeNull();
    });

    test('returns null when fetch throws an error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      const result = await fetchRatesFromApi('EUR');
      expect(result).toBeNull();
    });

    test('calls correct API URL with base currency', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ecb('USD', '2025-01-15', { EUR: 0.93, GBP: 0.79 }),
      });

      await fetchRatesFromApi('USD');

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('USD'),
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
    });
  });

  // ============================================================
  // AC-10.5.2 & AC-10.5.4: Caching and fallback behavior
  // ============================================================
  describe('getExchangeRates', () => {
    test('fetches from API when no cache exists', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ecb('EUR', '2025-01-15', { USD: 1.08, GBP: 0.86 }),
      });

      const result = (await getExchangeRates('EUR'))!; // the mocked ECB answers

      expect(result.base).toBe('EUR');
      expect(result.rates.USD).toBe(1.08);
      expect(result.cached).toBe(false);
    });

    test('returns cached data on subsequent calls', async () => {
      // First call - fetches from API
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ecb('EUR', '2025-01-15', { USD: 1.08 }),
      });

      await getExchangeRates('EUR');

      // Second call - should use cache (no Redis, so uses in-memory)
      const result = (await getExchangeRates('EUR'))!; // the mocked ECB answers

      // fetch called only once (first call); second call uses memory cache
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(result.rates.USD).toBe(1.08);
    });

    test('must-find: with no ECB answer and no cache there are NO rates, never invented ones', async () => {
      // There used to be hard-coded "approximate rates as of early 2025" here,
      // shown with today's date as if current (removed 2026-12-18).
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      await expect(getExchangeRates('EUR')).resolves.toBeNull();
    });

    test('uses in-memory cache when API fails after successful fetch', async () => {
      // First call succeeds
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ecb('EUR', '2025-01-15', { USD: 1.1 }),
      });

      await getExchangeRates('EUR');

      // Clear the fetch mock for second call
      mockFetch.mockRejectedValueOnce(new Error('API down'));

      // Second call should use cached data
      const result = (await getExchangeRates('EUR'))!; // the mocked ECB answers
      expect(result.rates.USD).toBe(1.1);
      expect(result.cached).toBe(true);
    });

    test('defaults to EUR when no base currency specified', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ecb('EUR', '2025-01-15', { USD: 1.08 }),
      });

      const result = (await getExchangeRates())!; // the mocked ECB answers
      expect(result.base).toBe('EUR');
    });
  });

  // ============================================================
  // AC-10.5.3: convertCurrency utility function
  // ============================================================
  // ============================================================
  // Silent-catch story (2026-12-16): a Redis that fails
  // ============================================================
  describe('when Redis is configured but failing', () => {
    const RATES = ecb('EUR', '2026-12-16', { USD: 1.1, GBP: 0.85 });
    const down = () => Promise.reject(new Error('redis down'));

    beforeEach(() => {
      (isRedisConfigured as jest.Mock).mockReturnValue(true);
      (getRedisClient as jest.Mock).mockReturnValue({ get: jest.fn(down), set: jest.fn(down) });
      mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => RATES });
    });
    afterEach(() => {
      (isRedisConfigured as jest.Mock).mockReturnValue(false);
      (getRedisClient as jest.Mock).mockReturnValue(null);
    });

    test('must-find: a Redis outage does not lift the hourly limit on the rates API', async () => {
      await getExchangeRates('EUR');
      const second = (await getExchangeRates('EUR'))!; // the mocked ECB answers

      // The in-memory marker (written on every fetch) still limits: one API call.
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(second.cached).toBe(true);
    });

    test('each Redis failure is logged with REDIS_UNAVAILABLE and marks Redis failed', async () => {
      await getExchangeRates('EUR');

      const logged = (logger.warn as jest.Mock).mock.calls.map((c) => c.slice(0, 2));
      expect(logged).toEqual(
        expect.arrayContaining([
          ['ExchangeRate', '[REDIS_UNAVAILABLE] cache read'],
          ['ExchangeRate', '[REDIS_UNAVAILABLE] rate-limit read'],
          ['ExchangeRate', '[REDIS_UNAVAILABLE] cache write'],
          ['ExchangeRate', '[REDIS_UNAVAILABLE] rate-limit write'],
        ])
      );
      expect(markRedisConnectionFailed).toHaveBeenCalled();
    });
  });

  describe('convertCurrency', () => {
    beforeEach(() => {
      // Set up API response for conversion tests
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ecb('EUR', '2025-01-15', { USD: 1.08, GBP: 0.86, EUR: 1 }),
      });
    });

    test('converts EUR to USD correctly', async () => {
      const result = await convertCurrency(100, 'EUR', 'USD');

      expect(result).not.toBeNull();
      expect(result!.originalAmount).toBe(100);
      expect(result!.convertedAmount).toBe(108);
      expect(result!.fromCurrency).toBe('EUR');
      expect(result!.toCurrency).toBe('USD');
      expect(result!.rate).toBe(1.08);
    });

    test('returns same amount for same currency conversion', async () => {
      const result = await convertCurrency(100, 'EUR', 'EUR');

      expect(result).not.toBeNull();
      expect(result!.convertedAmount).toBe(100);
      expect(result!.rate).toBe(1);
    });

    test('rounds converted amount to 2 decimal places', async () => {
      const result = await convertCurrency(33.33, 'EUR', 'USD');

      expect(result).not.toBeNull();
      // 33.33 * 1.08 = 35.9964, rounded to 36.00
      expect(result!.convertedAmount).toBe(36);
    });

    test('handles zero amount', async () => {
      const result = await convertCurrency(0, 'EUR', 'USD');

      expect(result).not.toBeNull();
      expect(result!.convertedAmount).toBe(0);
    });

    test('handles large amounts', async () => {
      const result = await convertCurrency(1000000, 'EUR', 'USD');

      expect(result).not.toBeNull();
      expect(result!.convertedAmount).toBe(1080000);
    });

    test('includes rate date in result', async () => {
      const result = await convertCurrency(100, 'EUR', 'USD');

      expect(result).not.toBeNull();
      expect(result!.rateDate).toBe('2025-01-15');
    });

    test('returns null for unsupported currency pair', async () => {
      const result = await convertCurrency(100, 'EUR', 'XYZ');

      expect(result).toBeNull();
    });
  });

  // ============================================================
  // AC-10.5.7: Rate display formatting
  // ============================================================
  describe('formatExchangeRate', () => {
    test('formats EUR to USD rate correctly', () => {
      const result = formatExchangeRate('EUR', 'USD', 1.0834, 'en');
      expect(result).toBe('1 EUR = 1.0834 USD');
    });

    test('formats EUR to GBP rate correctly', () => {
      const result = formatExchangeRate('EUR', 'GBP', 0.8612, 'en');
      expect(result).toBe('1 EUR = 0.8612 GBP');
    });

    test('formats rate with 4 decimal places', () => {
      const result = formatExchangeRate('USD', 'EUR', 0.925925925, 'en');
      expect(result).toBe('1 USD = 0.9259 EUR');
    });

    test('in Bulgarian, with a decimal comma', () => {
      expect(formatExchangeRate('EUR', 'USD', 1.0834, 'bg')).toBe('1 EUR = 1,0834 USD');
    });

    test('formats rate of 1 (same currency)', () => {
      const result = formatExchangeRate('EUR', 'EUR', 1, 'en');
      expect(result).toBe('1 EUR = 1.0000 EUR');
    });
  });
});
