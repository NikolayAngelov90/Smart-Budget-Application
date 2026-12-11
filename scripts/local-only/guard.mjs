/**
 * LOCAL MEANS LOCAL: the guard of every script that starts the app or drives a
 * browser on this machine.
 *
 * WHY (2026-12-11). `.env.local` holds production's Supabase address, its secret key
 * and its Redis, and `next dev`, `next build` and `next start` all read it. A look at
 * a local build therefore signed in on PRODUCTION. Nothing was written, by luck of
 * the credentials. Three things now stand in the way:
 *   1. assertLocalApp: the RUNNING app says which backend it was built for, and
 *      anything but this machine is refused before a browser starts;
 *   2. newLocalContext: the browser itself reaches nothing but this machine. Requests,
 *      WebSockets (Playwright's request routing does not see them; the app's live
 *      updates use one) and service workers (which fetch on their own);
 *   3. proveBlocked: every run tries to get out first, and stops if it can.
 *
 * The host is PARSED and compared with ===, never searched for: 127.0.0.1.evil.com and
 * localhost.attacker.net contain an allowed name. Same rule and list as
 * scripts/rls-preflight.mjs.
 *
 *   node scripts/local-only/guard.mjs <supabase url>    is this address this machine?
 *   node scripts/local-only/guard.mjs --app <base url>  is the app running there local?
 */
import { pathToFileURL } from 'node:url';

export const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

export class NotLocalError extends Error {}

export function isLocal(url) {
  let hostname;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return false; // a check that cannot run is not a check
  }
  return LOCAL_HOSTS.some((allowed) => hostname === allowed);
}

export function assertLocal(url, what) {
  if (isLocal(url)) return;
  let host = 'not a web address';
  try {
    host = new URL(url).hostname;
  } catch {
    /* said above */
  }
  throw new NotLocalError(
    `REFUSED: ${what} is not this machine (${host}; allowed: ${LOCAL_HOSTS.join(', ')}).`
  );
}

/** Refuses unless the app that runs at `base` was built for a backend on this machine. */
export async function assertLocalApp(base) {
  assertLocal(base, 'the app');
  let answer;
  try {
    // redirect: 'error' - the app must answer itself, not send us somewhere.
    const res = await fetch(new URL('/api/health/backend', base), { redirect: 'error' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    answer = await res.json();
  } catch (error) {
    throw new NotLocalError(
      `REFUSED: the app at ${base} does not say which backend it was built for (${error.message}).`
    );
  }
  assertLocal(answer.supabase, "the app's Supabase");
  if (answer.redis !== false) {
    throw new NotLocalError('REFUSED: the app has a Redis, and the local stack has none.');
  }
}

/** A browser context that reaches nothing but this machine. `blocked` collects what tried. */
export async function newLocalContext(browser, options = {}) {
  const blocked = [];
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
  const inPage = (url) => /^(data|blob|about):/.test(url);
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (inPage(url) || isLocal(url)) return route.continue();
    blocked.push(url);
    return route.abort('blockedbyclient');
  });
  await context.routeWebSocket(
    (url) => !isLocal(url.href),
    (socket) => {
      blocked.push(socket.url());
      socket.close({ code: 1008, reason: 'local only' });
    }
  );
  return { context, blocked };
}

/** An address that is certainly not ours: reserved, it resolves nowhere (RFC 2606). */
const OUTSIDE = 'guard-check.invalid';

/** Tries to leave the machine in both ways; throws unless both were stopped BY US. */
export async function proveBlocked({ context, blocked }, base) {
  const page = await context.newPage();
  await page.goto(new URL('/api/health/backend', base).href);
  await page.evaluate(async (host) => {
    await fetch(`https://${host}/`, { mode: 'no-cors' }).catch(() => undefined);
    await new Promise((resolve) => {
      const socket = new WebSocket(`wss://${host}/`);
      socket.onclose = resolve;
      socket.onerror = resolve;
    });
  }, OUTSIDE);
  await page.close();
  const seen = blocked.splice(0).map((url) => new URL(url).protocol);
  if (!seen.includes('https:') || !seen.includes('wss:')) {
    throw new NotLocalError(`REFUSED: the browser is not blocked (stopped only: ${seen}).`);
  }
}

// No top-level await: the .ts scripts load this file through tsx, which cannot have it.
async function main([first, second]) {
  if (first === '--app') await assertLocalApp(second);
  else assertLocal(first, 'the address');
  console.log('ok: local');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
