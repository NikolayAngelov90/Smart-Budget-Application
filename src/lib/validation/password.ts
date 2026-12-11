/**
 * THE password rule, for sign-up and for a new password after a reset (it used to be
 * written twice, and the two differed: sign-up wanted a special character, the reset a
 * lower case letter). Both now want everything either wanted: never weaker.
 *
 * Letters are letters in any script: \p{Lu} and \p{Ll} count „Б“ and „б“ as upper and
 * lower case. The old ASCII classes counted every Cyrillic letter as a special
 * character, so „Парола123“ passed for "special" and failed for "upper case".
 *
 * THE SERVER: Supabase Auth checks its own policy. Production, read through the
 * Management API on 2026-12-11: at least 8 characters (Niki raised it from 6), no
 * required character types, leaked-password check off. The same length as this rule, so
 * the server cannot refuse a password the app calls valid; the local stack has the same policy, and
 * password-policy.rls.test.ts proves it with real sign-ups. If required character types
 * are ever switched on in the dashboard, note that Supabase counts ONLY ASCII letters:
 * this rule would then have to require ASCII ones too, and say so in the hint.
 */
export const PASSWORD_MIN_LENGTH = 8;

export type PasswordProblem = 'length' | 'upper' | 'lower' | 'digit' | 'special';

const HAS: Record<Exclude<PasswordProblem, 'length'>, RegExp> = {
  upper: /\p{Lu}/u,
  lower: /\p{Ll}/u,
  digit: /[0-9]/,
  // Neither a letter nor a digit, in any script.
  special: /[^\p{L}\p{N}]/u,
};

/** What a password still lacks, in the order the form reports it. */
export function passwordProblems(password: string): PasswordProblem[] {
  const problems: PasswordProblem[] = [];
  if ([...password].length < PASSWORD_MIN_LENGTH) problems.push('length');
  for (const [problem, pattern] of Object.entries(HAS)) {
    if (!pattern.test(password)) problems.push(problem as PasswordProblem);
  }
  return problems;
}

/** The message key in the `auth` namespace for each problem. */
export const PASSWORD_PROBLEM_KEY: Record<PasswordProblem, string> = {
  length: 'passwordMin8',
  upper: 'passwordNeedsUppercase',
  lower: 'passwordNeedsLowercase',
  digit: 'passwordNeedsNumber',
  special: 'passwordNeedsSpecial',
};

export type StrengthLevel = 'weak' | 'medium' | 'strong';

/** The meter: a point each for 8 and 12 characters, both cases, a digit and a special. */
export function passwordStrength(password: string): StrengthLevel {
  const has = (pattern: RegExp) => pattern.test(password);
  const length = [...password].length;
  const score =
    Number(length >= PASSWORD_MIN_LENGTH) +
    Number(length >= 12) +
    Number(has(HAS.upper) && has(HAS.lower)) +
    Number(has(HAS.digit)) +
    Number(has(HAS.special));
  return score <= 2 ? 'weak' : score <= 4 ? 'medium' : 'strong';
}

/**
 * The `auth` message key for a password the SERVER refused, or null for any other
 * error. By the error's code, never by its English text.
 */
export function serverPasswordRefusal(error: { code?: string } | null): string | null {
  if (error?.code === 'weak_password') return 'passwordRefusedByServer';
  if (error?.code === 'same_password') return 'passwordSameAsOld';
  return null;
}
