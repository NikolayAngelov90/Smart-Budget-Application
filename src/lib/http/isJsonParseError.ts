/**
 * A JSON parse failure, recognised by NAME. `instanceof SyntaxError` is false when
 * the error comes from another realm (undici's errors under Jest are one), and a
 * check that depends on the realm would silently stop working.
 */
export const isJsonParseError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { name?: unknown }).name === 'SyntaxError';
