/**
 * Which pages need a session, and where a sign-in may send the person afterwards.
 *
 * The rule is inverted (Niki, 2026-12-24): the PUBLIC pages are listed, and every other page needs
 * a session, so a new page is protected by default. A test walks every page and route under
 * src/app and fails on one that is in neither group (src/lib/auth/__tests__/routeAccess.test.ts).
 *
 * Used by the middleware (Edge runtime) and by the sign-in pages (browser): no Node APIs here.
 */

/** Pages and routes anyone may open, signed in or not. */
export const PUBLIC_PATHS: readonly string[] = [
  '/', // the landing page; after a sign-in it sends the person on (or shows the welcome)
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password', // its session comes from the email link, in the browser
  '/verify-email',
  '/auth/callback', // where Google and the confirm-email link land with their code
];

/** Prefixes of public routes with a variable part. */
export const PUBLIC_PREFIXES: readonly string[] = [
  '/manifest/', // the installed app's manifest, per language
];

/**
 * A file from public/ or a build asset (the service worker, offline.html, icons, fonts), never a
 * page: by a KNOWN extension, so a dotted path segment of a page (a future /goals/a.b) stays
 * protected (review P4).
 */
const PUBLIC_FILE =
  /\.(?:js|mjs|css|map|html|json|webmanifest|txt|xml|ico|png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf)$/i;

export function isPublicFile(pathname: string): boolean {
  return PUBLIC_FILE.test(pathname);
}

/** True when the path may be opened without a session. */
export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.includes(pathname)) return true;
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  return isPublicFile(pathname);
}

/** How long the middleware's session check may take before the auth service counts as not
 *  answering (a normal check takes well under 100 ms). */
export const AUTH_TIMEOUT_MS = 3000;

/** The pages a signed-in person is sent away from (to the page they were going to). */
export const SIGN_IN_PAGES: readonly string[] = ['/login', '/signup'];

/**
 * Where a sign-in may send the person: the given path, only when it resolves to this site; else
 * `fallback`. Rejects "https://…", "//evil.com", "/\evil.com" (a backslash counts as a slash),
 * "javascript:", control characters, and a sign-in page (a loop). An encoded "/%2F%2Fevil.com"
 * is a path on this site and stays one. Returns path + query + hash.
 */
export function safeRedirectTarget(
  raw: string | null | undefined,
  origin: string,
  fallback = '/'
): string {
  if (!raw) return fallback;
  const candidate = raw.trim();
  // A path, not an address. "//evil.com" and "/\evil.com" also start with "/": the origin check
  // below rejects them, since URL parsing reads them as another host, exactly as browsers do.
  if (!candidate.startsWith('/')) return fallback;
  // Control characters (tab, newline) are dropped by URL parsers and can hide "//".
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(candidate)) return fallback;
  let url: URL;
  try {
    url = new URL(candidate, origin);
  } catch {
    // swallow-ok: an unparsable target is no target; the fallback is the safe answer.
    return fallback;
  }
  if (url.origin !== new URL(origin).origin) return fallback;
  // Never back to a sign-in page: that would loop.
  if (SIGN_IN_PAGES.includes(url.pathname)) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The return path across a sign-in that leaves the site (Google, the confirm-email link): kept
 * in a short-lived cookie, read by /auth/callback. A cookie, not a `?next=` on the callback URL:
 * Supabase sends people only to redirect URLs on its allow-list, and a query could fail that match.
 */
export const RETURN_PATH_COOKIE = 'app-return-path';

/** Remember where to return after a sign-in that leaves the site (browser only). */
export function rememberReturnPath(path: string): void {
  if (typeof document === 'undefined') return;
  const safe = safeRedirectTarget(path, window.location.origin, '');
  // 15 minutes: enough for Google or an email link opened at once; an older one would send a later
  // sign-in somewhere stale (review P9). A link opened later lands on the start page.
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = safe
    ? `${RETURN_PATH_COOKIE}=${encodeURIComponent(safe)}; Path=/; Max-Age=900; SameSite=Lax${secure}`
    : `${RETURN_PATH_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

/** Forget a remembered return path (after a sign-in that did not need it). */
export function forgetReturnPath(): void {
  rememberReturnPath('');
}

/** The ?redirect= of the current page, checked (browser only). */
export function currentReturnPath(fallback = '/'): string {
  if (typeof window === 'undefined') return fallback;
  return safeRedirectTarget(
    new URLSearchParams(window.location.search).get('redirect'),
    window.location.origin,
    fallback
  );
}

/** The remembered return path (browser only), checked; '' when none. */
export function readReturnPath(): string {
  if (typeof document === 'undefined') return '';
  const raw = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${RETURN_PATH_COOKIE}=`))
    ?.slice(RETURN_PATH_COOKIE.length + 1);
  if (!raw) return '';
  let decoded = '';
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // swallow-ok: a value that does not decode is no return path.
    return '';
  }
  return safeRedirectTarget(decoded, window.location.origin, '');
}

/** "?redirect=<path>" for a link between the sign-in pages, or '' (browser only). */
export function returnQuery(path: string): string {
  return path ? `?redirect=${encodeURIComponent(path)}` : '';
}
