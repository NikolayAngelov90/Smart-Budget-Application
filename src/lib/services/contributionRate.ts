/**
 * The rate for a goal contribution (spec-currencies-goals-pdf.md, Q4; Niki 2026-12-17).
 *
 * A goal has one currency, fixed at creation. A contribution is paid in the
 * contributor's base currency and converted into the goal's at THAT DAY's ECB
 * rate, which is stored with it. When no rate is available the contribution is
 * REFUSED (T6): unlike a transaction it is not saved as pending, because it
 * moves a shared total that other people see, and a guess would be a lie.
 *
 * "That day" is the UTC day the contribution is saved, the same day a
 * transaction's entry rate uses (transactionConversion: created_at's date).
 */
import { fetchEcbRates } from '@/lib/services/ecbRates';

export class ContributionRateUnavailableError extends Error {
  constructor(
    readonly from: string,
    readonly to: string
  ) {
    super(`No ECB rate from ${from} to ${to} today`);
    this.name = 'ContributionRateUnavailableError';
  }
}

export interface ContributionRate {
  /** What the person paid in: their base currency. */
  currency: string;
  /** 1 unit of `currency` = `rate` units of the goal's currency. */
  rate: number;
  /** The day the ECB published `rate` (yyyy-MM-dd). */
  rateDate: string;
}

export async function rateForContribution(
  contributorCurrency: string,
  goalCurrency: string,
  today: string = new Date().toISOString().slice(0, 10)
): Promise<ContributionRate> {
  if (contributorCurrency === goalCurrency) {
    return { currency: contributorCurrency, rate: 1, rateDate: today };
  }
  const rates = await fetchEcbRates(contributorCurrency, today, [goalCurrency]);
  const found = rates?.get(goalCurrency);
  if (!found) throw new ContributionRateUnavailableError(contributorCurrency, goalCurrency);
  return { currency: contributorCurrency, rate: found.rate, rateDate: found.rateDate };
}

/**
 * True for our refusal, and for the database's own (CONTRIBUTION_RATE_REQUIRED,
 * migration 20261217100000), which a race could still reach.
 */
export function isContributionRateRefusal(error: unknown): boolean {
  if (error instanceof ContributionRateUnavailableError) return true;
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message.includes('CONTRIBUTION_RATE_REQUIRED');
}
