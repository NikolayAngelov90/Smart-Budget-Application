/**
 * Transactions API Route
 * Story 3.1: Quick Transaction Entry Modal
 * Story 3.2: Transaction List View with Filtering and Search
 *
 * Provides GET and POST endpoints for transactions
 *
 * GET /api/transactions
 * - Fetches transactions for authenticated user with filtering
 * - Query parameters: startDate, endDate, category, type, search, limit, offset, all
 * - all=true: Bypasses pagination to export all transactions (Story 8.1)
 * - Returns transactions with category details
 *
 * POST /api/transactions
 * - Creates a new transaction for authenticated user
 * - Validates required fields (amount, type, category_id, date)
 * - Returns created transaction with category details
 *
 * Request body (POST):
 * {
 *   amount: number (positive, max 2 decimals),
 *   type: 'income' | 'expense',
 *   category_id: string (UUID),
 *   date: string (ISO date),
 *   notes?: string (optional, max 100 chars)
 * }
 *
 * Response format (GET):
 * {
 *   data: Transaction[] & { category: Category }[],
 *   count: number,
 *   limit: number,
 *   offset: number
 * }
 *
 * Response format (POST):
 * {
 *   data: Transaction & { category: Category }
 * }
 */

import { createClient } from '@/lib/supabase/server';
import { NextResponse, after } from 'next/server';
import type { NextRequest } from 'next/server';
import { checkAndTriggerForTransactionCount } from '@/lib/services/insightService';
import { evaluateNudge } from '@/lib/ai/nudgeEngine';
import { dispatchCategorizedPush } from '@/lib/services/pushService';
import { sanitizeSearchQuery } from '@/lib/utils/sanitize';
import { DEFAULT_CURRENCY } from '@/lib/utils/constants';
import { isSelectableCurrency } from '@/lib/config/currencies';
import { convertAfterWrite } from '@/lib/services/transactionConversion';
import { categoryName, storedName } from '@/lib/categories/categoryName';
import { NO_CATEGORY_ID } from '@/lib/categories/noCategory';
import { localeFromCookieHeader } from '@/lib/auth/emailLocale';
import { DEFAULT_LOCALE, ENGLISH_SERVER_COPY } from '@/i18n/config';
import type { Category } from '@/types/database.types';
import { convertedRows, knownHistory } from '@/lib/money/periodTotals';
import { regularBillCategories } from '@/lib/budgets/regularBill';
import { getAllowance } from '@/lib/services/allowanceService';
import { moveKeptLastCharge } from '@/lib/services/subscriptionService';
import { logger } from '@/lib/utils/logger';

/** The joined category's name in the GET query; null where the person cannot read it. */
const JOINED_CATEGORY = 'category';

/** Rows per request when everything is read. At most the API's own limit (max_rows). */
const EXPORT_PAGE = 1000;

// Type definitions
interface CreateTransactionRequest {
  amount: number;
  type: 'income' | 'expense';
  category_id: string;
  date: string;
  notes?: string;
  currency?: string; // Story 10-6: ISO 4217 currency code
  exchange_rate?: number | null; // Story 10-6: rate at time of entry
  allowance_id?: string | null; // Story 13.6: tag as private allowance spending
  /** Story 15.1: the CLIENT's local calendar day of the logging action, so the
   *  streak counts the user's day, not the server's UTC day. Validated and
   *  clamped to ±1 day of the server day; falls back to the server day. */
  log_day?: string;
}

/**
 * GET /api/transactions
 * Fetches transactions with filtering and search
 *
 * Query params:
 * - startDate: string (ISO date, optional) - Filter transactions from this date
 * - endDate: string (ISO date, optional) - Filter transactions until this date
 * - category: string (UUID or 'none', optional) - Filter by category ID; 'none' = the
 *   transactions whose category the person cannot read (lib/categories/noCategory.ts)
 * - type: 'income' | 'expense' (optional) - Filter by transaction type
 * - search: string (optional) - Search in notes, category name, or amount
 * - all: string ('true', optional) - If 'true', returns all transactions without pagination (Story 8.1)
 * - limit: number (optional, default: 100) - Number of transactions to return (ignored if all=true)
 * - offset: number (optional, default: 0) - Number of transactions to skip (ignored if all=true)
 *
 * Returns:
 * - 200: Success with transactions array
 * - 401: Unauthorized (no session)
 * - 500: Server error
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Check authentication
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(flatErrorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    // Parse query parameters
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');
    const categoryId = searchParams.get('category');
    const typeFilter = searchParams.get('type') as 'income' | 'expense' | null;
    const currencyFilter = searchParams.get('currency'); // Story 10-6: currency filter
    const searchQuery = searchParams.get('search');
    const all = searchParams.get('all') === 'true'; // Story 8.1: Export all transactions
    const limit = parseInt(searchParams.get('limit') || '100', 10);
    const offset = parseInt(searchParams.get('offset') || '0', 10);

    // Build Supabase query with server-side filtering
    let query = supabase
      .from('transactions')
      .select(
        `
        id,
        category_id,
        amount,
        type,
        date,
        notes,
        currency,
        exchange_rate,
        base_amount,
        base_currency,
        base_rate,
        allowance_id,
        created_at,
        updated_at,
        category:categories(id, name, system_key, user_id, color, type)
      `,
        { count: 'exact' }
      )
      .eq('user_id', user.id);

    // Apply date range filters
    if (startDate) {
      query = query.gte('date', startDate);
    }
    if (endDate) {
      query = query.lte('date', endDate);
    }

    // Apply category filter
    if (categoryId === NO_CATEGORY_ID) {
      query = query.is(JOINED_CATEGORY, null);
    } else if (categoryId) {
      query = query.eq('category_id', categoryId);
    }

    // Apply type filter
    if (typeFilter && ['income', 'expense'].includes(typeFilter)) {
      query = query.eq('type', typeFilter);
    }

    // Story 10-6: Apply currency filter (AC-10.6.7)
    if (currencyFilter && /^[A-Z]{3}$/.test(currencyFilter)) {
      query = query.eq('currency', currencyFilter);
    }

    // Apply search filter (notes, amount or category name)
    if (searchQuery) {
      const sanitized = sanitizeSearchQuery(searchQuery);
      if (sanitized) {
        // Search in notes field (case-insensitive) and by exact amount.
        //
        // parseDecimalInput, not parseFloat. This is a SEARCH query rather than a
        // stored amount, and it was included in the comma fix deliberately
        // because both of parseFloat's failures are user-visible here: searching
        // "12,50" on a bg-locale keypad filtered on amount 12 and returned the
        // wrong rows, and "12abc" parsed to 12 and built a nonsensical exact-
        // amount filter. `null` means "not an amount", which is the right answer
        // for text.
        const numericAmount = parseDecimalInput(searchQuery);
        const amountFilter = numericAmount !== null ? `,amount.eq.${numericAmount}` : '';
        // PostgREST cannot search the joined name, so the matching categories are
        // looked up first: by the stored name, and by the name this person sees.
        const locale = localeFromCookieHeader(request.headers.get('cookie')) ?? DEFAULT_LOCALE;
        const { data: visible, error: categoriesError } = await supabase
          .from('categories')
          .select('id, name, system_key');
        if (categoriesError) {
          // "No matches" would be a wrong answer, not a smaller one.
          logger.error('Transactions', 'Error searching categories:', categoriesError);
          return NextResponse.json(
            flatErrorBody('INTERNAL_ERROR', 'Failed to fetch transactions'),
            { status: 500 }
          );
        }
        const wanted = searchQuery.trim().toLocaleLowerCase(locale);
        const ids = (visible ?? [])
          .filter((category) =>
            [storedName(category.name), categoryName(category, locale)].some((name) =>
              name.toLocaleLowerCase(locale).includes(wanted)
            )
          )
          .map((category) => category.id);
        const categoryFilter = ids.length > 0 ? `,category_id.in.(${ids.join(',')})` : '';
        // "No category" is what the person sees for the others, so it finds them.
        const noCategoryFilter = categoryName(null, locale)
          .toLocaleLowerCase(locale)
          .includes(wanted)
          ? `,${JOINED_CATEGORY}.is.null`
          : '';
        query = query.or(
          `notes.ilike.%${sanitized}%${amountFilter}${categoryFilter}${noCategoryFilter}`
        );
      }
    }

    // Newest first. The id makes the order complete: rows that tie on both dates could
    // otherwise be skipped or repeated between two pages.
    query = query
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id');

    const {
      data: firstPage,
      error: firstError,
      count,
    } = await query.range(all ? 0 : offset, (all ? EXPORT_PAGE : offset + limit) - 1);
    const transactions = firstPage ?? [];
    let fetchError = firstError;

    // all=true (Story 8.1, the exports): the database API answers with at most
    // max_rows rows (1000) and does not say that there are more, so "all" is read in
    // pages until the count is reached. A failed page is an error, never a short file.
    while (all && !fetchError && transactions.length < (count ?? 0)) {
      const page = await query.range(transactions.length, transactions.length + EXPORT_PAGE - 1);
      fetchError = page.error;
      if (!page.data?.length) break; // rows were deleted meanwhile
      transactions.push(...page.data);
    }

    if (fetchError) {
      logger.error('Transactions', 'Error fetching transactions:', fetchError);
      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to fetch transactions'), {
        status: 500,
      });
    }

    return NextResponse.json({
      // isOwn instead of the owner's id: it tells two equal names apart (categoryName).
      data: transactions.map((transaction) => {
        if (!transaction.category) return transaction;
        const { user_id, ...category } = transaction.category;
        return { ...transaction, category: { ...category, isOwn: user_id === user.id } };
      }),
      count: count || 0,
      limit,
      offset,
    });
  } catch (error) {
    logger.error('Transactions', 'Unexpected error in GET /api/transactions:', error);
    return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Internal server error'), {
      status: 500,
    });
  }
}

/**
 * POST /api/transactions
 * Creates a new transaction
 *
 * Request body: CreateTransactionRequest
 *
 * Returns:
 * - 201: Success with created transaction
 * - 400: Bad request (validation error)
 * - 401: Unauthorized (no session)
 * - 500: Server error
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Check authentication
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(flatErrorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    // Parse request body
    const body: CreateTransactionRequest = await request.json();

    // Validate required fields. `!body.amount` also catches null, which the
    // client's `parseDecimalInput` can in principle return — it cannot in
    // practice, because the form's zod refine uses the same function and so
    // agrees with it, but JSON.stringify accepts null silently and TypeScript
    // does not object, so the guard is here rather than assumed.
    if (!body.amount || body.amount <= 0) {
      return NextResponse.json(
        flatErrorBody('AMOUNT_NOT_POSITIVE', 'Amount must be a positive number'),
        { status: 400 }
      );
    }

    // THE 2-DECIMAL LIMIT, WHICH THIS FILE'S OWN DOC COMMENT CLAIMED AND NOTHING
    // ENFORCED. It lived only in the entry modal's zod refine — and that refine
    // split on '.' alone, so it did not apply to comma input at all. For a
    // bg-locale keypad the rule was absent on both sides.
    //
    // It was unreachable before: `parseFloat("12,505")` truncated to 12 long
    // before any decimal rule could matter. Fixing the parse is what made this
    // live, which is the same shape as the refine itself.
    //
    // The database does not catch it either — `amount DECIMAL(12, 2)` ROUNDS to
    // two places rather than rejecting, so 12.505 is stored as a different
    // number than the caller sent, with no error.
    // A toFixed(2) ROUND TRIP, not `amount * 100 === Math.round(amount * 100)`.
    // That multiplication is itself a float trap and the first version of this
    // guard had it: 0.07 * 100 is 7.000000000000001 and 19.99 * 100 is
    // 1998.9999999999998, so it rejected ordinary amounts. An absolute epsilon
    // fails too, at magnitude — 1234567.89 * 100 is 123456788.99999999, off by
    // more than any epsilon small enough to catch 12.505.
    //
    // Verified against 12.5, 0.07, 0.29, 19.99, 8.11, 1234567.89, 1000 and 12
    // (all accepted) and 1.005, 12.505, 1e-7 (all rejected).
    if (Number(body.amount.toFixed(2)) !== body.amount) {
      return NextResponse.json(
        flatErrorBody('AMOUNT_TOO_PRECISE', 'Amount can have maximum 2 decimal places'),
        { status: 400 }
      );
    }

    if (!body.type || !['income', 'expense'].includes(body.type)) {
      return NextResponse.json(
        flatErrorBody('INVALID_INPUT', 'Type must be either "income" or "expense"'),
        { status: 400 }
      );
    }

    if (!body.category_id) {
      return NextResponse.json(flatErrorBody('CATEGORY_REQUIRED', 'Category is required'), {
        status: 400,
      });
    }

    if (!body.date) {
      return NextResponse.json(flatErrorBody('DATE_REQUIRED', 'Date is required'), { status: 400 });
    }

    // Validate date is not in the future
    const transactionDate = new Date(body.date);
    const today = new Date();
    today.setHours(23, 59, 59, 999); // End of today

    if (transactionDate > today) {
      return NextResponse.json(flatErrorBody('DATE_IN_FUTURE', 'Date cannot be in the future'), {
        status: 400,
      });
    }

    // Validate notes length if provided
    if (body.notes && body.notes.length > 100) {
      return NextResponse.json(
        flatErrorBody('INVALID_INPUT', 'Notes must be 100 characters or less'),
        { status: 400 }
      );
    }

    // Verify category is usable by the caller. RLS scopes to own personal categories
    // OR shared categories in the caller's household (Story 13.5), so no user_id filter.
    const { data: category, error: categoryError } = await supabase
      .from('categories')
      .select('id, name, system_key, color, type, household_id')
      .eq('id', body.category_id)
      .single();

    if (categoryError || !category) {
      return NextResponse.json(
        flatErrorBody('CATEGORY_NOT_FOUND', 'Invalid category or category does not exist'),
        { status: 400 }
      );
    }

    // Validate category type matches transaction type
    if (category.type !== body.type) {
      return NextResponse.json(
        flatErrorBody(
          'CATEGORY_TYPE_MISMATCH',
          `Category "${categoryName(category, ENGLISH_SERVER_COPY)}" is for ${category.type} transactions, but you're creating a ${body.type} transaction`
        ),
        { status: 400 }
      );
    }

    // Story 10-6: Validate currency if provided
    const currency = isSelectableCurrency(body.currency) ? body.currency : DEFAULT_CURRENCY;

    // Story 13.6: a transaction can be tagged to the caller's personal allowance (private).
    // Such a transaction must NOT be in a shared category, and is forced personal
    // (household_id NULL) so it stays owner-only and out of shared totals.
    let allowanceId: string | null = null;
    if (body.allowance_id) {
      // An allowance tracks personal *spending* — only expenses can be tagged.
      if (body.type !== 'expense') {
        return NextResponse.json(
          flatErrorBody(
            'ALLOWANCE_NOT_ALLOWED',
            'Only expenses can be tagged to a personal allowance'
          ),
          { status: 400 }
        );
      }
      if (category.household_id) {
        return NextResponse.json(
          flatErrorBody(
            'ALLOWANCE_NOT_ALLOWED',
            'Allowance spending cannot be tagged to a shared category'
          ),
          { status: 400 }
        );
      }
      // The caller's own (RLS), and the one of the household they are in now: one left behind in
      // a former household takes no new spending.
      const allowance = await getAllowance(user.id);
      if (allowance?.id !== body.allowance_id) {
        return NextResponse.json(flatErrorBody('ALLOWANCE_NOT_ALLOWED', 'Invalid allowance'), {
          status: 400,
        });
      }
      allowanceId = allowance?.id ?? null;
    }

    // Create transaction
    const { data: transaction, error: insertError } = await supabase
      .from('transactions')
      .insert({
        user_id: user.id,
        amount: body.amount,
        type: body.type,
        category_id: body.category_id,
        date: body.date,
        notes: body.notes || null,
        currency,
        // No rate from the browser, ever (Niki, 2026-12-17). The database fills
        // the conversion columns; convertAfterWrite below asks the ECB.
        // Story 13.5: shared-category transactions inherit household_id (server-derived,
        // never from the client) so household members can see them; null for personal.
        // Story 13.6: allowance spending is always personal (household_id NULL) so it
        // remains owner-only and excluded from shared totals.
        household_id: allowanceId ? null : (category.household_id ?? null),
        allowance_id: allowanceId,
      })
      .select(
        `
        id,
        amount,
        type,
        date,
        notes,
        currency,
        exchange_rate,
        allowance_id,
        created_at,
        updated_at,
        category:categories(id, name, system_key, color, type)
      `
      )
      .single();

    if (insertError) {
      logger.error('Transactions', 'Error creating transaction:', insertError);
      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to create transaction'), {
        status: 500,
      });
    }

    // Automatic insight generation (Story 6.5 AC1). Runs AFTER the response, via
    // next/server's `after()`, which keeps the function alive for the work
    // instead of freezing it underneath.
    //
    // THIS WAS A BARE FIRE-AND-FORGET AND IT NEVER WORKED IN PRODUCTION. The
    // promise was created and not awaited, so on Vercel the function froze once
    // the response was sent and the generation was usually dropped. Measured
    // 2026-09-17: the 10-transaction threshold was crossed at 18:27 the previous
    // evening and again at 05:54 that morning, and the run marker never moved —
    // two opportunities, neither completed. The user saw an empty insights page
    // and had to press Generate.
    //
    // The redundant paths hid it: the pre-hp-8 cold start regenerated on nearly
    // every transaction, so nobody noticed the intended path never finished.
    //
    // This lesson was ALREADY in the repo — the push path learned it (see
    // pushService: await best-effort work on Vercel) and this path never got it.
    // `after()` is the framework's answer and costs the user nothing: the
    // response is already sent, so a generation never lands on the critical path.
    after(async () => {
      try {
        await checkAndTriggerForTransactionCount(user.id);
      } catch (error) {
        logger.error('Transactions', 'Failed to check insight trigger:', error);
      }
    });

    // Story 15.1: Record logging activity for the streak — ALL transaction types
    // (income counts as logging), non-fatal enrichment per the degradation policy
    // (docs/api-conventions.md#degradation-policy). The streak counts the USER's
    // calendar day: trust the client's log_day when it's a valid date within
    // ±1 day of the server day (clock-skew/timezone window, anti-farming clamp);
    // otherwise fall back to the server day. Started BEFORE the nudge await so
    // both enrichments run concurrently (no extra serial round-trips).
    const logDay = resolveLogDay(body.log_day, new Date());
    const streakPromise = recordLogActivity(user.id, logDay).catch((err) => {
      logger.warn('Transactions', 'Streak recording failed (non-fatal):', err);
      return null;
    });

    // Story 15.7: progressive-disclosure usage tracking — +1 transaction and
    // (on a new calendar day) +1 day_active. Non-fatal enrichment; reuses the
    // SAME resolved day key as the streak. Does NOT ride the response envelope
    // (state is read via GET /api/feature-disclosure). Concurrent with the
    // streak/achievement enrichment; awaited before the return so Vercel does
    // not freeze the function mid-write (15-5 fire-and-forget lesson).
    const featureActivityPromise = recordFeatureActivity(user.id, logDay).catch((err) => {
      logger.warn('Transactions', 'Feature activity recording failed (non-fatal):', err);
    });

    // Story 15.3: achievement prereqs (unlocked keys + tx count) don't depend
    // on streak state — fetch them concurrently with streak + nudge. The catch
    // attaches HERE so a rejection during the awaits above can't surface as an
    // unhandled rejection (null = evaluation skipped, non-fatal).
    const achievementPrereqsPromise = fetchAchievementPrereqs(supabase, user.id).catch((err) => {
      logger.warn('Transactions', 'Achievement prereq fetch failed (non-fatal):', err);
      return null;
    });

    // Story 15.4: LATEST comeback challenge (any status) — concurrent,
    // non-fatal. Any-status so a completed challenge can repair a lost
    // Phoenix award (15-4 review: the only non-self-healing badge otherwise).
    const comebackChallengePromise = getLatestChallenge(user.id).catch((err) => {
      logger.warn('Transactions', 'Comeback challenge fetch failed (non-fatal):', err);
      return null;
    });

    // Story 12.3: Evaluate nudge for expense transactions only
    let nudgePayload = null;
    let nudgePushPromise: Promise<unknown> = Promise.resolve();
    if (body.type === 'expense') {
      nudgePayload = await evaluateNudgeForTransaction(
        supabase,
        user.id,
        body.category_id,
        category
      ).catch((err) => {
        logger.warn('Transactions', 'Nudge evaluation failed (non-fatal):', err);
        return null;
      });

      // Started here, awaited before the response: Vercel may freeze a promise
      // still in flight once the response is sent. The central gate owns the
      // preference and quiet-hour checks (AC5) and never throws.
      if (nudgePayload) {
        nudgePushPromise = dispatchCategorizedPush(user.id, 'nudges', {
          type: 'nudge',
          message: { event: 'nudge', nudge: nudgePayload },
          data: { url: '/dashboard' },
        });
      }
    }

    // A kept subscription's newer charge from the same merchant counts it again at once (Niki,
    // 2026-12-25). Best-effort and awaited (Vercel can freeze a promise left in flight); the
    // nightly detection run moves it too if this fails.
    if (body.type === 'expense' && body.notes) {
      await moveKeptLastCharge(supabase, user.id, body.notes, body.date).catch((err) => {
        logger.warn('Transactions', '[SUBS_KEPT] kept last charge not moved (non-fatal):', err);
      });
    }

    const streakResult = await streakPromise;

    // Story 15.3: achievement evaluation — non-fatal enrichment. Signals in
    // hand: all-time tx count (cheap index-only count) + the just-advanced
    // streak. Score/goal/budget achievements are evaluated by the score GET
    // (which already has those inputs). Failures → warn + [] (degradation policy).
    // Story 15.4: comeback lifecycle — all non-fatal per the degradation policy.
    const latestChallenge = await comebackChallengePromise;

    // Create-on-log (15-4 review MED): when the returning user's FIRST action
    // is a log (quick-add on any page), recordLogActivity has just destroyed
    // the stale row — but it handed us the PRE-advance snapshot. Anchor the
    // window at this transaction's created_at so this log counts toward the 3.
    let challengeForCompletion = latestChallenge?.status === 'active' ? latestChallenge : null;
    if (
      !challengeForCompletion &&
      streakResult?.previous &&
      isEligibleForChallenge(streakResult.previous, latestChallenge, localDayKey(new Date()))
    ) {
      challengeForCompletion = await createChallenge(
        user.id,
        streakResult.previous.current_streak,
        (transaction as { created_at?: string }).created_at
      ).catch((err) => {
        logger.warn('Transactions', 'Comeback creation failed (non-fatal):', err);
        return null;
      });
    }

    // Completion: restore-first inside the service (a restore failure leaves
    // the challenge active and the next POST retries — never consumed-no-reward)
    const comeback = await completeChallengeIfEarned(
      user.id,
      challengeForCompletion,
      streakResult?.state.current_streak ?? 0
    ).catch((err) => {
      logger.warn('Transactions', 'Comeback completion failed (non-fatal):', err);
      return null;
    });

    // Phoenix signal: this completion OR a previously-completed challenge
    // whose award was lost to a transient failure (alreadyUnlocked filters
    // re-reports — the badge self-heals like every other achievement)
    const comebackCompleted =
      comeback?.completed === true || latestChallenge?.status === 'completed';

    const achievements = await achievementPrereqsPromise
      .then((prereqs) =>
        prereqs
          ? evaluateTransactionAchievements(
              prereqs,
              user.id,
              streakResult?.state ?? null,
              comebackCompleted
            )
          : ([] as AchievementKey[])
      )
      .catch((err) => {
        logger.warn('Transactions', 'Achievement evaluation failed (non-fatal):', err);
        return [] as AchievementKey[];
      });

    // Ensure the disclosure write completes before the function may freeze
    await featureActivityPromise;
    await nudgePushPromise;

    // Convert this person's pending rows, this one included, at the entry day's
    // ECB rate. If no rate is available the row stays pending and the screen
    // says so (T5); it converts on the next write or the daily job.
    const conversion = await convertAfterWrite(user.id, transaction.id);

    return NextResponse.json(
      {
        data: { ...transaction, conversion_status: conversion },
        nudge: nudgePayload,
        streak: streakResult?.state ?? null,
        achievements,
        comeback,
      },
      { status: 201 }
    );
  } catch (error) {
    logger.error('Transactions', 'Unexpected error in POST /api/transactions:', error);
    return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Internal server error'), {
      status: 500,
    });
  }
}

// ============================================================================
// NUDGE HELPERS — Story 12.3
// ============================================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import type { NudgePayload } from '@/types/database.types';
import { fixedWindowMonthlyAverage, AVERAGE_WINDOW_MONTHS } from '@/lib/ai/spendingAnalysis';
import { resolveBudget } from '@/lib/ai/budgetResolver';
import { localDayKey, isValidDayKey } from '@/lib/ai/streakEngine';
import { recordLogActivity } from '@/lib/services/streakService';
import { recordFeatureActivity } from '@/lib/services/featureStateService';
import { evaluateAchievements } from '@/lib/ai/achievementEngine';
import { ACHIEVEMENTS } from '@/lib/ai/achievementCatalog';
import { getUnlocked, unlockAchievements } from '@/lib/services/achievementService';
import { isEligibleForChallenge } from '@/lib/ai/comebackEngine';
import {
  completeChallengeIfEarned,
  createChallenge,
  getLatestChallenge,
} from '@/lib/services/comebackService';
import type { AchievementKey, StreakState } from '@/types/database.types';
import { parseDecimalInput } from '@/lib/utils/parseDecimalInput';
import { flatErrorBody } from '@/lib/errors/errorCodes';

/**
 * Story 15.3: fetches the achievement-evaluation prerequisites (unlocked keys
 * + all-time tx count). Started CONCURRENTLY with the streak promise — neither
 * fetch depends on streak state (15-3 review: was a needless serial hop).
 */
async function fetchAchievementPrereqs(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
): Promise<{ alreadyUnlocked: Set<string>; transactionCount: number | undefined }> {
  const [unlocked, countResult] = await Promise.all([
    getUnlocked(userId),
    supabase.from('transactions').select('*', { count: 'exact', head: true }).eq('user_id', userId),
  ]);

  // Count unavailable → skip count conditions (unknowable ≠ 0), keep streak ones
  const transactionCount =
    countResult.error || countResult.count == null ? undefined : countResult.count;

  return {
    alreadyUnlocked: new Set(unlocked.map((a) => a.achievement_key)),
    transactionCount,
  };
}

/**
 * Story 15.3: evaluates transaction-side achievements (counts + streaks) and
 * persists new unlocks idempotently. Returns only what was ACTUALLY inserted
 * (a concurrent evaluator losing the race reports nothing). Caller treats
 * this as non-fatal enrichment.
 */
async function evaluateTransactionAchievements(
  prereqs: { alreadyUnlocked: Set<string>; transactionCount: number | undefined },
  userId: string,
  streak: StreakState | null,
  comebackCompleted?: boolean
): Promise<AchievementKey[]> {
  // All badges earned → nothing left to evaluate, ever
  if (prereqs.alreadyUnlocked.size >= ACHIEVEMENTS.length) return [];

  const earned = evaluateAchievements({
    transactionCount: prereqs.transactionCount,
    streak,
    comebackCompleted,
    alreadyUnlocked: prereqs.alreadyUnlocked,
  });
  if (earned.length === 0) return [];
  const inserted = await unlockAchievements(userId, earned);
  return inserted.map((a) => a.achievement_key);
}

/**
 * Story 15.1: pick the streak log day. The client's local calendar day wins
 * when it's a real date within ±1 day of the server day (timezone/clock-skew
 * window; the clamp prevents backdated streak farming); else the server day.
 */
function resolveLogDay(clientDay: string | undefined, now: Date): string {
  const serverDay = localDayKey(now);
  if (!clientDay || !isValidDayKey(clientDay)) return serverDay;
  const toUtcMs = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y!, m! - 1, d!);
  };
  const dayDiff = Math.abs(toUtcMs(clientDay) - toUtcMs(serverDay)) / 86_400_000;
  return dayDiff <= 1 ? clientDay : serverDay;
}

/**
 * Computes the nudge context for a single category after a new expense.
 * Fetches current-month total + 3-month historical average + any explicit
 * budget from the DB, then resolves the baseline via budgetResolver (ADR-025).
 */
async function evaluateNudgeForTransaction(
  supabase: SupabaseClient,
  userId: string,
  categoryId: string,
  category: Pick<Category, 'name' | 'system_key'>
): Promise<NudgePayload | null> {
  const now = new Date();
  const currentMonthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const d3m = new Date(now.getFullYear(), now.getMonth() - AVERAGE_WINDOW_MONTHS, 1);
  const threeMonthsAgo = `${d3m.getFullYear()}-${String(d3m.getMonth() + 1).padStart(2, '0')}-01`;

  // Resolve the user's display currency so nudge messages format amounts correctly.
  const { data: profile } = await supabase
    .from('user_profiles')
    .select('preferences')
    .eq('id', userId)
    .maybeSingle();
  const prefs = (profile?.preferences ?? {}) as { currency_format?: unknown };
  const currency =
    typeof prefs.currency_format === 'string' ? prefs.currency_format : DEFAULT_CURRENCY;

  const [currentResult, historicalResult, goalResult, budgetResult] = await Promise.all([
    supabase
      .from('transactions')
      .select('category_id, base_amount')
      .eq('user_id', userId)
      .eq('category_id', categoryId)
      .eq('type', 'expense')
      .gte('date', currentMonthStart),

    supabase
      .from('transactions')
      .select('category_id, base_amount, date')
      .eq('user_id', userId)
      .eq('category_id', categoryId)
      .eq('type', 'expense')
      .gte('date', threeMonthsAgo)
      .lt('date', currentMonthStart),

    supabase
      .from('goals')
      .select('name')
      .eq('user_id', userId)
      .not('deadline', 'is', null)
      .order('deadline', { ascending: true })
      .limit(1),

    // ADR-025: explicit personal budget for this category, if any
    supabase
      .from('category_budgets')
      .select('limit_amount')
      .eq('user_id', userId)
      .eq('category_id', categoryId)
      .eq('period', 'monthly')
      .is('household_id', null)
      .maybeSingle(),
  ]);

  if (currentResult.error || historicalResult.error) return null;

  // Current month total (the new transaction is already inserted)
  // In the base currency, like the limit it is compared with.
  const currentMonthTotal = convertedRows(currentResult.data ?? []).reduce(
    (sum, t) => sum + t.base_amount,
    0
  );

  // Historical avg: group by YYYY-MM, fixed window — see fixedWindowMonthlyAverage
  const monthMap = new Map<string, number>();
  for (const tx of knownHistory(historicalResult.data ?? [])) {
    const key = tx.date.substring(0, 7);
    monthMap.set(key, (monthMap.get(key) ?? 0) + tx.base_amount);
  }
  const historicalAvg = fixedWindowMonthlyAverage(Array.from(monthMap.values()));

  // ADR-025: baseline = explicit budget when set, else the historical average.
  // budgetResult errors are ignored (proxy fallback keeps nudges working).
  const explicitLimit = budgetResult.error ? null : (budgetResult.data?.limit_amount ?? null);
  const resolved = resolveBudget({ explicitLimit, threeMonthAverage: historicalAvg });

  const affectedGoalName = goalResult.data?.[0]?.name ?? null;

  return evaluateNudge({
    userId,
    categoryId,
    categoryName: category.name,
    categoryKey: category.system_key,
    currentMonthTotal,
    historicalAvg: resolved.amount,
    budgetSource: resolved.source,
    affectedGoalName,
    currency,
    isRegularBill: regularBillCategories(historicalResult.data ?? [], now).has(categoryId),
    pendingCount: (currentResult.data ?? []).filter((t) => t.base_amount === null).length,
  });
}
