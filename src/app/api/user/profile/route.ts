/**
 * User Profile API Route
 * Story 8.3: Settings Page and Account Management
 *
 * GET /api/user/profile - Fetch authenticated user's profile
 * PUT /api/user/profile - Update authenticated user's profile
 *
 * AC-8.3.2: Account information section
 * AC-8.3.5: Preferences section
 * AC-8.3.6: Optimistic UI updates
 */

import { after, NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getUserProfile, updateUserProfile } from '@/lib/services/settingsService';
import type { UpdateUserProfilePayload } from '@/types/user.types';
import { logger } from '@/lib/utils/logger';
import { errorBody } from '@/lib/errors/errorCodes';
import { isSelectableCurrency } from '@/lib/config/currencies';
import { generateInsights } from '@/lib/services/insightService';
import { changeBaseCurrency, CurrencyChangeRefusedError } from '@/lib/services/currencyChange';
import { checkName, nameApiMessage, normalizeName } from '@/lib/validation/names';
import { emailLocaleData, isSupportedLocale, storedEmailLocale } from '@/lib/auth/emailLocale';

/**
 * GET /api/user/profile
 * Fetch authenticated user's profile
 *
 * @returns {data: UserProfile} | {error: {message: string}}
 */
export async function GET() {
  try {
    const supabase = await createClient();

    // Verify authentication
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    }

    // Fetch user profile
    const profile = await getUserProfile(user.id);

    if (!profile) {
      return NextResponse.json({ error: { message: 'Profile not found' } }, { status: 404 });
    }

    return NextResponse.json({ data: profile });
  } catch (error) {
    logger.error('Profile', 'GET /api/user/profile error:', error);
    return NextResponse.json(
      {
        error: {
          message: 'Failed to fetch user profile',
          details: error instanceof Error ? error.message : 'Unknown error',
        },
      },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/user/profile
 * Update authenticated user's profile
 *
 * Body: UpdateUserProfilePayload {
 *   display_name?: string;
 *   profile_picture_url?: string;
 *   preferences?: Partial<UserPreferences>;
 * }
 *
 * @returns {data: UserProfile} | {error: {message: string}}
 */
export async function PUT(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Verify authentication
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: { message: 'Unauthorized' } }, { status: 401 });
    }

    // Parse request body
    const updates: UpdateUserProfilePayload = await request.json();

    // Validate payload (basic validation)
    if (
      updates.display_name === undefined &&
      updates.profile_picture_url === undefined &&
      updates.preferences === undefined
    ) {
      return NextResponse.json(
        {
          error: {
            message: 'Invalid request',
            details: 'At least one field must be provided for update',
          },
        },
        { status: 400 }
      );
    }

    // The display name follows the shared name rule (spec-cyrillic-names): any
    // script, normalised before it is stored. Empty after normalising - or null -
    // CLEARS it (stored as NULL, never as ''), as clearing the field means.
    if (updates.display_name !== undefined) {
      const raw: unknown = updates.display_name;
      if (raw !== null && typeof raw !== 'string') {
        return NextResponse.json(
          {
            error: { message: 'Invalid request', details: 'display_name must be a string or null' },
          },
          { status: 400 }
        );
      }
      if (raw === null || normalizeName(raw) === '') {
        updates.display_name = null;
      } else {
        const nameCheck = checkName(raw, 'displayName');
        if (!nameCheck.ok) {
          return NextResponse.json(
            {
              error: {
                message: 'Invalid request',
                details: nameApiMessage('Display', nameCheck.problem, nameCheck.max),
                problem: nameCheck.problem,
              },
            },
            { status: 400 }
          );
        }
        updates.display_name = nameCheck.name;
      }
    }

    // The base currency is not a plain preference: changing it converts everything
    // stored in it, in one database transaction. It goes first, so a refusal (T4)
    // leaves the whole request unsaved.
    const { currency_format: newCurrency, ...otherPreferences } = updates.preferences ?? {};
    if (newCurrency !== undefined) {
      if (!isSelectableCurrency(newCurrency)) {
        return NextResponse.json(errorBody('INVALID_INPUT', 'Unsupported currency'), {
          status: 400,
        });
      }
      try {
        await changeBaseCurrency(user.id, newCurrency);
      } catch (error) {
        if (!(error instanceof CurrencyChangeRefusedError)) throw error;
        logger.warn('Profile', '[CURRENCY_CHANGE_REFUSED]', error.message);
        return NextResponse.json(errorBody('CURRENCY_RATES_UNAVAILABLE', error.message), {
          status: 503,
        });
      }
      // The insights on screen were made in the old currency, and say so. Make them
      // again in the new one, after the answer. They are not part of the change.
      after(async () => {
        try {
          await generateInsights(user.id, true);
        } catch (error) {
          logger.error('Profile', '[INSIGHTS_AFTER_CURRENCY_CHANGE_FAILED]', error);
        }
      });
      updates.preferences = Object.keys(otherPreferences).length > 0 ? otherPreferences : undefined;
    }

    // Update profile. With only the currency in the request, it is already saved.
    const onlyCurrency =
      updates.display_name === undefined &&
      updates.profile_picture_url === undefined &&
      updates.preferences === undefined;
    const updatedProfile = onlyCurrency
      ? await getUserProfile(user.id)
      : await updateUserProfile(user.id, updates);

    // A language change also changes the language of Supabase's emails
    // (src/lib/auth/emailLocale.ts). Best-effort: the preference is already saved.
    const newLanguage = updates.preferences?.language;
    if (isSupportedLocale(newLanguage) && storedEmailLocale(user.user_metadata) !== newLanguage) {
      const { error: localeError } = await supabase.auth.updateUser({
        data: emailLocaleData(newLanguage),
      });
      if (localeError) {
        logger.warn('Profile', 'Email language not updated:', localeError.message);
      }
    }

    return NextResponse.json({ data: updatedProfile });
  } catch (error) {
    logger.error('Profile', 'PUT /api/user/profile error:', error);
    return NextResponse.json(
      {
        error: {
          message: 'Failed to update user profile',
          details: error instanceof Error ? error.message : 'Unknown error',
        },
      },
      { status: 500 }
    );
  }
}
