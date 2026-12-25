/**
 * Insights API Endpoint
 *
 * GET /api/insights - Fetch insights with filters
 *
 * Query Parameters:
 * - limit: number (default: 20, max: 100)
 * - dismissed: boolean (filter by dismissed status)
 * - orderBy: string (e.g., "priority", "created_at")
 * - type: InsightType (filter by insight type)
 * - search: string (search in the title and description the reader sees)
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import type { InsightType } from '@/types/database.types';
import { logger } from '@/lib/utils/logger';
import { currentCategories } from '@/lib/categories/currentCategories';
import type { Insight, InsightMetadata } from '@/types/database.types';
import { DEFAULT_LOCALE } from '@/i18n/config';
import { serverTranslator } from '@/i18n/serverTranslator';
import { localeFromCookieHeader } from '@/lib/auth/emailLocale';
import { getLocalizedInsightText } from '@/lib/utils/insightText';

/** Any capitals, and any space: amounts are written with no-break spaces. */
const forSearch = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

// Valid insight types
const VALID_INSIGHT_TYPES: InsightType[] = [
  'spending_increase',
  'budget_recommendation',
  'unusual_expense',
  'positive_reinforcement',
  'spending_anomaly',
  'new_high_spend_category',
];

// Allowed columns for orderBy to prevent arbitrary column access
const ALLOWED_ORDER_COLUMNS = ['priority', 'created_at', 'title', 'type'] as const;

// Type guard to validate InsightType
function isValidInsightType(type: string): type is InsightType {
  return VALID_INSIGHT_TYPES.includes(type as InsightType);
}

export async function GET(request: NextRequest) {
  try {
    // Authenticate user
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    // Parse query parameters
    const searchParams = request.nextUrl.searchParams;
    const limitParam = searchParams.get('limit');
    const offsetParam = searchParams.get('offset');
    const dismissedParam = searchParams.get('dismissed');
    const orderByParam = searchParams.get('orderBy');
    const typeParam = searchParams.get('type');
    const searchQuery = searchParams.get('search');
    // 17-6: the home page's Анализи tile counts the insights of the last days ("3 нови").
    // An instant (the person's own midnight, from the client); anything else is ignored rather
    // than guessed at.
    const sinceParam = searchParams.get('since');
    const since =
      sinceParam && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(sinceParam)
        ? sinceParam
        : null;

    // Validate and parse limit (default: 20, max: 100)
    let limit = 20;
    if (limitParam) {
      const parsedLimit = parseInt(limitParam, 10);
      if (!isNaN(parsedLimit)) {
        limit = Math.min(Math.max(1, parsedLimit), 100);
      }
    }

    // Validate and parse offset (default: 0)
    let offset = 0;
    if (offsetParam) {
      const parsedOffset = parseInt(offsetParam, 10);
      if (!isNaN(parsedOffset)) {
        offset = Math.max(0, parsedOffset);
      }
    }

    // Build query
    let query = supabase.from('insights').select('*', { count: 'exact' }).eq('user_id', user.id);

    // Filter by dismissed status — DEFAULTS TO UNDISMISSED (hp-10).
    //
    // This used to filter only when the param was present, so omitting it
    // returned dismissed rows too. That was harmless for exactly one reason:
    // every regeneration deleted and recreated every row, so a dismissed row
    // rarely existed to be returned. hp-10 makes dismissals persist, which turns
    // a latent default into a live one — a caller that forgets the param would
    // start showing insights the user has explicitly dismissed.
    //
    // Every caller passes it (the Анализи hub and the home tile hardcode
    // `dismissed=false`; InsightsPageContent appends it unconditionally). It
    // closes the door before the room fills up.
    const isDismissed = dismissedParam === 'true';
    query = query.eq('is_dismissed', isDismissed);

    if (since) {
      query = query.gte('created_at', since);
    }

    // Filter by type
    if (typeParam && isValidInsightType(typeParam)) {
      query = query.eq('type', typeParam);
    }

    // Order by (default: priority DESC, created_at DESC)
    if (orderByParam) {
      // Parse orderBy parameter (e.g., "priority" or "created_at DESC")
      const orderParts = orderByParam.split(' ');
      const column = orderParts[0] ?? 'created_at';

      // Validate column against whitelist to prevent arbitrary column access
      if (!ALLOWED_ORDER_COLUMNS.includes(column as (typeof ALLOWED_ORDER_COLUMNS)[number])) {
        return NextResponse.json(
          {
            success: false,
            error: `Invalid orderBy column. Allowed: ${ALLOWED_ORDER_COLUMNS.join(', ')}`,
          },
          { status: 400 }
        );
      }

      const ascending = orderParts[1]?.toUpperCase() !== 'DESC';
      query = query.order(column, { ascending });

      // Add secondary sort by created_at if primary sort is not created_at
      if (column !== 'created_at') {
        query = query.order('created_at', { ascending: false });
      }
    } else {
      // Default ordering
      query = query.order('priority', { ascending: false });
      query = query.order('created_at', { ascending: false });
    }

    // The stored title and description are English; a person searches for what they
    // SEE. So with a search, all of them are read, written in the reader's language
    // and matched here. (A person has a few dozen; the database stops at 1000.)
    const wanted = forSearch(searchQuery ?? '');
    query = wanted ? query.range(0, 999) : query.range(offset, offset + limit - 1);

    // Execute query
    const { data: insights, error, count } = await query;

    if (error) {
      logger.error('Insights', 'Database error:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to fetch insights' },
        { status: 500 }
      );
    }

    // An insight keeps the name its category had. Show the one it has now.
    const metadataOf = (insight: { metadata: unknown }) =>
      (insight.metadata ?? {}) as InsightMetadata;
    const current = await currentCategories(
      supabase,
      (insights ?? []).map((insight) => metadataOf(insight).category_id)
    );
    const withCurrentNames = (insights ?? []).map((insight) => {
      const category = current.get(metadataOf(insight).category_id ?? '');
      if (!category) return insight;
      return {
        ...insight,
        metadata: {
          ...metadataOf(insight),
          category_name: category.name,
          category_key: category.system_key,
        },
      };
    });

    let page = withCurrentNames;
    let total = count || 0;
    if (wanted) {
      const locale = localeFromCookieHeader(request.headers.get('cookie')) ?? DEFAULT_LOCALE;
      const t = serverTranslator(locale);
      const matching = withCurrentNames.filter((insight) => {
        const { title, description } = getLocalizedInsightText(
          insight as Insight,
          (key, values) => t(`insights.${key}`, values),
          locale
        );
        return forSearch(`${title} ${description}`).includes(wanted);
      });
      page = matching.slice(offset, offset + limit);
      total = matching.length;
    }

    // Return response
    return NextResponse.json(
      {
        insights: page,
        total,
      },
      { status: 200 }
    );
  } catch (error) {
    logger.error('Insights', 'Error fetching insights:', error);

    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch insights',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
