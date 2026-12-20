/**
 * Converts PENDING transactions with ECB rates (spec-currencies-goals-pdf.md 10.1).
 *
 * A transaction in another currency is saved even when no rate is available: it
 * waits as `pending` (Niki: a recorded expense is never lost). This converts it
 * as soon as a real rate exists, at the rate of its ENTRY DAY, storing the date
 * the ECB actually published (a Saturday entry gets Friday's rate, labelled so).
 *
 * The HOUSEHOLD amount waits on its own too. It is in the household owner's currency, so a
 * row can be in its person's base currency from the start and still need a rate for the
 * household; and when ownership moves to somebody on another currency, the household
 * amounts wait again. Such a row gets only its household rate: its base amount is final.
 *
 * Called by EXISTING triggers only, never a new cron (Vercel Hobby):
 *   1. the person's next transaction write (POST/PUT /api/transactions), for
 *      their own rows, which includes the row just saved;
 *   2. the daily /api/cron/subscription-detect job, for everyone.
 *
 * It writes through the service role: the database trusts no other writer with
 * a rate (migration 20261217100000), and its trigger computes base_amount and
 * household_amount from the rates given here. It never throws and never stores
 * a fallback: a row whose rate cannot be had simply stays as it is.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchEcbRates } from '@/lib/services/ecbRates';
import { logger } from '@/lib/utils/logger';
import { DEFAULT_CURRENCY } from '@/lib/utils/constants';

export interface ConversionResult {
  considered: number;
  converted: number;
  stillPending: number;
}

interface PendingRow {
  id: string;
  user_id: string;
  currency: string;
  entry_base_currency: string;
  household_id: string | null;
  created_at: string;
  conversion_status: 'pending' | 'converted';
}

const DEFAULT_LIMIT = 500;

function baseOf(preferences: unknown): string {
  const cur = (preferences as { currency_format?: unknown } | null)?.currency_format;
  return typeof cur === 'string' ? cur : DEFAULT_CURRENCY;
}

export async function convertPendingTransactions(
  admin: SupabaseClient,
  scope: { userId?: string; limit?: number } = {}
): Promise<ConversionResult> {
  const result: ConversionResult = { considered: 0, converted: 0, stillPending: 0 };

  let query = admin
    .from('transactions')
    .select(
      'id, user_id, currency, entry_base_currency, household_id, created_at, conversion_status'
    )
    .or('conversion_status.eq.pending,and(household_id.not.is.null,household_amount.is.null)')
    .order('created_at', { ascending: true })
    .limit(scope.limit ?? DEFAULT_LIMIT);
  if (scope.userId) query = query.eq('user_id', scope.userId);
  const { data, error } = await query;
  if (error) {
    logger.warn('TransactionConversion', `[CONVERSION_READ_FAILED] ${error.message}`);
    return result;
  }
  const rows = (data ?? []) as PendingRow[];
  result.considered = rows.length;
  if (rows.length === 0) return result;

  // The household currency is its owner's base currency (option A).
  const householdIds = [
    ...new Set(rows.map((r) => r.household_id).filter((h): h is string => !!h)),
  ];
  const owners = new Map<string, string>();
  if (householdIds.length) {
    const { data: hh } = await admin
      .from('households')
      .select('id, created_by')
      .in('id', householdIds);
    for (const h of (hh ?? []) as { id: string; created_by: string }[])
      owners.set(h.id, h.created_by);
  }
  const userIds = [...new Set([...rows.map((r) => r.user_id), ...owners.values()])];
  const { data: profiles, error: profileError } = await admin
    .from('user_profiles')
    .select('id, preferences')
    .in('id', userIds);
  if (profileError) {
    logger.warn(
      'TransactionConversion',
      `[CONVERSION_READ_FAILED] profiles: ${profileError.message}`
    );
    result.stillPending = rows.length;
    return result;
  }
  const base = new Map(
    ((profiles ?? []) as { id: string; preferences: unknown }[]).map((p) => [
      p.id,
      baseOf(p.preferences),
    ])
  );
  const currentBase = (userId: string) => base.get(userId) ?? DEFAULT_CURRENCY;
  const householdCurrency = (row: PendingRow) => {
    const owner = row.household_id ? owners.get(row.household_id) : undefined;
    return owner ? currentBase(owner) : null;
  };

  // One request per currency and entry day, for every target that day needs.
  const groups = new Map<string, PendingRow[]>();
  for (const row of rows) {
    // Only the household amount is missing, and the household's currency is not known:
    // its read failed. The next run tries again.
    if (row.conversion_status === 'converted' && !householdCurrency(row)) {
      result.stillPending++;
      continue;
    }
    const key = `${row.currency}|${row.created_at.slice(0, 10)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  for (const [key, group] of groups) {
    const [currency, entryDay] = key.split('|') as [string, string];
    const quotes = new Set<string>();
    for (const row of group) {
      if (row.conversion_status === 'pending') {
        quotes.add(row.entry_base_currency);
        quotes.add(currentBase(row.user_id));
      }
      const hc = householdCurrency(row);
      if (hc) quotes.add(hc);
    }
    const rates = await fetchEcbRates(currency, entryDay, [...quotes]);
    if (!rates) {
      result.stillPending += group.length;
      continue;
    }

    for (const row of group) {
      const hc = householdCurrency(row);
      const toHousehold = hc ? rates.get(hc)! : null;
      const household =
        toHousehold && hc
          ? {
              household_currency: hc,
              household_rate: toHousehold.rate,
              household_rate_date: toHousehold.rateDate,
            }
          : {};
      let write;
      if (row.conversion_status === 'pending') {
        const entry = rates.get(row.entry_base_currency)!;
        const target = currentBase(row.user_id);
        const toBase = rates.get(target)!;
        write = admin
          .from('transactions')
          .update({
            entry_rate: entry.rate,
            entry_rate_date: entry.rateDate,
            base_currency: target,
            base_rate: toBase.rate,
            base_rate_date: toBase.rateDate,
            // The old column, still read by the screens that have not moved to
            // base_amount yet; it now holds the server's rate, never the browser's.
            exchange_rate: toBase.rate,
            ...household,
          })
          .eq('id', row.id)
          .eq('conversion_status', 'pending');
      } else {
        write = admin
          .from('transactions')
          .update(household)
          .eq('id', row.id)
          .is('household_amount', null);
      }
      const { error: updateError } = await write;
      if (updateError) {
        logger.warn(
          'TransactionConversion',
          `[CONVERSION_WRITE_FAILED] ${row.id}: ${updateError.message}`
        );
        result.stillPending++;
      } else {
        result.converted++;
      }
    }
  }
  return result;
}

/**
 * After a person's transaction write: convert their pending rows (the one just
 * written included) and report that row's state, so the screen can say T5 when
 * it is still waiting. Never throws: an unknown state is `null`, and the row is
 * safe either way (it stays pending until a rate exists).
 */
export async function convertAfterWrite(
  userId: string,
  transactionId: string
): Promise<'converted' | 'pending' | null> {
  try {
    const { createServiceRoleClient } = await import('@/lib/supabase/server');
    const admin = createServiceRoleClient();
    await convertPendingTransactions(admin, { userId, limit: 50 });
    const { data, error } = await admin
      .from('transactions')
      .select('conversion_status')
      .eq('id', transactionId)
      .maybeSingle();
    if (error) {
      logger.warn(
        'TransactionConversion',
        `[CONVERSION_READ_FAILED] ${transactionId}: ${error.message}`
      );
      return null;
    }
    const status = (data as { conversion_status?: string } | null)?.conversion_status;
    return status === 'converted' || status === 'pending' ? status : null;
  } catch (error) {
    logger.warn('TransactionConversion', `[CONVERSION_AFTER_WRITE_FAILED] ${transactionId}`, error);
    return null;
  }
}
