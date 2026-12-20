/**
 * Currencies step 6: amounts that are kept in the currency they are charged in (a
 * subscription), shown in one total with everything else.
 *
 * NO SECOND RATE SOURCE. The rate is the person's own newest stored conversion from
 * that currency into their base: a subscription was found in their transactions, so
 * there is one, it is an ECB rate, and a currency change renews it with the rest.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** What 1 unit of each currency is worth in `baseCurrency`; none: no entry. */
export async function newestStoredRates(
  supabase: Pick<SupabaseClient, 'from'>,
  userId: string,
  baseCurrency: string,
  currencies: readonly string[]
): Promise<Map<string, number>> {
  const rates = new Map([[baseCurrency, 1]]);
  for (const currency of new Set(currencies)) {
    if (currency === baseCurrency) continue;
    const { data, error } = await supabase
      .from('transactions')
      .select('base_rate')
      .eq('user_id', userId)
      .eq('currency', currency)
      .eq('base_currency', baseCurrency)
      .order('base_rate_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Failed to read a stored rate: ${error.message}`);
    if (data) rates.set(currency, Number(data.base_rate));
  }
  return rates;
}

/** The subscriptions with their amount in the base currency, and how many have no rate. */
export function subscriptionsInBase<T extends { estimated_amount: number; currency: string }>(
  subscriptions: readonly T[],
  rates: ReadonlyMap<string, number>
): { converted: T[]; pendingCount: number } {
  const converted = subscriptions.flatMap((subscription) => {
    const rate = rates.get(subscription.currency);
    if (rate === undefined) return [];
    const estimated_amount = Math.round(subscription.estimated_amount * rate * 100) / 100;
    return [{ ...subscription, estimated_amount }];
  });
  return { converted, pendingCount: subscriptions.length - converted.length };
}
