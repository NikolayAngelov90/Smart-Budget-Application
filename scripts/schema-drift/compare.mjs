#!/usr/bin/env node
/**
 * Schema drift check — compares PRODUCTION's catalog against the catalog the
 * migrations produce, and fails on anything not acknowledged in
 * supabase/schema-drift-allowlist.json.
 *
 *   node scripts/schema-drift/compare.mjs <production.tsv> <migrations.tsv>
 *
 * Both files are produced by scripts/schema-drift/dump-catalog.sql — ONE query
 * file run against both databases, so a difference cannot originate in how each
 * side was read.
 *
 * ============================================================================
 * WHY THIS EXISTS
 * ============================================================================
 * Nothing compared these two before. That is how both of the vulnerabilities
 * found on 2026-09-24 stayed invisible — one of them for six months:
 *
 *   household_members carried a policy that migration 020 explicitly DROPS,
 *   with the reason written in 020 itself: a blanket WITH CHECK (user_id =
 *   auth.uid()) lets any authenticated user insert themselves into ANY
 *   household_id and self-join as admin.
 *
 *   categories was MISSING the trg_category_visibility_owner trigger that
 *   migration 023 creates, whose whole purpose is to stop a household member
 *   changing a co-member's category visibility through the raw REST path.
 *
 * Neither is discoverable by reading the repository, because the repository is
 * correct in both cases. Only a comparison finds them.
 *
 * ============================================================================
 * STATED NON-GOAL: THIS NEVER CONSULTS supabase_migrations.schema_migrations
 * ============================================================================
 * The ledger is unreliable in BOTH directions in this project, so a "faster"
 * ledger comparison is not an available optimisation:
 *
 *   012_detected_subscriptions is RECORDED as applied and did NOTHING — it opens
 *   with CREATE TABLE IF NOT EXISTS against a table that already existed, so
 *   none of its columns landed, including a NOT NULL currency column the write
 *   path depends on.
 *
 *   20260924100000 (the security fix above) is EFFECTIVE in production and NOT
 *   RECORDED, because it was applied as raw SQL.
 *
 * Recorded and inert; effective and unrecorded. Catalogs only.
 *
 * ============================================================================
 * THE TWO DIRECTIONS ARE NOT EQUALLY SERIOUS
 * ============================================================================
 * PRODUCTION_ONLY — production has an object the migrations do not.
 *   HARD FAIL, always. Nothing in the repo explains it and nobody would find it
 *   by reading code. This is the direction both vulnerabilities arrived by.
 *
 * MIGRATIONS_ONLY — the migrations have an object production does not.
 *   PENDING, with an age. This is the normal state of every migration between
 *   being written and being applied, so failing on it would turn every migration
 *   PR red for doing exactly what a migration PR does — and a check that is red
 *   by design gets switched off. It becomes a FAILURE once it is older than
 *   PENDING_MAX_DAYS.
 *
 * MODIFIED — present on both sides and different. Hard fail unless allowlisted.
 */
import { readFileSync } from 'node:fs';

/**
 * How long an unapplied migration object may stay pending before it fails.
 *
 * SEVEN DAYS, and the reasoning matters more than the number. Migrations in this
 * project are supposed to deploy on merge (#39), so the honest expectation is
 * minutes — but in practice several have been applied by hand, including the two
 * on 2026-09-24. A day or two therefore has to be routine, or the check punishes
 * the normal path. Seven days is longer than any legitimate apply-after-merge gap
 * and shorter than the three weeks that actually elapsed while a dead cron went
 * unnoticed, so "unapplied and forgotten" surfaces inside one working week.
 *
 * Age is measured from the migration FILE's first commit on the current branch's
 * history, not from the check's run date — so a migration still in a PR is
 * simply pending and can never be overdue.
 */
const PENDING_MAX_DAYS = 7;

const [prodPath, migPath, newestMigrationEpoch] = process.argv.slice(2);
if (!prodPath || !migPath) {
  console.error(
    'usage: compare.mjs <production.tsv> <migrations.tsv> [newest-migration-epoch-seconds]'
  );
  process.exit(2);
}

// SCHEMA_DRIFT_ALLOWLIST exists so this script's own tests can exercise
// allowlist-dependent paths (an expected_skew, a raised floor) without editing
// the real file every other test depends on. The workflow never sets it; if it
// ever appears in a workflow, that is a permissive allowlist smuggled past
// review and should be read as one.
const allowlistPath = process.env.SCHEMA_DRIFT_ALLOWLIST
  ? new URL(`file://${process.env.SCHEMA_DRIFT_ALLOWLIST.replace(/\\/g, '/')}`)
  : new URL('../../supabase/schema-drift-allowlist.json', import.meta.url);
const allowlist = JSON.parse(readFileSync(allowlistPath, 'utf8'));

/** Parse a dump into kind -> Map(key -> full record line). */
function parse(path) {
  const byKind = new Map();
  const text = readFileSync(path, 'utf8');
  let lines = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split('\t');
    const kind = parts[0];
    if (!/^[A-Z-]+$/.test(kind)) continue; // psql noise, banners, NOTICEs
    lines++;
    if (!byKind.has(kind)) byKind.set(kind, new Map());
    // Key = everything that IDENTIFIES the object; value = the whole record, so a
    // same-key different-value pair is a MODIFIED rather than a pair of adds.
    const keyLen = {
      TABLE: 1,
      COLUMN: 1,
      RLS: 1,
      POLICY: 3,
      TGRANT: 3,
      'TGRANT-DEFAULT': 1,
      CGRANT: 4,
      FUNCTION: 1,
      TRIGGER: 2,
      SETTING: 1,
      DBPROPS: 1,
      EXTENSION: 1,
      ROLESETTING: 1,
      FOWNER: 1,
      FGRANT: 3,
      CONSTRAINT: 2,
      INDEX: 2,
      ROLE: 1,
      DEFACL: 4,
    }[kind];
    const key = parts.slice(1, 1 + (keyLen ?? parts.length - 1)).join('\t');
    byKind.get(kind).set(key, parts.slice(1).join('\t'));
  }
  return { byKind, lines };
}

const prod = parse(prodPath);
const mig = parse(migPath);

// ============================================================================
// NON-VACUITY — FIRST-CLASS, CHECKED BEFORE ANY COMPARISON, AND IN TWO PARTS
// ============================================================================
// A diff over two empty catalogs reports "no drift". That is the exact failure
// mode this project hit three times in one week: a lint rule reporting 0
// violations because nothing invoked it, an RLS mutation that would have passed
// against the wrong database, and a clock parameter no caller passed.
//
// WHY TWO PARTS, AND NOT JUST FLOORS. On 2026-10-08 the TGRANT floor fired on a
// run with NO drift: revoking anon's write grants removed 97 grant entries, both
// catalogs read 293, and a floor of 300 refused to proceed. It fired correctly by
// its own rule and wrongly by its purpose, because
//
//   AN ABSOLUTE FLOOR CANNOT TELL A TRUNCATED READ FROM A LEGITIMATE SHRINKAGE.
//
// Re-deriving the number works once and leaves a maintenance step behind that
// nobody will remember, so the floor goes stale upward until the next revoke
// trips it again. The better signal was already sitting in the output: THE TWO
// SIDES AGREED. Production read 293 and the migrations read 293, and a truncated
// read on one side would have to be truncated identically on the other to pass
// that check — which a partial failure cannot do.
//
// So:
//   PART 1  a LOW absolute floor, which catches TOTAL failure — both sides
//           return nothing and agree trivially.
//   PART 2  CROSS-SIDE AGREEMENT IN MAGNITUDE, which catches PARTIAL truncation
//           on one side — the case an absolute floor was never able to see.
//
// That turns a number requiring maintenance into a property that holds however
// the catalog grows or shrinks.
//
// WHAT PART 1 STILL EARNS ITS HEIGHT FOR, stated rather than left implied: a
// SYMMETRIC truncation — the same bug shortening BOTH reads by the same amount,
// e.g. a stray LIMIT in dump-catalog.sql — agrees perfectly and is invisible to
// part 2. Only an absolute floor can see it, and only if the floor is high
// enough to be above the truncated value. That is the deliberate reason the
// TGRANT floor is left at 200 against a true 293 rather than dropped to 50: the
// remaining maintenance tail is bought knowingly, for the one failure mode
// agreement cannot cover.
const FLOOR_KINDS = {
  tables: 'TABLE',
  columns: 'COLUMN',
  policies: 'POLICY',
  functions: 'FUNCTION',
  triggers: 'TRIGGER',
  table_grant_entries: 'TGRANT',
  column_grant_entries: 'CGRANT',
  function_owners: 'FOWNER',
  function_grant_entries: 'FGRANT',
  constraints: 'CONSTRAINT',
  indexes: 'INDEX',
  roles: 'ROLE',
  default_privilege_entries: 'DEFACL',
};
const floors = allowlist.non_vacuity_floors ?? {};
const counts = Object.fromEntries(
  Object.entries(FLOOR_KINDS).map(([name, kind]) => [
    name,
    { kind, p: prod.byKind.get(kind)?.size ?? 0, m: mig.byKind.get(kind)?.size ?? 0 },
  ])
);

let vacuous = false;
const floorReport = [];
for (const [name, { kind, p, m }] of Object.entries(counts)) {
  const min = floors[name];
  if (typeof min !== 'number') continue;
  const bad = p < min || m < min;
  if (bad) vacuous = true;
  floorReport.push(
    `  ${bad ? 'BELOW FLOOR' : 'ok         '} ${kind.padEnd(16)} floor=${String(min).padEnd(5)} production=${String(p).padEnd(5)} migrations=${m}`
  );
}

console.log('=== non-vacuity part 1: absolute floors (total failure) ===');
console.log(floorReport.join('\n'));
if (vacuous) {
  console.error('');
  console.error('HARD FAILURE: a catalog returned fewer objects than its floor.');
  console.error('This is NOT "no drift" — it means one side was read incompletely');
  console.error('(bad credentials, a truncated dump, a stack that did not finish');
  console.error('migrating) and any comparison over it is meaningless.');
  console.error('');
  console.error('BEFORE RE-DERIVING THE FLOOR: check whether the count dropped');
  console.error('because a migration legitimately removed objects. Verify the new');
  console.error('count against the live catalog with the query in dump-catalog.sql,');
  console.error('and only then change the number — see the allowlist for the rule.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// PART 2 — cross-side agreement in magnitude.
// ---------------------------------------------------------------------------
// The allowance is `max(slack_abs, slack_relative * larger side)`. Both terms
// are needed: a purely relative allowance is hair-triggered on small kinds
// (TRIGGER is 13, so one pending trigger is 7.7%), and a purely absolute one is
// far too loose on COLUMN at 212.
//
// A legitimately LARGE pending migration can trip this, and that is intended:
// at that point a human confirms the shortfall is a migration rather than a
// short read. It is cleared the way every other known difference here is — an
// `expected_skew` entry in the allowlist, which carries a reason and an exit.
const agreement = allowlist.cross_side_agreement ?? {};
const slackAbs = typeof agreement.slack_abs === 'number' ? agreement.slack_abs : 10;
const slackRel = typeof agreement.slack_relative === 'number' ? agreement.slack_relative : 0.1;
const expectedSkew = agreement.expected_skew ?? {};

let disagrees = false;
const agreementReport = [];
for (const [name, { kind, p, m }] of Object.entries(counts)) {
  const diff = Math.abs(p - m);
  const allowed = Math.max(slackAbs, Math.round(slackRel * Math.max(p, m)));
  const waiver = expectedSkew[name];
  const waived = typeof waiver === 'number' && diff <= waiver;
  const bad = diff > allowed && !waived;
  if (bad) disagrees = true;
  const label = bad ? 'DISAGREE   ' : waived ? 'WAIVED     ' : 'ok         ';
  agreementReport.push(
    `  ${label} ${kind.padEnd(16)} production=${String(p).padEnd(5)} migrations=${String(m).padEnd(5)} diff=${String(diff).padEnd(4)} allowed=${allowed}${waived ? ` (waived up to ${waiver})` : ''}`
  );
}

console.log('');
console.log('=== non-vacuity part 2: cross-side agreement (partial truncation) ===');
console.log(agreementReport.join('\n'));
if (disagrees) {
  console.error('');
  console.error('HARD FAILURE: the two catalogs disagree in MAGNITUDE, not just in');
  console.error('content. One side is missing a large share of a kind, which is what');
  console.error('a partially truncated read looks like — and unlike a total failure,');
  console.error('it passes every absolute floor.');
  console.error('');
  console.error('A truncated PRODUCTION read is the dangerous direction: every missing');
  console.error('object reads as MIGRATIONS_ONLY, which is "pending", which passes.');
  console.error('');
  console.error('If the gap is a real migration rather than a short read, record it as');
  console.error('`cross_side_agreement.expected_skew` in the allowlist, with a reason');
  console.error('and a resolves_when, and delete the entry once it is applied.');
  process.exit(1);
}

// ============================================================================
// SERVER VERSION — AN EXPLICIT ASSERTION, NOT AN INFERENCE
// ============================================================================
// This exists because the FIRST version mismatch was found by accident. Local 15
// against production 17 surfaced as 52 phantom grant differences, because PG17
// happened to add the MAINTAIN privilege and aclexplode happened to show it. A
// version difference that changed BEHAVIOUR without changing the catalog's shape
// would have been invisible to the same check — and "the RLS suite tests a
// different database from production" has now been true three times, for three
// unrelated causes, each found separately and each by accident.
//
// Absence is as fatal as a mismatch: if the version record is missing from either
// dump, the assertion did not run, and an assertion that cannot fail is not one.
//
// MAJOR AND MINOR ARE NOT THE SAME FINDING, AND THE DIFFERENCE IS WHERE THEY SIT.
// This assertion originally aborted on ANY difference, before the comparison. On
// 2026-10-01 the Supabase CLI's Postgres image moved 17.6 -> 17.11 while
// production stayed on 17.6, and the check then failed three days running
// WITHOUT COMPARING A SINGLE CATALOG OBJECT. An assertion placed before the work
// converts any false positive on the assertion into total blindness.
//
// So:
//   MAJOR mismatch -> abort HERE. Privilege sets, default rendering and system
//     views change between majors, so the comparison below would be garbage, and
//     printing garbage is worse than printing nothing.
//   MINOR mismatch -> run the comparison, report its findings, and fail at the
//     END. Minor releases do not change catalog structure, so the comparison is
//     meaningful and must run. It still fails, because a green run with a
//     warning in it is a green run and nobody reads one.
function versionOf(side) {
  return side.byKind.get('SETTING')?.get('server_version_num')?.split('\t')[1];
}
const prodVer = versionOf(prod);
const migVer = versionOf(mig);

console.log('');
console.log('=== server version');
if (!prodVer || !migVer) {
  console.error(`  production=${prodVer ?? 'MISSING'}  migrations=${migVer ?? 'MISSING'}`);
  console.error('');
  console.error('HARD FAILURE: server_version_num is missing from a dump, so the');
  console.error('version assertion did not run. An assertion that cannot fail is not');
  console.error('an assertion — fix the dump rather than proceeding.');
  process.exit(1);
}
const majorOf = (n) => Math.floor(Number(n) / 10000);
// The dotted form is derived FROM the compared number rather than read from the
// server_version string the dump also carries: a display that trusts a different
// field from the one the assertion compares can tell a story the assertion
// contradicts. (PG10+ numbering: major * 10000 + minor.)
const pretty = (n) => `${majorOf(n)}.${Number(n) % 10000} (${n})`;
console.log(`  production  ${pretty(prodVer)}`);
console.log(`  migrations  ${pretty(migVer)}`);

/** Set when the majors agree and the minors do not; failed at the END, not here. */
let minorMismatch = null;

if (majorOf(prodVer) !== majorOf(migVer)) {
  console.error('');
  console.error(
    `HARD FAILURE: Postgres version mismatch — local ${pretty(migVer)}, production ${pretty(prodVer)}.`
  );
  console.error('');
  console.error('Every catalog comparison below is unreliable while this holds: privilege');
  console.error('sets, default rendering and system views all change between majors.');
  console.error('More importantly the RLS suite raises this same stack, so it would be');
  console.error('proving isolation against a different major version from the one serving');
  console.error('users.');
  console.error('');
  console.error('Fix: set major_version in supabase/config.toml to match production.');
  process.exit(1);
} else if (prodVer !== migVer) {
  minorMismatch = `local ${pretty(migVer)}, production ${pretty(prodVer)}`;
  console.log('');
  console.log(`  MINOR MISMATCH — ${minorMismatch}`);
  console.log('  The comparison below RUNS and its findings stand: minor Postgres');
  console.log('  releases do not change catalog structure. This run fails at the END');
  console.log('  rather than here, so a patch bump costs a red run and not a blind one.');
} else {
  console.log('  match');
}

// ============================================================================
// THE COMPARISON
// ============================================================================
const allowed = new Map((allowlist.allowed_drift ?? []).map((e) => [e.id, e]));
const matchedAllowlistIds = new Set();

/** An allowlist entry matches a finding when its `object` names the same thing. */
function findAllowance(kind, key, record) {
  const hay = `${kind} ${key} ${record}`.toLowerCase();
  for (const e of allowed.values()) {
    // `match` is an EXPLICIT list of required substrings, stated by whoever wrote
    // the entry. It is deliberately NOT derived from the prose `object` field: an
    // earlier version tokenised that, so words like "predicate" and "differs"
    // became requirements no catalog row could satisfy - every entry matched
    // nothing, and the test asserting "an allowlisted item stays green" passed
    // because the finding was non-fatal anyway rather than because it matched.
    const needles = Array.isArray(e.match) ? e.match : null;
    if (!needles || !needles.length) continue;
    if (needles.every((t) => hay.includes(String(t).toLowerCase()))) {
      matchedAllowlistIds.add(e.id);
      return e;
    }
  }
  return null;
}

const findings = {
  PRODUCTION_ONLY: [],
  MIGRATIONS_ONLY: [],
  PRODUCTION_LACKS: [],
  MODIFIED: [],
  COSMETIC: [],
};

// Environment kinds are owned by the ENVIRONMENT AXES section below and by the
// version assertion above. Leaving them in the generic loop would ALSO fail them
// as MODIFIED, so a reported-not-failed axis would be reported and failed.
const ENV_KINDS = new Set(['SETTING', 'DBPROPS', 'EXTENSION', 'ROLESETTING']);

// "In the migrations, not yet in production" is PENDING because a migration that
// adds an object waits for its apply. No migration changes the app roles or the
// default privileges, so for these kinds a missing production record is not a
// migration in flight: it is production changing under us (Supabase stopping the
// default grants on new tables, a role losing an attribute). It fails at once,
// not after the pending age gate.
const NO_PENDING_KINDS = new Set(['ROLE', 'DEFACL']);
const kinds = new Set([...prod.byKind.keys(), ...mig.byKind.keys()]);
for (const kind of [...kinds].sort()) {
  if (ENV_KINDS.has(kind)) continue;
  const p = prod.byKind.get(kind) ?? new Map();
  const m = mig.byKind.get(kind) ?? new Map();
  for (const [key, rec] of p) {
    if (!m.has(key)) findings.PRODUCTION_ONLY.push({ kind, key, rec });
    else if (m.get(key) !== rec) {
      // FUNCTION carries raw and normalised hashes; the pair classifies.
      if (kind === 'FUNCTION') {
        const pf = rec.split('\t');
        const mf = m.get(key).split('\t');
        const rawDiffers = pf[1] !== mf[1];
        const normDiffers = pf[2] !== mf[2];
        const secDiffers = pf[3] !== mf[3] || pf[4] !== mf[4];
        if (rawDiffers && !normDiffers && !secDiffers) {
          findings.COSMETIC.push({ kind, key, rec, other: m.get(key) });
          continue;
        }
      }
      findings.MODIFIED.push({ kind, key, rec, other: m.get(key) });
    }
  }
  for (const [key, rec] of m) {
    if (p.has(key)) continue;
    if (NO_PENDING_KINDS.has(kind)) findings.PRODUCTION_LACKS.push({ kind, key, rec });
    else findings.MIGRATIONS_ONLY.push({ kind, key, rec });
  }
}

// ============================================================================
// REPORT
// ============================================================================
let hardFailures = 0;
let pending = 0;
let cosmetic = 0;

// `mode` decides which counter a non-allowlisted item feeds, and the counters are
// NOT interchangeable. COSMETIC previously shared the `pending` branch with
// MIGRATIONS_ONLY, so a function whose raw text differed while its normalised
// body matched was counted as pending, described as "not yet in production", and
// then reported by the age gate as "absent from production" — three false
// statements about an object that is present on both sides and behaves
// identically. Found 2026-10-03, on the first run of the comparison the version
// abort had been skipping: patch_user_preferences and record_feature_activity,
// both present in both catalogs.
function emit(bucket, label, mode) {
  const items = findings[bucket];
  console.log('');
  console.log(`=== ${label} (${items.length})`);
  if (!items.length) {
    console.log('  none');
    return;
  }
  for (const f of items) {
    const a = findAllowance(f.kind, f.key, f.rec);
    if (a) {
      console.log(`  ALLOWED  ${f.kind} ${f.key}`);
      console.log(`           allowlist id: ${a.id}`);
      console.log(`           resolves when: ${a.resolves_when}`);
      continue;
    }
    if (mode === 'fatal') {
      hardFailures++;
      console.log(`  FAIL     ${f.kind} ${f.key}`);
      if (bucket === 'PRODUCTION_LACKS') {
        console.log(`           production : (absent)`);
        console.log(`           migrations : ${f.rec}`);
      } else {
        console.log(`           production : ${f.rec}`);
        if (f.other !== undefined) console.log(`           migrations : ${f.other}`);
      }
      console.log(`           DIRECTION  : ${bucket}`);
    } else if (mode === 'pending') {
      pending++;
      console.log(`  PENDING  ${f.kind} ${f.key}`);
      console.log(`           in the migrations, not yet in production`);
    } else {
      cosmetic++;
      console.log(`  COSMETIC ${f.kind} ${f.key}`);
      console.log(`           raw text differs; normalised body and security`);
      console.log(`           attributes are identical, so behaviour does not.`);
    }
  }
}

// ENVIRONMENT AXES — reported, not failed. The deliverable here is the
// classification: most of these cannot affect what the RLS suite proves, one or
// two can, and the ones that can should be NAMED rather than discovered by
// accident a fourth time. server_version_num is excluded because it is already a
// hard assertion above.
{
  const envKinds = ['SETTING', 'DBPROPS', 'EXTENSION', 'ROLESETTING'];
  const rows = [];
  for (const kind of envKinds) {
    const p = prod.byKind.get(kind) ?? new Map();
    const m = mig.byKind.get(kind) ?? new Map();
    for (const key of new Set([...p.keys(), ...m.keys()])) {
      if (kind === 'SETTING' && (key === 'server_version_num' || key === 'server_version'))
        continue;
      const pv = p.get(key);
      const mv = m.get(key);
      if (pv !== mv) rows.push({ kind, key, pv: pv ?? '(absent)', mv: mv ?? '(absent)' });
    }
  }
  console.log('');
  console.log(`=== ENVIRONMENT AXES THAT DIFFER (${rows.length}) — reported, not failed`);
  if (!rows.length) console.log('  none');
  for (const r of rows) {
    console.log(`  ${r.kind} ${r.key}`);
    console.log(`    production : ${r.pv}`);
    console.log(`    migrations : ${r.mv}`);
  }
}

emit('PRODUCTION_ONLY', 'PRODUCTION HAS OBJECTS THE MIGRATIONS DO NOT — hard fail', 'fatal');
emit('MODIFIED', 'PRESENT ON BOTH SIDES AND DIFFERENT — hard fail', 'fatal');
emit(
  'PRODUCTION_LACKS',
  'PRODUCTION LACKS A ROLE OR DEFAULT PRIVILEGE THE MIGRATIONS HAVE — hard fail',
  'fatal'
);
emit('MIGRATIONS_ONLY', 'IN THE MIGRATIONS, NOT YET IN PRODUCTION — pending', 'pending');
emit('COSMETIC', 'FUNCTION TEXT DIFFERS, BEHAVIOUR DOES NOT — cosmetic', 'cosmetic');

// Stale allowlist entries: an entry that no longer matches anything is resolved
// drift left behind, and a resolved item in an allowlist becomes permanent noise.
const stale = [...allowed.keys()].filter((id) => !matchedAllowlistIds.has(id));
console.log('');
console.log(`=== allowlist hygiene`);
console.log(
  `  entries: ${allowed.size}   matched: ${matchedAllowlistIds.size}   unmatched: ${stale.length}`
);
for (const id of stale) {
  console.log(`  UNMATCHED  ${id}`);
  console.log(`             This drift no longer exists. DELETE THE ENTRY — a resolved`);
  console.log(`             item left in an allowlist becomes permanent noise, and noise`);
  console.log(`             is how allowlists stop being read.`);
}

// ---------------------------------------------------------------------------
// THE PENDING AGE GATE
// ---------------------------------------------------------------------------
// Pending is routine; pending and FORGOTTEN is a finding. A catalog object cannot
// be traced back to the migration file that defines it, so age is measured from
// the NEWEST migration file's commit time: if the most recent migration is older
// than PENDING_MAX_DAYS and production still lacks objects the migrations define,
// this is not a deploy in flight.
let pendingOverdue = false;
if (pending > 0 && newestMigrationEpoch) {
  const ageDays = (Date.now() / 1000 - Number(newestMigrationEpoch)) / 86400;
  console.log('');
  console.log('=== pending age');
  // The DATE is printed, not only the age. The epoch is computed by the caller,
  // and on 2026-10-03 it was found to be the tip commit's timestamp rather than
  // any migration's: under a shallow checkout `git log -1 -- <file>` has only one
  // commit to attribute every file to. An age in days alone looked plausible
  // throughout; the date would have named the wrong commit on sight.
  const asOf = new Date(Number(newestMigrationEpoch) * 1000).toISOString().slice(0, 19);
  console.log(`  epoch given: ${newestMigrationEpoch} (${asOf}Z)`);
  console.log(
    `  newest migration file is ${ageDays.toFixed(1)} days old; threshold ${PENDING_MAX_DAYS}`
  );
  if (ageDays > PENDING_MAX_DAYS) {
    pendingOverdue = true;
    console.log(`  OVERDUE - ${pending} object(s) the migrations define are still absent`);
    console.log(`  from production, and no migration has landed in ${PENDING_MAX_DAYS} days.`);
    console.log('  Either apply them, or allowlist them with a resolves_when.');
  } else {
    console.log('  within threshold - a deploy in flight looks exactly like this');
  }
}

console.log('');
console.log('================ RESULT ================');
console.log(`hard failures : ${hardFailures}`);
console.log(
  `pending       : ${pending}   (fail once older than ${PENDING_MAX_DAYS} days — see PENDING_MAX_DAYS)`
);
console.log(`cosmetic      : ${cosmetic}   (reported, never failed, never counted as pending)`);
console.log(`unmatched allowlist entries: ${stale.length}`);
console.log(`postgres      : ${minorMismatch ? `MINOR MISMATCH — ${minorMismatch}` : 'match'}`);

// EVERY reason is stated before exiting. The previous shape returned on the
// first one, so a run that was both overdue AND drifted reported only the
// earlier of the two — and whichever got fixed first, the second arrived as a
// fresh surprise. Reporting is the cheap half of a check, and also the half
// that decides whether the expensive half gets read.
const reasons = [];

if (pendingOverdue) {
  reasons.push(`DRIFT CHECK FAILED: pending objects are overdue (> ${PENDING_MAX_DAYS} days).`);
}

if (hardFailures > 0) {
  reasons.push(
    `DRIFT CHECK FAILED: ${hardFailures} unacknowledged difference(s).\n` +
      'Either fix the difference, or add it to supabase/schema-drift-allowlist.json\n' +
      'WITH a resolves_when — an entry with no exit is a permanent exemption\n' +
      'pretending to be a temporary one.'
  );
}

if (minorMismatch) {
  reasons.push(
    `DRIFT CHECK FAILED: Postgres minor-version mismatch — ${minorMismatch}.\n` +
      'The comparison above RAN and its findings stand; this failure is about the\n' +
      'PAIR, not about the schema. Both sides are pinned, so only two things cause\n' +
      'it:\n' +
      '  production moved -> update the pin in BOTH .github/workflows/schema-drift.yml\n' +
      '                      and .github/workflows/rls.yml, to the Supabase CLI release\n' +
      '                      carrying that minor — the RLS suite raises this same stack\n' +
      '                      and must not validate against a different one.\n' +
      '  our pin moved    -> someone changed it, or left it as `latest`. Put it back.\n' +
      'It fails rather than warning because a green run with a warning in it is a\n' +
      'green run, and nobody reads one.'
  );
}

if (reasons.length > 0) {
  for (const reason of reasons) {
    console.error('');
    console.error(reason);
  }
  process.exit(1);
}
console.log('');
console.log('DRIFT CHECK PASSED.');
process.exit(0);
