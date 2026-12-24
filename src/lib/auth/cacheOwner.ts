/**
 * Whose figures the browser's saved cache holds (Niki, 2026-12-24).
 *
 * The middleware already validates the session with auth.getUser() on every page request. It
 * puts a one-way hash of that user id in a small cookie the browser can read (OWNER_COOKIE). The
 * SWR seeder shows saved figures only when the hash stored with them matches the cookie; missing
 * or different, the saved figures are forgotten. That covers every way in, including the ones
 * that never pass /login (the confirm-email link, the password-reset link, Google).
 *
 * The hash decides only whether saved figures may be shown in this browser. Nothing trusts it for
 * access: every API route checks the session itself. It is SHA-256 over a fixed app label and
 * the user id (a random 122-bit UUID): not reversible to the id, and the email is not in it.
 *
 * Web Crypto only (crypto.subtle): it runs in the middleware's Edge runtime and in the browser.
 */

/** The readable cookie with the hash of the signed-in person's user id. */
export const OWNER_COOKIE = 'app-cache-owner';

/** Where the owner of the saved cache is kept, next to it in localStorage. */
export const SAVED_OWNER_KEY = 'smart-budget-cache-owner';

const LABEL = 'smart-budget/cache-owner/v1:';

/** The owner tag of a user id: hex SHA-256 of a fixed label and the id. */
export async function ownerTag(userId: string): Promise<string> {
  const bytes = new TextEncoder().encode(LABEL + userId);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The owner tag in this browser's cookie, or null (signed out, or an older session). */
export function readOwnerCookie(cookieString: string): string | null {
  for (const part of cookieString.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === OWNER_COOKIE) {
      const value = rest.join('=');
      return /^[0-9a-f]{64}$/.test(value) ? value : null;
    }
  }
  return null;
}
