/**
 * A response's JSON body, or `null` when the response is not JSON, such as a
 * platform error page (Niki, 2026-12-16). It replaces four copies of
 * `response.json().catch(() => null)` in the browser code. Callers treat `null` as
 * "no code" and show their own fallback.
 *
 * Only a parse failure (see isJsonParseError) becomes `null`. Anything else, such
 * as a body already read, is rethrown, so a bug cannot hide behind "not JSON".
 */
import { isJsonParseError } from './isJsonParseError';

export async function readResponseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (isJsonParseError(error)) return null;
    throw error;
  }
}
