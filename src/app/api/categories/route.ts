/**
 * Categories API Route
 * Story 3.1: Quick Transaction Entry Modal (GET endpoint)
 * Story 4.2: Create Custom Categories (POST endpoint)
 *
 * GET /api/categories
 * - Returns all categories for authenticated user
 * - Optionally filters by type (income/expense)
 * - Orders by recent usage (from transaction history)
 * - Falls back to alphabetical order for categories never used
 *
 * POST /api/categories
 * - Creates a new custom category
 * - Validates name, color, and type
 * - Enforces UNIQUE constraint (user_id, name, type)
 * - Returns 409 if duplicate category name exists for type
 *
 * Response format:
 * {
 *   data: Category[] | Category,
 *   count?: number
 * }
 *
 * Category schema:
 * {
 *   id: string (UUID),
 *   name: string,
 *   color: string (hex),
 *   type: 'income' | 'expense',
 *   is_predefined: boolean,
 *   last_used_at?: string (ISO timestamp from most recent transaction),
 *   usage_count?: number (total transaction count)
 * }
 */

import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { nameProblemOf, nameSchema } from '@/lib/validation/names';
import { logger } from '@/lib/utils/logger';
import { flatErrorBody } from '@/lib/errors/errorCodes';
import { asStoredName } from '@/lib/categories/categoryName';

/**
 * GET /api/categories
 * Fetches categories with recent usage sorting
 *
 * Query params:
 * - type: 'income' | 'expense' (optional) - filter by transaction type
 *
 * Returns:
 * - 200: Success with categories array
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

    // Get query parameters
    const { searchParams } = new URL(request.url);
    const typeFilter = searchParams.get('type') as 'income' | 'expense' | null;

    // Return ONLY the caller's own categories. A co-member's shared categories are NOT
    // listed here — every member already has their own (seeded) categories, so including
    // co-members' shared rows produced duplicate names (e.g. two "Groceries": yours + the
    // shared one). Shared spend is viewed on the /household dashboard; this page manages
    // YOUR categories. The caller's own shared categories still appear (via user_id) with
    // the "Shared" badge + share/un-share toggle.
    const query = supabase
      .from('categories')
      .select(
        `
        id,
        user_id,
        name,
        color,
        type,
        system_key,
        is_predefined,
        household_id,
        visibility_level,
        created_at
      `
      )
      .eq('user_id', user.id);

    // Apply type filter if specified
    if (typeFilter) {
      query.eq('type', typeFilter);
    }

    const { data: categories, error: categoriesError } = await query.order('name', {
      ascending: true,
    });

    if (categoriesError) {
      logger.error('Categories', 'Error fetching categories:', categoriesError);
      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to fetch categories'), {
        status: 500,
      });
    }

    // Fetch transaction usage stats for each category
    // Get most recent transaction date and count for each category
    const { data: usageStats } = await supabase
      .from('transactions')
      .select('category_id, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(100); // Limit to recent 100 transactions for performance

    // Build usage map: category_id -> { last_used_at, usage_count }
    const usageMap = new Map<string, { last_used_at: string; usage_count: number }>();

    if (usageStats) {
      usageStats.forEach((transaction) => {
        const categoryId = transaction.category_id;
        if (!usageMap.has(categoryId)) {
          usageMap.set(categoryId, {
            last_used_at: transaction.created_at,
            usage_count: 1,
          });
        } else {
          const stats = usageMap.get(categoryId);
          if (stats) stats.usage_count += 1;
        }
      });
    }

    // Merge usage stats with categories
    const categoriesWithUsage = categories.map((category) => {
      const usage = usageMap.get(category.id);
      return {
        ...category,
        // Story 13.5 follow-up: lets the client show a share toggle only on the caller's
        // own categories (you can't share a co-member's category).
        isOwn: category.user_id === user.id,
        last_used_at: usage?.last_used_at || null,
        usage_count: usage?.usage_count || 0,
      };
    });

    // Story 4.5: Extract recent categories (top 5 by usage)
    const recentCategories = categoriesWithUsage
      .filter((cat) => cat.last_used_at !== null)
      .sort((a, b) => {
        // Sort by most recent usage
        return new Date(b.last_used_at ?? '').getTime() - new Date(a.last_used_at ?? '').getTime();
      })
      .slice(0, 5); // Limit to 5 most recent

    return NextResponse.json({
      // By the stored name (the query). The screens sort by the shown one: its
      // language is the reader's, and only they know it.
      data: categoriesWithUsage,
      recent: recentCategories,
      count: categoriesWithUsage.length,
    });
  } catch (error) {
    logger.error('Categories', 'Unexpected error in GET /api/categories:', error);
    return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Internal server error'), {
      status: 500,
    });
  }
}

// Validation schema for category creation. The name rule is the shared one
// (any script; normalised to NFC, trimmed, spaces collapsed): spec-cyrillic-names.
const createCategorySchema = z.object({
  name: nameSchema('category'),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid hex color format'),
  type: z.enum(['income', 'expense']),
  shared: z.boolean().optional(), // Story 13.5: create as a shared household category
});

/**
 * POST /api/categories
 * Creates a new custom category
 *
 * Request body:
 * - name: string (1-100 characters, any script: see src/lib/validation/names.ts)
 * - color: string (hex format #RRGGBB)
 * - type: 'income' | 'expense'
 *
 * Returns:
 * - 201: Created with category data
 * - 400: Validation error
 * - 401: Unauthorized (no session)
 * - 409: Duplicate category name for type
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

    // Parse and validate request body
    const body = await request.json();
    const validation = createCategorySchema.safeParse(body);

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

    const { name, color, type, shared } = validation.data;

    // Story 13.5: if creating a shared category, resolve + verify the caller's household.
    let householdId: string | null = null;
    if (shared) {
      const { data: membership } = await supabase
        .from('household_members')
        .select('household_id')
        .eq('user_id', user.id)
        .maybeSingle();
      if (!membership?.household_id) {
        return NextResponse.json(
          flatErrorBody(
            'HOUSEHOLD_REQUIRED',
            'You must belong to a household to create a shared category'
          ),
          { status: 403 }
        );
      }
      householdId = membership.household_id;
    }

    // Check for duplicate category name (for this user and type)
    // The UNIQUE constraint (user_id, name, type) will also catch this at DB level
    const { data: existing, error: checkError } = await supabase
      .from('categories')
      .select('id, name')
      .eq('user_id', user.id)
      .eq('name', asStoredName(name))
      .eq('type', type)
      .maybeSingle();

    if (checkError) {
      logger.error('Categories', 'Error checking duplicate category:', checkError);
      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to validate category'), {
        status: 500,
      });
    }

    if (existing) {
      return NextResponse.json(
        flatErrorBody('CATEGORY_NAME_TAKEN', 'Category name already exists for this type'),
        { status: 409 }
      );
    }

    // Insert new category
    const { data: newCategory, error: insertError } = await supabase
      .from('categories')
      .insert({
        user_id: user.id,
        name,
        color,
        type,
        is_predefined: false,
        household_id: householdId, // Story 13.5: null for personal, set for shared
      })
      .select()
      .single();

    if (insertError) {
      logger.error('Categories', 'Error creating category:', insertError);

      // Check if it's a unique constraint violation (fallback in case pre-check missed it)
      if (insertError.code === '23505') {
        return NextResponse.json(
          flatErrorBody('CATEGORY_NAME_TAKEN', 'Category name already exists for this type'),
          { status: 409 }
        );
      }

      return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Failed to create category'), {
        status: 500,
      });
    }

    return NextResponse.json({ data: newCategory }, { status: 201 });
  } catch (error) {
    logger.error('Categories', 'Unexpected error in POST /api/categories:', error);
    return NextResponse.json(flatErrorBody('INTERNAL_ERROR', 'Internal server error'), {
      status: 500,
    });
  }
}
