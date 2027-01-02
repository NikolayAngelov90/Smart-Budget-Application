/**
 * The household a person is in NOW, or null for none. THROWS when it could not be read: a failed
 * lookup is not "in no household". Four reads answered it as an empty 200, which the app then
 * saved and showed as "nothing here" (Niki, 2027-01-01; degradation policy: docs/
 * api-conventions.md#Error-Handling).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/utils/logger';

export async function currentHouseholdId(client: unknown, userId: string): Promise<string | null> {
  const { data, error } = await (client as SupabaseClient)
    .from('household_members')
    .select('household_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    logger.error('CurrentHousehold', `membership lookup failed for ${userId}: ${error.message}`);
    throw new Error('Failed to load household membership');
  }
  return (data as { household_id: string | null } | null)?.household_id ?? null;
}
