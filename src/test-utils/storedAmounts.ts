/**
 * The database-owned conversion columns of a transaction row (migration
 * 20261217100000), for test fixtures typed as the full `transactions` Row.
 *
 * A row entered in the person's base currency converts at exactly 1, which is
 * what the conversion trigger stores for it; that is the row these give.
 */
export function storedInOwnCurrency(amount: number, currency: string, rateDate = '2026-01-01') {
  return {
    conversion_status: 'converted' as const,
    entry_base_currency: currency,
    entry_rate: 1,
    entry_rate_date: rateDate,
    base_currency: currency,
    base_rate: 1,
    base_rate_date: rateDate,
    base_amount: Math.round(amount * 100) / 100,
    household_currency: null,
    household_rate: null,
    household_rate_date: null,
    household_amount: null,
  };
}
