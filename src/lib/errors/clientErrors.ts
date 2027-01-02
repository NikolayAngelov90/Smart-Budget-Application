/**
 * Errors on their way to a person (Phase B, PR 3). useErrorText turns any caught
 * value into text in the reader's language; these two are the only ones that can
 * say more than the screen's fallback. Anything else - the browser's own "Failed
 * to fetch", a JSON parse error, a bug - is English and never shown.
 */

import { readResponseJson } from '@/lib/http/readResponseJson';
import type { ErrorCode } from './errorCodes';

/** A response that was not ok. Its English message is for the console only. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** As received. Not every value is a known code: see isErrorCode. */
    readonly code: unknown
  ) {
    super(`Request failed (${status}${typeof code === 'string' ? `, ${code}` : ''})`);
    this.name = 'ApiError';
  }
}

/** An error whose message IS for the person: already translated by the thrower. */
export class ShownError extends Error {
  constructor(translated: string) {
    super(translated);
    this.name = 'ShownError';
  }
}

/** Whether the server refused with this code. */
export function hasErrorCode(error: unknown, code: ErrorCode): boolean {
  return error instanceof ApiError && error.code === code;
}

/** Reads the code from either body shape the routes use. */
export function apiErrorFromBody(status: number, body: unknown): ApiError {
  const b = body as { code?: unknown; error?: { code?: unknown } | string } | null | undefined;
  const nested = typeof b?.error === 'object' && b.error !== null ? b.error.code : undefined;
  return new ApiError(status, nested ?? b?.code);
}

/** For a response that is not ok and has not been read. A body that is not JSON gives no code. */
export async function apiErrorFrom(response: Response): Promise<ApiError> {
  return apiErrorFromBody(response.status, await readResponseJson(response));
}
