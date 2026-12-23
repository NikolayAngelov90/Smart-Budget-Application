#!/usr/bin/env node
/**
 * The app on the LOCAL Supabase stack:  npm run dev:local [-- --port 3013]
 *
 * Needs the stack: npx supabase@2.105.0 start
 *
 * `next dev` by default, on purpose: it compiles with the environment it is given. A BUILT
 * app keeps the addresses it was built with (see guard.mjs).
 *
 * `--production` (CI's accessibility gate, a11y.yml): `next build` then `next start`, both
 * with the SAME local environment below, so the build holds the local stack's addresses and
 * guard.mjs's check of the running app still passes. A page then loads in a second instead
 * of compiling on its first visit (the gate took 18 minutes on the dev server). Run it in a
 * clean checkout or a worktree: the build lands in .next.
 *
 * Every variable of .env.local that is not set here is EMPTIED, by name, so a new
 * production credential added to that file later cannot leak in. (Next.js does not
 * replace a variable that is already there, even an empty one.)
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocal } from './guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = 'supabase@2.105.0'; // the version the repo's local stack is pinned to

/** The names in .env files that Next.js reads. Values are never looked at. */
export function namesIn(text) {
  return [...text.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm)].map((m) => m[1]);
}

/** The environment of a local app: production's variables emptied, the stack's set. */
export function localEnvironment(status, envFiles, port) {
  const stack = Object.fromEntries(
    [...status.matchAll(/^([A-Z_]+)="?([^"\r\n]*)"?\r?$/gm)].map((m) => [m[1], m[2]])
  );
  assertLocal(stack.API_URL, 'the local stack');
  return {
    ...Object.fromEntries(envFiles.flatMap(namesIn).map((name) => [name, ''])),
    NEXT_PUBLIC_SUPABASE_URL: stack.API_URL,
    // The local stack's key (it calls it ANON_KEY), under the one name the app reads.
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.ANON_KEY,
    SUPABASE_SECRET_KEY: stack.SERVICE_ROLE_KEY,
    NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
  };
}

const portIsFree = (port) =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, () => probe.close(() => resolve(true)));
  });

async function main() {
  const flag = process.argv.indexOf('--port');
  const port = flag > 0 ? Number(process.argv[flag + 1]) : 3013;
  // Whatever already listens there would be what a script talks to.
  if (!(await portIsFree(port))) throw new Error(`REFUSED: something already uses port ${port}.`);

  // Outside the repo: npm's overrides break npx inside it.
  const status = execFileSync('npx', ['--yes', CLI, 'status', '--workdir', ROOT, '-o', 'env'], {
    cwd: tmpdir(),
    encoding: 'utf8',
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const envFiles = ['.env', '.env.local', '.env.development', '.env.development.local']
    .map((name) => path.join(ROOT, name))
    .filter(existsSync)
    .map((file) => readFileSync(file, 'utf8'));
  const env = { ...process.env, ...localEnvironment(status, envFiles, port) };

  const next = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
  const production = process.argv.includes('--production');
  if (production) {
    execFileSync(process.execPath, [next, 'build'], { cwd: ROOT, env, stdio: 'inherit' });
  }
  const app = spawn(process.execPath, [next, production ? 'start' : 'dev', '-p', String(port)], {
    cwd: ROOT,
    env,
    stdio: 'inherit',
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.kill(signal));
  app.on('exit', (code) => process.exit(code ?? 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
