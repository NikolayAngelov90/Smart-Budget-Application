/**
 * ECB reference rates, from Frankfurter (Niki, 2026-12-17; spec-currencies-goals-pdf.md 10.3).
 *
 * THE ONLY CODE THAT CALLS THE RATE SOURCE, and only on the server. Every rate
 * that is STORED (a transaction's entry and base rates) comes from here.
 *
 * - The ECB publishes once per working day, around 16:00 CET. A weekend, a
 *   holiday, or a request before publication gets the latest EARLIER rate, and
 *   Frankfurter says which day it is: `rateDate` is that day, never the day asked.
 * - No fallback, ever. When the source is down or answers something unexpected,
 *   the result is `null`: the caller keeps the row pending and tries again later.
 * - Frankfurter needs no key, so there is no secret to configure.
 *
 * Response shape (v2, checked 2026-12-17), for
 *   /v2/rates?date=2026-12-12&base=USD&quotes=EUR&providers=ecb
 * on a Saturday:
 *   [{"date":"2026-12-11","base":"USD","quote":"EUR","rate":0.92421}]
 */
import { logger } from '@/lib/utils/logger';

export const ECB_RATES_URL = 'https://api.frankfurter.dev/v2/rates';

export interface EcbRate {
  /** 1 unit of `base` = `rate` units of the quote currency. */
  rate: number;
  /** The day the ECB published this rate (yyyy-MM-dd). */
  rateDate: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The ECB rate from `base` into each of `quotes` for `date` (yyyy-MM-dd), or
 * `null` when it cannot be had. A quote equal to `base` is 1, dated `date`,
 * without a request.
 */
export async function fetchEcbRates(
  base: string,
  date: string,
  quotes: string[]
): Promise<Map<string, EcbRate> | null> {
  if (typeof window !== 'undefined') {
    throw new Error('ecbRates is server-only: the browser never fetches or supplies a rate');
  }
  if (!ISO_DATE.test(date)) throw new Error(`ecbRates: not a yyyy-MM-dd date: ${date}`);

  const result = new Map<string, EcbRate>();
  const wanted = [...new Set(quotes)].filter((q) => {
    if (q === base) {
      result.set(q, { rate: 1, rateDate: date });
      return false;
    }
    return true;
  });
  if (wanted.length === 0) return result;

  const url =
    `${ECB_RATES_URL}?date=${date}&base=${encodeURIComponent(base)}` +
    `&quotes=${wanted.map(encodeURIComponent).join(',')}&providers=ecb`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      logger.warn(
        'EcbRates',
        `[ECB_RATE_UNAVAILABLE] ${base} on ${date}: status ${response.status}`
      );
      return null;
    }
    const body: unknown = await response.json();
    if (!Array.isArray(body)) {
      logger.warn(
        'EcbRates',
        `[ECB_RATE_UNAVAILABLE] ${base} on ${date}: unexpected response shape`
      );
      return null;
    }
    for (const entry of body as Array<Record<string, unknown>>) {
      const { quote, rate, date: rateDate, base: entryBase } = entry;
      if (
        entryBase !== base ||
        typeof quote !== 'string' ||
        typeof rate !== 'number' ||
        !(rate > 0) ||
        typeof rateDate !== 'string' ||
        !ISO_DATE.test(rateDate) ||
        rateDate > date
      ) {
        logger.warn(
          'EcbRates',
          `[ECB_RATE_UNAVAILABLE] ${base} on ${date}: an entry is not a rate`
        );
        return null;
      }
      result.set(quote, { rate, rateDate });
    }
    // All or nothing: a missing quote means this answer cannot convert the row.
    if (wanted.some((q) => !result.has(q))) {
      logger.warn('EcbRates', `[ECB_RATE_UNAVAILABLE] ${base} on ${date}: a quote is missing`);
      return null;
    }
    return result;
  } catch (error) {
    logger.warn('EcbRates', `[ECB_RATE_UNAVAILABLE] ${base} on ${date}`, error);
    return null;
  }
}

/**
 * The LATEST published ECB rates from `base` into every currency the ECB
 * publishes, for display only (the settings card, the entry form's preview).
 * Stored conversions use fetchEcbRates with the entry day instead.
 */
export async function fetchEcbLatest(
  base: string
): Promise<{ date: string; rates: Record<string, number> } | null> {
  if (typeof window !== 'undefined') {
    throw new Error('ecbRates is server-only: the browser never fetches or supplies a rate');
  }
  const url = `${ECB_RATES_URL}?base=${encodeURIComponent(base)}&providers=ecb`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      logger.warn('EcbRates', `[ECB_RATE_UNAVAILABLE] latest ${base}: status ${response.status}`);
      return null;
    }
    const body: unknown = await response.json();
    if (!Array.isArray(body) || body.length === 0) {
      logger.warn('EcbRates', `[ECB_RATE_UNAVAILABLE] latest ${base}: unexpected response shape`);
      return null;
    }
    const rates: Record<string, number> = { [base]: 1 };
    let date = '';
    for (const entry of body as Array<Record<string, unknown>>) {
      const { quote, rate, date: rateDate, base: entryBase } = entry;
      if (
        entryBase !== base ||
        typeof quote !== 'string' ||
        typeof rate !== 'number' ||
        !(rate > 0) ||
        typeof rateDate !== 'string' ||
        !ISO_DATE.test(rateDate)
      ) {
        logger.warn('EcbRates', `[ECB_RATE_UNAVAILABLE] latest ${base}: an entry is not a rate`);
        return null;
      }
      rates[quote] = rate;
      if (rateDate > date) date = rateDate;
    }
    return { date, rates };
  } catch (error) {
    logger.warn('EcbRates', `[ECB_RATE_UNAVAILABLE] latest ${base}`, error);
    return null;
  }
}
