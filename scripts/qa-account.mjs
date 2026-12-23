/**
 * Which production account is the QA account (Niki, 2026-12-23).
 *
 * The repository is public and the QA address is kept as a CI secret (QA_EMAIL), so it is not
 * written here. Its SHA-256 is: a script or a check that has an email (from QA_EMAIL, or read
 * from the signed-in profile in a browser) can confirm it is the QA account before measuring or
 * acting on the live site, instead of guessing from a display name. If it is not, stop.
 */
import { createHash } from 'node:crypto';

/** SHA-256 of the QA account's email, lower case, trimmed. */
export const QA_ACCOUNT_SHA256 = '34df9ace66cba882b34f98ac4bcd4203c9854a6216ebeef408b0874f6449f2df';

/** True only for the QA account's email (case and surrounding spaces ignored). */
export function isQaAccount(email) {
  if (typeof email !== 'string' || email.trim() === '') return false;
  const digest = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
  return digest === QA_ACCOUNT_SHA256;
}
