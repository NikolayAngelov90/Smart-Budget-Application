/**
 * The person's base currency: the one their stored amounts are in, and the one an
 * answer names (DW-1, then the currencies story).
 *
 * Read from the profile SERVER-side rather than taken from a query parameter, so the
 * amounts and their label always come from the same value. A client's parameter can be
 * stale by exactly one currency change.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Matches the app-wide default in `UserPreferences`. This IS the constant the
 * lint rule tells callers to use instead of a literal, so it has to be spelled
 * out exactly once — here.
 */
// eslint-disable-next-line no-restricted-syntax
export const DEFAULT_CURRENCY = 'EUR';

/**
 * The base currency, where a wrong answer would be a wrong total: a failed read
 * THROWS instead of answering EUR. No profile, or none chosen, is the default, as
 * in the database's own private.user_base_currency().
 */
export async function readBaseCurrency(
  supabase: Pick<SupabaseClient, 'from'>,
  userId: string
): Promise<string> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('preferences')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(`Failed to read the base currency: ${error.message}`);
  const preferences = data?.preferences as { currency_format?: string } | null | undefined;
  return preferences?.currency_format ?? DEFAULT_CURRENCY;
}
