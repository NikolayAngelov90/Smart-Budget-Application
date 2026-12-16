/**
 * API Route: Category Operations (Update and Delete)
 * Story 4.3: Edit and Delete Custom Categories
 *
 * PUT /api/categories/:id - Update custom category (name and/or color)
 * DELETE /api/categories/:id - Delete custom category
 *
 * Security:
 * - Authentication required (Supabase session)
 * - Row Level Security enforced
 * - Predefined categories cannot be modified or deleted
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient, createServiceRoleClient } from '@/lib/supabase/server';
import { getCurrentHousehold } from '@/lib/services/householdService';
import { z } from 'zod';
import { nameProblemOf, nameSchema } from '@/lib/validation/names';
import { logger } from '@/lib/utils/logger';
import { flatErrorBody } from '@/lib/errors/errorCodes';
import { asStoredName, storedName } from '@/lib/categories/categoryName';
import { invalidJsonResponse, readJsonBody } from '@/lib/http/readJsonBody';

// Validation schema for update
const updateCategorySchema = z.object({
  // The shared name rule (spec-cyrillic-names): any script, normalised.
  name: nameSchema('category').optional(),
  color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid color format')
    .optional(),
  // Story 13.4: per-category transparency (owner-only — enforced below)
  visibility_level: z.enum(['shared', 'category_only', 'private']).optional(),
});

/**
 * PUT /api/categories/:id
 * Update custom category (name and/or color only)
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const { id } = await params;

    // Authentication check
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json(flatErrorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    // Validate request body
    const body = await request.json();
    const validation = updateCategorySchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        flatErrorBody('INVALID_INPUT', 'Validation error', {
          details: validation.error.flatten().fieldErrors,
          // The name rule's code (spec-cyrillic-names), when the name is what failed.
          problem: nameProblemOf(validation.error),
        }),
        { status: 400 }
      );
    }

    const { name, color, visibility_level } = validation.data;

    // Story 13.5: RLS scopes visibility (own personal OR a shared category in the
    // caller's household). No explicit user_id filter so members can manage shared ones.
    const { data: existingCategory, error: fetchError } = await supabase
      .from('categories')
      .select('id, name, is_predefined, type, user_id, household_id')
      .eq('id', id)
      .single();

    if (fetchError || !existingCategory) {
      return NextResponse.json(flatErrorBody('CATEGORY_NOT_FOUND', 'Category not found'), {
        status: 404,
      });
    }

    // Prevent modification of predefined categories
    if (existingCategory.is_predefined) {
      return NextResponse.json(
        flatErrorBody('CATEGORY_PREDEFINED', 'Cannot modify predefined categories'),
        { status: 403 }
      );
    }

    // Story 13.4: visibility is the owner's privacy control — only the category creator
    // may change it (members can rename/recolor shared categories, but not re-share them).
    if (visibility_level !== undefined && existingCategory.user_id !== user.id) {
      return NextResponse.json(
        flatErrorBody('CATEGORY_OWNER_ONLY', 'Only the category owner can change its visibility'),
        { status: 403 }
      );
    }

    // DW-5 #4: renaming a SHARED category relabels every member's spending
    // history, so it is an admin action. The original AC said "manageable by
    // all", which predates household roles. A non-admin owner is not stuck:
    // visibility is still theirs, so they can un-share it and then rename it
    // freely as a personal category.
    if (existingCategory.household_id && name !== undefined) {
      const household = await getCurrentHousehold(user.id);
      if (household?.role !== 'admin') {
        return NextResponse.json(
          flatErrorBody(
            'CATEGORY_ADMIN_ONLY',
            'Only a household admin can rename a shared category'
          ),
          { status: 403 }
        );
      }
    }

    // Check for duplicate name (if name is being updated)
    if (name && name !== storedName(existingCategory.name)) {
      const { data: duplicate } = await supabase
        .from('categories')
        .select('id')
        .eq('user_id', user.id)
        .eq('name', asStoredName(name))
        .eq('type', existingCategory.type)
        .neq('id', id)
        .maybeSingle();

      if (duplicate) {
        return NextResponse.json(
          flatErrorBody('CATEGORY_NAME_TAKEN', 'Category name already exists for this type'),
          { status: 409 }
        );
      }
    }

    // Build update object (only include fields that are provided)
    const updates: {
      name?: string;
      color?: string;
      visibility_level?: 'shared' | 'category_only' | 'private';
    } = {};
    if (name !== undefined) updates.name = name;
    if (color !== undefined) updates.color = color;
    if (visibility_level !== undefined) updates.visibility_level = visibility_level;

    // Update category
    const { data: updatedCategory, error: updateError } = await supabase
      .from('categories')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (updateError) {
      logger.error('Categories', 'Error updating category:', updateError);
      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to update category'), {
        status: 500,
      });
    }

    return NextResponse.json({ data: updatedCategory }, { status: 200 });
  } catch (error) {
    logger.error('Categories', 'Unexpected error in PUT /api/categories/:id:', error);
    return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Internal server error'), {
      status: 500,
    });
  }
}

/**
 * DELETE /api/categories/:id
 * Delete a custom category.
 *
 * `transactions.category_id` is `NOT NULL` (migration 001), so a category that
 * still has transactions cannot simply be removed — its transactions must be
 * REASSIGNED to another category of the same type first. The client sends the
 * chosen target as `{ reassignTo }`; if the category is in use and no target is
 * given, we answer 409 `{ requiresReassign, transactionCount }` so the UI can
 * prompt for one. (category_budgets + value_categories cascade on delete;
 * wishlist_items are SET NULL.)
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createClient();
    const { id } = await params;

    // Authentication check
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json(flatErrorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
    }

    // Optional reassign target (DELETE may carry a small JSON body).
    // No body at all is fine (a category with no transactions); a body that is not
    // JSON is a 400, not silently "no reassign target".
    const read = await readJsonBody(request, { optional: true });
    if (!read.ok) return invalidJsonResponse('flat');
    const body = read.body as { reassignTo?: unknown } | undefined;
    const reassignTo =
      typeof body?.reassignTo === 'string' && body.reassignTo ? body.reassignTo : null;

    // Story 13.5: RLS scopes visibility (own OR shared-in-household); members can delete shared.
    const { data: category, error: fetchError } = await supabase
      .from('categories')
      .select('id, name, is_predefined, type, household_id')
      .eq('id', id)
      .single();

    if (fetchError || !category) {
      return NextResponse.json(flatErrorBody('CATEGORY_NOT_FOUND', 'Category not found'), {
        status: 404,
      });
    }

    // Prevent deletion of predefined categories
    if (category.is_predefined) {
      return NextResponse.json(
        flatErrorBody('CATEGORY_PREDEFINED', 'Cannot delete predefined categories'),
        { status: 403 }
      );
    }

    // DW-5 #3 + #4: a shared category belongs to the household, so deleting it
    // is an admin action, AND it must not proceed while it still labels another
    // member's transactions.
    //
    // The count below is RLS-scoped to the caller, so it only ever saw the
    // CALLER's rows. For a shared category that made the delete either fail on
    // the FK (transactions.category_id is NOT NULL, ON DELETE RESTRICT) or
    // partially orphan — the caller's rows reassigned, everyone else's left
    // pointing at a row about to disappear. Counting all members' rows requires
    // stepping outside RLS, which is what the service-role client is for.
    if (category.household_id) {
      const household = await getCurrentHousehold(user.id);
      if (household?.role !== 'admin') {
        return NextResponse.json(
          flatErrorBody(
            'CATEGORY_ADMIN_ONLY',
            'Only a household admin can delete a shared category'
          ),
          { status: 403 }
        );
      }

      const service = createServiceRoleClient();
      const { count: othersCount, error: othersError } = await service
        .from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('category_id', id)
        .neq('user_id', user.id);

      if (othersError) {
        logger.error('Categories', 'Error counting other members transactions:', othersError);
        return NextResponse.json(
          flatErrorBody('INTERNAL_ERROR', 'Failed to check shared category usage'),
          { status: 500 }
        );
      }

      if (othersCount && othersCount > 0) {
        // Refuse, and say why. Reassigning another member's transactions on
        // their behalf would silently rewrite their history.
        return NextResponse.json(
          flatErrorBody('CATEGORY_SHARED_IN_USE', 'Shared category is in use by other members', {
            sharedInUse: true,
            otherMemberTransactionCount: othersCount,
          }),
          { status: 409 }
        );
      }
    }

    // Check transaction count
    const { count: transactionCount, error: countError } = await supabase
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', id);

    if (countError) {
      logger.error('Categories', 'Error counting transactions:', countError);
      return NextResponse.json(
        flatErrorBody('INTERNAL_ERROR', 'Failed to check transaction usage'),
        { status: 500 }
      );
    }

    // In use → reassign the transactions to a same-type category before deleting.
    if (transactionCount && transactionCount > 0) {
      if (!reassignTo) {
        return NextResponse.json(
          flatErrorBody('CATEGORY_HAS_TRANSACTIONS', 'Category has transactions', {
            requiresReassign: true,
            transactionCount,
          }),
          { status: 409 }
        );
      }

      if (reassignTo === id) {
        return NextResponse.json(
          flatErrorBody(
            'REASSIGN_TARGET_INVALID',
            'Cannot reassign transactions to the category being deleted'
          ),
          { status: 400 }
        );
      }

      // Validate the target: accessible (RLS-scoped select) and the same type,
      // so income/expense transactions never land on a mismatched category.
      const { data: target, error: targetError } = await supabase
        .from('categories')
        .select('id, type')
        .eq('id', reassignTo)
        .single();

      if (targetError || !target) {
        return NextResponse.json(
          flatErrorBody('REASSIGN_TARGET_INVALID', 'Target category not found'),
          { status: 400 }
        );
      }
      if (target.type !== category.type) {
        return NextResponse.json(
          flatErrorBody('REASSIGN_TARGET_INVALID', 'Target category must be the same type'),
          { status: 400 }
        );
      }

      const { error: reassignError } = await supabase
        .from('transactions')
        .update({ category_id: reassignTo })
        .eq('category_id', id);

      if (reassignError) {
        logger.error('Categories', 'Error reassigning transactions:', reassignError);
        return NextResponse.json(
          flatErrorBody('INTERNAL_ERROR', 'Failed to reassign transactions'),
          { status: 500 }
        );
      }
    }

    // Delete category (RLS enforces own personal OR shared-in-household)
    const { error: deleteError } = await supabase.from('categories').delete().eq('id', id);

    if (deleteError) {
      logger.error('Categories', 'Error deleting category:', deleteError);
      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to delete category'), {
        status: 500,
      });
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Category deleted successfully',
      },
      { status: 200 }
    );
  } catch (error) {
    logger.error('Categories', 'Unexpected error in DELETE /api/categories/:id:', error);
    return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Internal server error'), {
      status: 500,
    });
  }
}
