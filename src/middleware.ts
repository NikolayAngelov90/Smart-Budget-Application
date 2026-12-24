/**
 * Next.js Middleware: who may open which page, and whose saved figures the browser may show.
 * Story 1.3; rewritten 2026-12-24 (Niki: protect every signed-in page, tag the saved cache).
 *
 * - Every page needs a session except the PUBLIC ones (src/lib/auth/routeAccess.ts): a new page
 *   is protected by default. Without a session the person goes to /login with the full original
 *   path and query, and comes back there after signing in (same-site paths only).
 * - "No valid session" and "the auth service did not answer" (an error, or no answer within
 *   AUTH_TIMEOUT_MS) are different. An outage never sends
 *   anyone to /login (which forgets the saved figures): the page loads as it is, the figures
 *   saved in this browser show, and the live parts show their own "could not load" states until
 *   the service answers again. The owner cookie is left as it is.
 * - With a valid session it sets OWNER_COOKIE, a one-way hash of the user id the browser can
 *   read (src/lib/auth/cacheOwner.ts). The SWR seeder shows saved figures only when they belong
 *   to that hash. It needs no request of its own: the id comes from the getUser() below.
 * - /api routes authenticate themselves and skip all of this (see below).
 */

import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  AUTH_TIMEOUT_MS,
  isPublicFile,
  isPublicPath,
  safeRedirectTarget,
  SIGN_IN_PAGES,
} from '@/lib/auth/routeAccess';
import { OWNER_COOKIE, ownerTag } from '@/lib/auth/cacheOwner';

/**
 * Middleware function that runs before each request
 * Validates authentication state and enforces route access rules
 */
export async function middleware(request: NextRequest) {
  // Skip auth for benchmark mode (CI performance testing only)
  // BENCHMARK_MODE is only set explicitly in CI workflow env vars, never in real production
  if (process.env.BENCHMARK_MODE === 'true') {
    return NextResponse.next({ request });
  }

  // API routes authenticate themselves (every handler calls auth.getUser()
  // and returns 401; cron routes check CRON_SECRET) — audited 2026-07-13, all
  // 71 routes. Skipping the middleware getUser() here removes a full Supabase
  // Auth round-trip from EVERY API request; session cookies are refreshed by
  // page navigations, which still run the full check below.
  if (request.nextUrl.pathname.startsWith('/api')) {
    return NextResponse.next({ request });
  }

  // Files (the service worker, workbox chunks, offline.html, icons): never a session check.
  if (isPublicFile(request.nextUrl.pathname)) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({
    request,
  });

  // Create Supabase client for middleware with cookie handling.
  // The publishable key (sb_publishable_...) only; see src/lib/supabase/client.ts.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Missing Supabase credentials. Ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are set.'
    );
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const path = request.nextUrl.pathname;
  const isPublic = isPublicPath(path);

  // No Supabase session cookie at all: no session, and no need to ask the auth service.
  const hasSessionCookie = request.cookies
    .getAll()
    .some((cookie) => /^sb-.+-auth-token(\.\d+)?$/.test(cookie.name));

  let user: { id: string } | null = null;
  if (hasSessionCookie) {
    // Validate the JWT by calling getUser() - this makes a server call to Supabase
    // Unlike getSession(), getUser() guarantees the token is valid and not tampered with
    // With a time limit: a service that does not answer would otherwise hold the page (measured:
    // past 60 s with the auth service stopped). After AUTH_TIMEOUT_MS it counts as unavailable.
    const { data, error } = await withTimeout(supabase.auth.getUser(), AUTH_TIMEOUT_MS);
    if (authUnavailable(error)) {
      // The auth service did not answer: never a redirect to /login (see the header).
      return supabaseResponse;
    }
    user = data.user;
  }

  if (!user) {
    if (isPublic) {
      return withCookies(supabaseResponse, supabaseResponse, null, request);
    }
    // Rule 1: no valid session on a protected page: to /login, then back to the full path.
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    url.searchParams.set('redirect', `${path}${request.nextUrl.search}`);
    return withCookies(NextResponse.redirect(url), supabaseResponse, null, request);
  }

  const tag = await ownerTag(user.id);

  // Rule 2: a signed-in person on /login or /signup goes where they were going.
  if (SIGN_IN_PAGES.includes(path)) {
    const target = safeRedirectTarget(
      request.nextUrl.searchParams.get('redirect'),
      request.nextUrl.origin,
      '/dashboard'
    );
    return withCookies(
      NextResponse.redirect(new URL(target, request.nextUrl.origin)),
      supabaseResponse,
      tag,
      request
    );
  }

  // Rule 3: allow the request, with refreshed session cookies and the owner cookie.
  return withCookies(supabaseResponse, supabaseResponse, tag, request);
}

type UserAnswer = {
  data: { user: { id: string } | null };
  error: { name?: string; status?: number } | null;
};

const NO_ANSWER: UserAnswer = {
  data: { user: null },
  error: { name: 'AuthRetryableFetchError', status: 0 },
};

/**
 * The answer, or "unavailable" after `ms` or when the call itself throws (review P3). The request
 * is left to finish on its own: if it was refreshing the token, cookies it writes afterwards are
 * lost, and the next request may need a sign-in (only when the service takes over `ms`).
 */
function withTimeout(answer: Promise<UserAnswer>, ms: number): Promise<UserAnswer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<UserAnswer>((resolve) => {
    timer = setTimeout(() => resolve(NO_ANSWER), ms);
  });
  const settled = answer.catch(() => {
    // swallow-ok: a session check that throws is the auth service not answering (the header);
    // the page loads with the saved figures instead of a 500.
    return NO_ANSWER;
  });
  return Promise.race([settled, timeout]).finally(() => clearTimeout(timer));
}

/** The auth service did not answer (network, 5xx, a non-JSON reply): not "no session". */
function authUnavailable(error: { name?: string; status?: number } | null): boolean {
  if (!error) return false;
  if (error.name === 'AuthRetryableFetchError' || error.name === 'AuthUnknownError') return true;
  // 429: rate-limited, not signed out (review P3); 5xx: the service failed.
  return typeof error.status === 'number' && (error.status === 429 || error.status >= 500);
}

/**
 * The response with the refreshed (or cleared) Supabase cookies and the owner cookie: set to the
 * tag, or deleted when there is no session (`tag` null). A redirect built from scratch would
 * otherwise drop the cookies Supabase asked to set.
 */
function withCookies(
  response: NextResponse,
  from: NextResponse,
  tag: string | null,
  request: NextRequest
): NextResponse {
  if (response !== from) {
    from.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
  }
  // Only when it changes (review P10): an unchanged cookie needs no Set-Cookie header.
  const current = request.cookies.get(OWNER_COOKIE)?.value ?? null;
  if (tag === current) return response;
  if (tag) {
    response.cookies.set(OWNER_COOKIE, tag, {
      path: '/',
      sameSite: 'lax',
      // https in production; plain http (a local or LAN build) would refuse a Secure cookie
      secure: request.nextUrl.protocol === 'https:',
      httpOnly: false, // read by the SWR seeder; it decides only what this browser shows
      maxAge: 60 * 60 * 24 * 400,
    });
  } else {
    response.cookies.delete(OWNER_COOKIE);
  }
  return response;
}

/**
 * Matcher configuration to specify which routes this middleware applies to
 * This runs on all routes except static files and Next.js internals
 *
 * Every page except the public ones (routeAccess.ts); /api returns early above.
 */
export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     * - public folder files
     */
    '/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
