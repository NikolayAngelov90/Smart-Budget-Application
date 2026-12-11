/**
 * A notice names categories by their stored names. They belong to the person who reads
 * it, and a name is unique per person, so the reader's own marked categories tell which
 * of those names are ours and may be translated (Phase D).
 *
 * Enrichment: when it fails, the stored names are shown.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccountNotice } from '@/lib/accountNotices/noticeMessage';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';
import { logger } from '@/lib/utils/logger';

export async function withCategoryKeys<T extends AccountNotice>(
  supabase: SupabaseClient,
  notices: T[],
  recipientOf: (notice: T) => string
): Promise<T[]> {
  const naming = notices.filter((notice) => notice.kind.includes('categor'));
  if (naming.length === 0) return notices;
  const { data, error } = await supabase
    .from('categories')
    .select('user_id, name, system_key')
    .in('user_id', [...new Set(naming.map(recipientOf))])
    .not('system_key', 'is', null);
  if (error) {
    logger.warn(
      'AccountNotices',
      `category lookup failed, stored names are shown: ${error.message}`
    );
    return notices;
  }
  const rows = (data ?? []) as Array<{
    user_id: string;
    name: string;
    system_key: SystemCategoryKey;
  }>;
  return notices.map((notice) => ({
    ...notice,
    category_keys: Object.fromEntries(
      rows
        .filter((row) => row.user_id === recipientOf(notice))
        .map((row) => [row.name, row.system_key])
    ),
  }));
}
