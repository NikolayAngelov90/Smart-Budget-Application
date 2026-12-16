/**
 * A request's JSON body, or a clear "it is not JSON" (Niki, 2026-12-16). It replaces
 * 19 copies of `request.json().catch(() => null)`, which turned a malformed body into
 * `null` and left each route's validation to notice. Now a route answers 400 with the
 * stable code INVALID_JSON, and there is one definition instead of 19 silent catches.
 *
 * Only a parse failure (see isJsonParseError) is "invalid JSON". Anything else,
 * such as a broken stream, is rethrown, so the route's own error handling sees it.
 */
import { NextResponse } from 'next/server';
import { errorBody, flatErrorBody } from '@/lib/errors/errorCodes';
import { isJsonParseError } from './isJsonParseError';

export type JsonBody = { ok: true; body: unknown } | { ok: false; code: 'INVALID_JSON' };

export async function readJsonBody(
  request: Request,
  /** `optional`: a request without a body is fine (a DELETE may carry one or not). */
  options: { optional?: boolean } = {}
): Promise<JsonBody> {
  if (options.optional && request.body === null) return { ok: true, body: undefined };
  try {
    return { ok: true, body: await request.json() };
  } catch (error) {
    if (isJsonParseError(error)) return { ok: false, code: 'INVALID_JSON' };
    throw error;
  }
}

const MESSAGE = 'Request body is not valid JSON';

/** The 400 for INVALID_JSON, in the body shape the route already uses. */
export const invalidJsonResponse = (shape: 'nested' | 'flat' = 'nested') =>
  NextResponse.json(
    shape === 'flat' ? flatErrorBody('INVALID_JSON', MESSAGE) : errorBody('INVALID_JSON', MESSAGE),
    { status: 400 }
  );
