import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The day of the person's latest expense (yyyy-MM-dd), or null when they have none: what
 * `countsInTotals` needs to tell a kept subscription that stopped from a person who simply
 * recorded nothing (Niki, 2026-12-25). A read failure throws: the caller decides how it degrades.
 */
export async function getLatestExpenseOn(
  supabase: Pick<SupabaseClient, 'from'>,
  userId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from('transactions')
    .select('date')
    .eq('user_id', userId)
    .eq('type', 'expense')
    .order('date', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`latest expense read failed: ${error.message}`);
  return (data as { date: string } | null)?.date ?? null;
}
