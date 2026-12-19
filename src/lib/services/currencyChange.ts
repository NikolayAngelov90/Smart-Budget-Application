/**
 * Changing the base currency (spec-currencies-goals-pdf.md 7.1 and 15).
 *
 * The database does it, in ONE transaction: change_base_currency() moves the
 * setting and everything stored in it, or nothing (migration 20261219150000).
 * This fetches the rates for it: today's ECB rate from each currency the change
 * needs into the new one. Without all of them the change is REFUSED (T4) and
 * nothing is written.
 *
 * This is the only way the app changes `currency_format`: updateUserProfile
 * refuses that key, so no other path can move the setting without the amounts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { fetchEcbRates } from '@/lib/services/ecbRates';
import { convertPendingTransactions } from '@/lib/services/transactionConversion';
import { readBaseCurrency } from '@/lib/services/preferredCurrency';

/** T4: a rate the change needs is not available. Nothing was changed. */
export class CurrencyChangeRefusedError extends Error {
  constructor(detail: string) {
    super(`Base currency not changed: ${detail}`);
    this.name = 'CurrencyChangeRefusedError';
  }
}

export async function changeBaseCurrency(
  userId: string,
  to: string,
  today: string = new Date().toISOString().slice(0, 10)
): Promise<void> {
  // The functions are not in the generated Database types.
  const admin = createServiceRoleClient() as unknown as SupabaseClient;
  if ((await readBaseCurrency(admin, userId)) === to) return;

  // Rows still waiting for their ENTRY day's rate get it first, so the change (and
  // a later change back) starts from it. Never throws; what stays pending waits.
  await convertPendingTransactions(admin, { userId });

  const { data: needs, error: needsError } = await admin.rpc('currency_change_needs', {
    p_user: userId,
    p_to: to,
  });
  if (needsError) throw new Error(`currency_change_needs failed: ${needsError.message}`);

  const rates: Record<string, { rate: number; date: string }> = {};
  await Promise.all(
    (needs as string[]).map(async (from) => {
      const rate = (await fetchEcbRates(from, today, [to]))?.get(to);
      if (!rate) throw new CurrencyChangeRefusedError(`no ECB rate from ${from} to ${to}`);
      rates[from] = { rate: rate.rate, date: rate.rateDate };
    })
  );

  const { error } = await admin.rpc('change_base_currency', {
    p_user: userId,
    p_to: to,
    p_rates: rates,
  });
  if (error) {
    // A row in yet another currency was saved between the two calls: the database
    // refused before writing anything, as for any missing rate.
    if (error.message.includes('CURRENCY_RATE_REQUIRED')) {
      throw new CurrencyChangeRefusedError(error.message);
    }
    throw new Error(`change_base_currency failed: ${error.message}`);
  }
}
