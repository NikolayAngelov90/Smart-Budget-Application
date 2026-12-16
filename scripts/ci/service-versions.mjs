#!/usr/bin/env node
/**
 * The local and CI Supabase stacks run PRODUCTION's service versions.
 *
 * The CLI stays pinned at 2.105.0 (.github/actions/local-supabase explains why), and its
 * own default images differ from production's: Auth v2.189.0 against v2.199.0, which
 * counts the password minimum in bytes where production counts characters (found by
 * #147). So the images are pinned too, from supabase/service-versions.json, through the
 * CLI's override files (supabase/.temp/<service>-version, what `supabase link` writes).
 *
 *   node scripts/ci/service-versions.mjs write       write the override files (before start)
 *   node scripts/ci/service-versions.mjs running     the running stack must report exactly
 *                                                     the file's versions (after start)
 *   node scripts/ci/service-versions.mjs production  the file must be close to production's
 *                                                     Auth and Postgres versions
 *                                                     versions (in the drift workflow)
 *
 * `running` exists because the override files are the CLI's internal mechanism: a CLI that
 * ignored them would otherwise pass silently, on its own defaults.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const VERSIONS_FILE = 'supabase/service-versions.json';
const PROJECT = 'smart-budget-application'; // supabase/config.toml, project_id

/** service key -> the image the CLI runs for it. */
export const IMAGES = {
  gotrue: 'supabase/gotrue',
  postgres: 'supabase/postgres',
  rest: 'supabase/postgrest',
  storage: 'supabase/storage-api',
};

export function readVersions(text) {
  const parsed = JSON.parse(text);
  const versions = {};
  for (const key of Object.keys(IMAGES)) {
    if (typeof parsed[key] !== 'string' || !parsed[key].trim()) {
      throw new Error(`${VERSIONS_FILE}: "${key}" is missing`);
    }
    versions[key] = parsed[key].trim();
  }
  return versions;
}

/** "v2.199.0" -> [2, 199, 0]; "PostgreSQL 17.6 on ..." -> [17, 6]; "17.6.1.044" -> [17, 6, 1, 44]. */
export function numbers(version) {
  const match = String(version).match(/\d+(?:\.\d+)*/);
  if (!match) throw new Error(`no version number in "${version}"`);
  return match[0].split('.').map(Number);
}

/** The running containers' images, as `docker ps` lists them. */
export function compareRunning(versions, images) {
  const problems = [];
  for (const [key, image] of Object.entries(IMAGES)) {
    // "public.ecr.aws/supabase/gotrue:v2.199.0" or "supabase/gotrue:v2.199.0"
    const running = images.find(
      (line) => line === image || line.includes(`/${image}:`) || line.startsWith(`${image}:`)
    );
    const tag = running?.split(':').pop();
    if (tag !== versions[key]) {
      problems.push(
        `${image}: the running stack has ${tag ?? 'NO CONTAINER'}, ${VERSIONS_FILE} says ${versions[key]}. ` +
          'The CLI did not use its override files (supabase/.temp/*-version): the stack runs ' +
          'versions nobody chose, so the RLS suite proves nothing about production.'
      );
    }
  }
  return problems;
}

/**
 * Production against the file: Auth may differ by one minor version, Postgres and
 * PostgREST by no major version. `production` holds what production reports.
 */
export function compareProduction(versions, production) {
  const rules = [
    [
      'gotrue',
      'Auth',
      production.auth,
      (a, b) => a[0] === b[0] && Math.abs(a[1] - b[1]) <= 1,
      'one minor version',
    ],
    ['postgres', 'Postgres', production.postgres, (a, b) => a[0] === b[0], 'no major version'],
  ];
  const problems = [];
  for (const [key, name, theirs, close, allowed] of rules) {
    if (!theirs) {
      problems.push(`${name}: production's version could not be read, so nothing was compared.`);
      continue;
    }
    if (close(numbers(versions[key]), numbers(theirs))) continue;
    const prefix = versions[key].startsWith('v') ? 'v' : '';
    problems.push(
      `${name}: production runs ${theirs}, the local and CI stacks run ${versions[key]} ` +
        `(allowed: ${allowed}). If PRODUCTION moved, the fix is one line in ${VERSIONS_FILE}: ` +
        `"${key}": "${prefix}${numbers(theirs).join('.')}" (take the exact tag from \`supabase services\`).`
    );
  }
  return problems;
}

function fail(problems) {
  for (const problem of problems) console.error(`::error::${problem}`);
  process.exit(1);
}

/**
 * Production's versions, read with NO privileged key (Niki, 2026-12-16: the secret key
 * does not go into checks). Auth: its public health endpoint, with the publishable key.
 * Postgres: `select version()`, run by the workflow as schema_reader.
 *
 * PostgREST is NOT read: its version is in no public answer (checked with real
 * requests: `Proxy-Status: PostgREST; error=PGRST205` names it without a version,
 * Cloudflare replaces `Server`, the root wants the secret key, and in production its
 * connection is named just "postgrest"). It stays pinned and the `running` check holds
 * CI to the file; production's PostgREST is compared by hand (docs/schema-drift-check.md).
 */
async function production() {
  const url = process.env.PRODUCTION_SUPABASE_URL;
  const publishable = process.env.PRODUCTION_PUBLISHABLE_KEY;
  let auth;
  if (url && publishable) {
    try {
      const res = await fetch(`${url}/auth/v1/health`, { headers: { apikey: publishable } });
      auth = res.ok ? (await res.json())?.version : undefined;
    } catch {
      auth = undefined;
    }
  }
  return { auth, postgres: process.env.PRODUCTION_POSTGRES_VERSION };
}

async function main() {
  // A test may point at a planted file; CI reads the repo's.
  const file = process.env.SERVICE_VERSIONS_FILE ?? path.join(ROOT, VERSIONS_FILE);
  const versions = readVersions(readFileSync(file, 'utf8'));
  const [command] = process.argv.slice(2);

  if (command === 'write') {
    const dir = path.join(ROOT, 'supabase', '.temp');
    mkdirSync(dir, { recursive: true });
    for (const [key, version] of Object.entries(versions)) {
      writeFileSync(path.join(dir, `${key}-version`), version);
    }
    console.log(`override files written: ${JSON.stringify(versions)}`);
    return;
  }

  if (command === 'running') {
    const images = execFileSync(
      'docker',
      ['ps', '--filter', `label=com.supabase.cli.project=${PROJECT}`, '--format', '{{.Image}}'],
      { encoding: 'utf8' }
    )
      .split('\n')
      .filter(Boolean);
    for (const image of images.filter((i) => Object.values(IMAGES).some((x) => i.includes(x)))) {
      console.log(`running: ${image}`);
    }
    const problems = compareRunning(versions, images);
    if (problems.length > 0) fail(problems);
    console.log(`the running stack matches ${VERSIONS_FILE}`);
    return;
  }

  if (command === 'production') {
    const theirs = await production();
    console.log(`production: Auth ${theirs.auth}, ${theirs.postgres}`);
    console.log(`local/CI:   Auth ${versions.gotrue}, Postgres ${versions.postgres}`);
    console.log(
      `PostgREST:  pinned at ${versions.rest}; production's is compared by hand (no public way to read it)`
    );
    const problems = compareProduction(versions, theirs);
    if (problems.length > 0) fail(problems);
    console.log(
      'production and the local stack agree (Auth within a minor, Postgres on the same major)'
    );
    return;
  }

  throw new Error('usage: service-versions.mjs write | running | production');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
