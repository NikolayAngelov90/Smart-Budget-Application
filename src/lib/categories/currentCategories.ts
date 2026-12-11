/**
 * The current name and marker of categories that a stored snapshot mentions
 * (insights, weekly digests and recovery plans keep a name next to the id).
 *
 * Enrichment (docs/api-conventions.md#Error-Handling): when it fails, or a category
 * is gone, the snapshot's own name is shown.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';
import { logger } from '@/lib/utils/logger';

export interface CurrentCategory {
  name: StoredCategoryName;
  system_key: SystemCategoryKey | null;
  user_id: string;
}

export async function currentCategories(
  supabase: unknown,
  ids: Iterable<string | null | undefined>
): Promise<Map<string, CurrentCategory>> {
  const wanted = [...new Set(ids)].filter((id): id is string => !!id);
  if (wanted.length === 0) return new Map();
  const { data, error } = await (supabase as SupabaseClient)
    .from('categories')
    .select('id, name, system_key, user_id')
    .in('id', wanted);
  if (error) {
    logger.warn('CurrentCategories', `lookup failed, stored names are shown: ${error.message}`);
    return new Map();
  }
  return new Map(
    ((data ?? []) as Array<CurrentCategory & { id: string }>).map((category) => [
      category.id,
      category,
    ])
  );
}
