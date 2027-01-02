/**
 * Transaction Detail API Routes
 * Story 3.3: Edit and Delete Transactions
 *
 * Provides PUT and DELETE endpoints for individual transactions
 *
 * PUT /api/transactions/[id]
 * - Updates an existing transaction
 * - Validates user ownership via RLS
 * - Returns updated transaction with category details
 *
 * DELETE /api/transactions/[id]
 * - Deletes an existing transaction
 * - Validates user ownership via RLS
 * - Returns success response
 */

import { createClient, createServiceRoleClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { categoryName } from '@/lib/categories/categoryName';
import { ENGLISH_SERVER_COPY } from '@/i18n/config';
import { logger } from '@/lib/utils/logger';
import { flatErrorBody } from '@/lib/errors/errorCodes';
import { isSelectableCurrency } from '@/lib/config/currencies';
import { convertAfterWrite } from '@/lib/services/transactionConversion';
import { moveKeptLastCharge } from '@/lib/services/subscriptionService';

/** What both handlers answer. The category is null when the person cannot read it. */
const ANSWERED_COLUMNS =
  'id, amount, type, date, notes, currency, exchange_rate, created_at, updated_at, category:categories(id, name, system_key, color, type)';

/** Postgres: the new row breaks a row-level security policy. */
const REFUSED_BY_POLICY = '42501';

// Type definitions
interface UpdateTransactionRequest {
  amount?: number;
  type?: 'income' | 'expense';
  category_id?: string;
  date?: string;
  notes?: string;
  currency?: string; // Story 10-6
  exchange_rate?: number | null; // Story 10-6
}

/**
 * PUT /api/transactions/[id]
 * Updates an existing transaction
 *
 * Path params:
 * - id: string (UUID) - Transaction ID to update
 *
 * Request body: UpdateTransactionRequest (partial update supported)
 *
 * Returns:
 * - 200: Success with updated transaction
 * - 400: Bad request (validation error)
 * - 401: Unauthorized (no session)
 * - 404: Not found (transaction doesn't exist or doesn't belong to user)
 * - 500: Server error
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const { id } = await params;

    // Check authentication
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(flatErrorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    // Parse request body
    const body: UpdateTransactionRequest = await request.json();

    // Validate at least one field is being updated
    if (!body.amount && !body.type && !body.category_id && !body.date && body.notes === undefined) {
      return NextResponse.json(
        flatErrorBody('INVALID_INPUT', 'At least one field must be provided for update'),
        { status: 400 }
      );
    }

    // Build update object (only include fields that are provided)
    const updateData: Record<string, unknown> = {};

    if (body.amount !== undefined) {
      // `null <= 0` is true in JavaScript, so this also rejects a null amount —
      // which the client's parseDecimalInput can in principle return.
      if (body.amount === null || body.amount <= 0) {
        return NextResponse.json(
          flatErrorBody('AMOUNT_NOT_POSITIVE', 'Amount must be a positive number'),
          { status: 400 }
        );
      }
      // The 2-decimal limit, which nothing enforced on the server. See the POST
      // route for why the guard is a toFixed(2) round trip rather than an
      // `amount * 100` comparison, and why fixing the comma parse is what made
      // this reachable in the first place.
      if (Number(body.amount.toFixed(2)) !== body.amount) {
        return NextResponse.json(
          flatErrorBody('AMOUNT_TOO_PRECISE', 'Amount can have maximum 2 decimal places'),
          { status: 400 }
        );
      }
      updateData.amount = body.amount;
    }

    if (body.type !== undefined) {
      if (!['income', 'expense'].includes(body.type)) {
        return NextResponse.json(
          flatErrorBody('INVALID_INPUT', 'Type must be either "income" or "expense"'),
          { status: 400 }
        );
      }
      updateData.type = body.type;
    }

    if (body.category_id !== undefined) {
      // The form sends every field, changed or not, so compare with what is stored.
      const { data: current, error: currentError } = await supabase
        .from('transactions')
        .select('category_id, type, allowance_id')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (currentError) {
        logger.error('Transactions', 'Error reading transaction:', currentError);
        return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to update transaction'), {
          status: 500,
        });
      }
      if (!current) {
        return NextResponse.json(flatErrorBody('TRANSACTION_NOT_FOUND', 'Transaction not found'), {
          status: 404,
        });
      }

      const moves = body.category_id !== current.category_id;
      const transactionType = body.type ?? current.type;

      if (moves || transactionType !== current.type) {
        // Usable by the caller: their own category OR one shared in their household.
        // RLS decides, as in the create route: a user_id filter here refused members
        // their own transactions in a category somebody else shared.
        const { data: category, error: categoryError } = await supabase
          .from('categories')
          .select('id, name, type, household_id')
          .eq('id', body.category_id)
          .single();

        if (categoryError || !category) {
          return NextResponse.json(
            flatErrorBody('CATEGORY_NOT_FOUND', 'Invalid category or category does not exist'),
            { status: 400 }
          );
        }

        if (category.type !== transactionType) {
          return NextResponse.json(
            flatErrorBody(
              'CATEGORY_TYPE_MISMATCH',
              `Category "${categoryName(category, ENGLISH_SERVER_COPY)}" is for ${category.type} transactions, but you're updating to ${transactionType}`
            ),
            { status: 400 }
          );
        }

        if (moves) {
          // Allowance spending is private, so it never goes into a shared category
          // (Story 13.6; the create route refuses it too).
          if (current.allowance_id && category.household_id) {
            return NextResponse.json(
              flatErrorBody(
                'ALLOWANCE_NOT_ALLOWED',
                'Allowance spending cannot be tagged to a shared category'
              ),
              { status: 400 }
            );
          }
          // household_id is what shows a transaction to the household, so it follows
          // the category. Only on a move: a transaction written before its category
          // was shared is private, and editing its note must not reveal it.
          updateData.household_id = category.household_id ?? null;
        }
      }

      updateData.category_id = body.category_id;
    }

    if (body.date !== undefined) {
      // Validate date is not in the future
      const transactionDate = new Date(body.date);
      const today = new Date();
      today.setHours(23, 59, 59, 999);

      if (transactionDate > today) {
        return NextResponse.json(flatErrorBody('DATE_IN_FUTURE', 'Date cannot be in the future'), {
          status: 400,
        });
      }

      updateData.date = body.date;
    }

    if (body.notes !== undefined) {
      if (body.notes && body.notes.length > 100) {
        return NextResponse.json(
          flatErrorBody('INVALID_INPUT', 'Notes must be 100 characters or less'),
          { status: 400 }
        );
      }
      updateData.notes = body.notes || null;
    }

    // Story 10-6: Handle currency update (AC-10.6.8)
    if (body.currency !== undefined) {
      if (!isSelectableCurrency(body.currency)) {
        return NextResponse.json(flatErrorBody('INVALID_INPUT', 'Invalid currency code'), {
          status: 400,
        });
      }
      updateData.currency = body.currency;
    }

    // No rate from the browser, ever (Niki, 2026-12-17). The form sends the
    // currency on every edit, so compare with what is stored: only a NEW currency
    // drops the old rate (convertAfterWrite below asks the ECB for the new one).
    if (body.currency !== undefined) {
      const { data: stored } = await supabase
        .from('transactions')
        .select('currency')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (stored && stored.currency !== body.currency) updateData.exchange_rate = null;
    }

    // Update timestamp
    updateData.updated_at = new Date().toISOString();

    // Update transaction (RLS will enforce user_id match)
    let { data: transaction, error: updateError } = await supabase
      .from('transactions')
      .update(updateData)
      .eq('id', id)
      .eq('user_id', user.id)
      .select(ANSWERED_COLUMNS)
      .single();

    // The person has left the household this expense was shared in. The policy lets nobody
    // write a household's id who is not in it, so it refuses ANY edit of the row, the
    // amount included. The expense is still theirs, and it stays where it was: dropping its
    // household_id would take it out of the household's history. So the server writes it,
    // only as the owner of the row and only when the edit itself sets no household, and it
    // is read back as the person, who may not see its category.
    if (updateError?.code === REFUSED_BY_POLICY && !('household_id' in updateData)) {
      const { error: serverError } = await createServiceRoleClient()
        .from('transactions')
        .update(updateData)
        .eq('id', id)
        .eq('user_id', user.id);
      ({ data: transaction, error: updateError } = serverError
        ? { data: null, error: serverError }
        : await supabase
            .from('transactions')
            .select(ANSWERED_COLUMNS)
            .eq('id', id)
            .eq('user_id', user.id)
            .single());
    }

    if (updateError || !transaction) {
      logger.error('Transactions', 'Error updating transaction:', updateError);

      // Check if transaction doesn't exist or doesn't belong to user
      const { data: checkExists } = await supabase
        .from('transactions')
        .select('id')
        .eq('id', id)
        .single();

      if (!checkExists) {
        return NextResponse.json(flatErrorBody('TRANSACTION_NOT_FOUND', 'Transaction not found'), {
          status: 404,
        });
      }

      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to update transaction'), {
        status: 500,
      });
    }

    // An edit can make a charge newer, or give it the merchant: a kept subscription of that
    // merchant counts again at once, as after a new expense (Niki, 2026-12-25). Best-effort:
    // the nightly run moves it too.
    if (transaction.type === 'expense' && transaction.notes) {
      await moveKeptLastCharge(supabase, user.id, transaction.notes, transaction.date).catch(
        (failure: unknown) => {
          logger.warn(
            'Transactions',
            '[SUBS_KEPT] kept last charge not moved (non-fatal):',
            failure
          );
        }
      );
    }

    // An edited currency leaves the row pending until it has an ECB rate.
    const conversion = await convertAfterWrite(user.id, transaction.id);
    return NextResponse.json(
      { data: { ...transaction, conversion_status: conversion } },
      { status: 200 }
    );
  } catch (error) {
    logger.error('Transactions', 'Unexpected error in PUT /api/transactions/[id]:', error);
    return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Internal server error'), {
      status: 500,
    });
  }
}

/**
 * DELETE /api/transactions/[id]
 * Deletes an existing transaction
 *
 * Path params:
 * - id: string (UUID) - Transaction ID to delete
 *
 * Returns:
 * - 200: Success with deleted transaction data
 * - 401: Unauthorized (no session)
 * - 404: Not found (transaction doesn't exist or doesn't belong to user)
 * - 500: Server error
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createClient();
    const { id } = await params;

    // Check authentication
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(flatErrorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    // Fetch transaction before deleting (for response data)
    const { data: transaction, error: fetchError } = await supabase
      .from('transactions')
      .select(ANSWERED_COLUMNS)
      .eq('id', id)
      .eq('user_id', user.id)
      .single();

    if (fetchError || !transaction) {
      return NextResponse.json(flatErrorBody('TRANSACTION_NOT_FOUND', 'Transaction not found'), {
        status: 404,
      });
    }

    // Delete transaction (RLS will enforce user_id match)
    const { error: deleteError } = await supabase
      .from('transactions')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (deleteError) {
      logger.error('Transactions', 'Error deleting transaction:', deleteError);
      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to delete transaction'), {
        status: 500,
      });
    }

    return NextResponse.json(
      {
        data: transaction,
        message: 'Transaction deleted successfully',
      },
      { status: 200 }
    );
  } catch (error) {
    logger.error('Transactions', 'Unexpected error in DELETE /api/transactions/[id]:', error);
    return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Internal server error'), {
      status: 500,
    });
  }
}
