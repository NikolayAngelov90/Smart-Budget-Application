'use client';

/**
 * The text a person sees for a caught error, in their language:
 *   - a known code from the server: that code's message;
 *   - a ShownError: its message, which the thrower already translated;
 *   - anything else: the screen's own fallback, or the generic one.
 * Never `error.message`: that is English from the server or the browser.
 */

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError, ShownError } from './clientErrors';
import { ERROR_MESSAGE_KEYS, isErrorCode } from './errorCodes';

export function useErrorText() {
  const t = useTranslations();
  return useCallback(
    (error: unknown, fallback?: string): string => {
      if (error instanceof ShownError) return error.message;
      if (error instanceof ApiError && isErrorCode(error.code)) {
        const key = ERROR_MESSAGE_KEYS[error.code];
        if (key) return t(key);
      }
      return fallback ?? t('errors.generic');
    },
    [t]
  );
}
