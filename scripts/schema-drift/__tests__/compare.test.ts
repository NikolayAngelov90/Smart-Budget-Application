/**
 * @jest-environment node
 */

/**
 * The drift check's own guard.
 *
 * WHY IT IS TESTED WITH FIXTURES RATHER THAN AGAINST A DATABASE. The real run in
 * CI proves the check works against the live pair. It cannot prove the check
 * FAILS when it should, because that would mean introducing real drift into
 * production. So the direction that matters — does it go red — is mutation-tested
 * here against synthetic catalogs, where a difference can be planted exactly.
 *
 * The three things a drift check can get wrong, each asserted:
 *   1. pass when production has something the migrations do not  (the direction
 *      both 2026-09-24 vulnerabilities arrived by)
 *   2. fail on an acknowledged difference (which gets the check disabled)
 *   3. pass while comparing nothing (a truncated or unauthenticated read)
 *
 * MUTATION RECORD. #64 claimed "13 guards, mutation-tested both directions" and
 * gave a count of guards with no result per guard. That is a verdict, not a
 * measurement, so on 2026-10-04 it was re-run properly: one mutation per guard,
 * through `scripts/mutation-harness.py` with `../mutations.json`, verdict derived
 * from the tally. Reproduce with:
 *
 *   python scripts/mutation-harness.py scripts/schema-drift \
 *          scripts/schema-drift/mutations.json
 *
 *   G1  floors: a below-floor catalog is never vacuous        1 of 26
 *   G2  version: a missing version record is skipped          1 of 26
 *   G3  version: drop the MAJOR abort                         2 of 26
 *   G4  version: ANY mismatch aborts before the comparison    3 of 26
 *   G5  version: a MINOR mismatch warns but does not fail     2 of 26
 *   G6  PRODUCTION_ONLY is pending rather than fatal          2 of 26
 *   G7  MODIFIED is pending rather than fatal                 7 of 26
 *   G8  COSMETIC classification removed                       3 of 26
 *   G9  security attributes ignored when classifying          2 of 26
 *   G10 COSMETIC counted as pending again                     1 of 26
 *   G11 allowlist matches EVERYTHING (tokens ignored)        11 of 26
 *   G12 allowlist matches NOTHING                             1 of 26
 *   G13 environment kinds fall into the generic diff          1 of 26
 *   G14 age gate: drop the epoch's resolved date              1 of 26
 *   G15 age gate: never overdue                               1 of 26
 *
 * 2026-12-16, the blind-spot kinds, through the same harness (42 tests):
 *   G16 roles and default privileges become pending again       1 of 42
 *   G17 the ROLE floor is not checked                         1 of 42
 *   G18 constraints keyed by the whole record                 2 of 42
 *   G19 indexes keyed by the whole record                     1 of 42
 *   G20 the PRODUCTION_LACKS findings are never reported      1 of 42
 * G18 and G19 were GREEN on the first run: a re-keyed change still failed, as an
 * add plus a removal, and the must-finds only looked for a section heading that is
 * printed either way. They now require the finding's DIRECTION to be MODIFIED.
 *
 * THE RE-RUN FOUND TWO GUARDS NO TEST COVERED. Both passed through a different
 * code path than the one they named — the same defect as #64's own allowlist
 * test, in the suite that was written to fix it:
 *
 *   G1 was GREEN. The two floor tests assert `BELOW FLOOR` and `HARD FAILURE`,
 *   but `BELOW FLOOR` is pushed into the report whether or not it fails the run,
 *   and a truncated fixture also loses its trailing SETTING rows so the VERSION
 *   assertion supplied both the `HARD FAILURE` string and the exit of 1. The
 *   non-vacuity floors — this check's own anti-vacuity mechanism — were
 *   themselves not covered by a discriminating test.
 *
 *   G9 was GREEN. `secDiffers` could be replaced with `false` with all 22 tests
 *   still passing, because the search_path fixture leaves the raw hash equal, so
 *   the cosmetic branch is unreachable and the row lands in MODIFIED regardless.
 *   The case that needs it — raw text changed, normalised body identical,
 *   SECURITY DEFINER or search_path moved — was untested, and would have been
 *   classified COSMETIC and passed. Four tests were added; both now redden.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(process.cwd(), 'scripts', 'schema-drift', 'compare.mjs');

/**
 * A catalog large enough to clear the allowlist's non-vacuity floors, so a test
 * about DRIFT is never accidentally a test about the floors.
 *
 * The floor VALUES are deliberately not restated here. They were, and the
 * restatement went stale twice without anything noticing: it still said
 * `CGRANT 1200` long after that floor was corrected to 8 (it had been derived
 * from a different query), and it said `TGRANT 300` after the anon-write revoke
 * took the real count to 293 and the floor to 200. A comment asserting a number
 * is not a check on that number. "baseline() clears EVERY non-vacuity floor"
 * below reads the allowlist and asserts it instead.
 */
function baseline(): string[] {
  const lines: string[] = [];
  for (let t = 0; t < 26; t++) {
    const tbl = `t${String(t).padStart(2, '0')}`;
    lines.push(`TABLE\t${tbl}`);
    lines.push(`RLS\t${tbl}\ttrue\tfalse`);
    for (let c = 0; c < 8; c++) {
      lines.push(`COLUMN\t${tbl}.c${c}\tuuid\tfalse\t-`);
    }
    for (let p = 0; p < 3; p++) {
      lines.push(`POLICY\t${tbl}\tpol${p}\tSELECT\tPUBLIC\t(uid = user_id)\tNULL`);
    }
    for (const role of ['anon', 'authenticated']) {
      for (const priv of [
        'SELECT',
        'INSERT',
        'UPDATE',
        'DELETE',
        'REFERENCES',
        'TRIGGER',
        'TRUNCATE',
      ]) {
        lines.push(`TGRANT\t${tbl}\t${role}\t${priv}`);
      }
      for (let c = 0; c < 8; c++) {
        for (const priv of ['SELECT', 'INSERT', 'UPDATE']) {
          lines.push(`CGRANT\t${tbl}\tc${c}\t${role}\t${priv}`);
        }
      }
    }
  }
  for (let f = 0; f < 26; f++) {
    lines.push(`FUNCTION\tpublic.fn${f}()\traw${f}\tnorm${f}\tfalse\tsearch_path=public`);
  }
  for (let g = 0; g < 12; g++) {
    lines.push(`TRIGGER\tt00\ttrg${g}\ttrgmd5${g}`);
  }
  // The blind-spot kinds (2026-12-16), each above its floor.
  for (let f = 0; f < 40; f++) {
    lines.push(`FOWNER\tpublic.fn${f}()\tpostgres`);
    lines.push(`FGRANT\tpublic.fn${f}()\tservice_role\tEXECUTE`);
    lines.push(`FGRANT\tpublic.fn${f}()\tauthenticated\tEXECUTE`);
  }
  for (let t = 0; t < 26; t++) {
    const tbl = `t${String(t).padStart(2, '0')}`;
    lines.push(`CONSTRAINT\t${tbl}\t${tbl}_pkey\tp\tPRIMARY KEY (c0)`);
    lines.push(
      `CONSTRAINT\t${tbl}\t${tbl}_c1_fkey\tf\tFOREIGN KEY (c1) REFERENCES t00(c0) ON DELETE CASCADE`
    );
    lines.push(`CONSTRAINT\t${tbl}\t${tbl}_c2_check\tc\tCHECK ((c2 >= 0))`);
    lines.push(`CONSTRAINT\t${tbl}\t${tbl}_c3_key\tu\tUNIQUE (c3)`);
    for (let i = 0; i < 3; i++) {
      lines.push(
        `INDEX\t${tbl}\tidx_${tbl}_${i}\tCREATE INDEX idx_${tbl}_${i} ON public.${tbl} USING btree (c${i})`
      );
    }
  }
  for (const role of ['anon', 'authenticated', 'service_role', 'authenticator', 'schema_reader']) {
    const login = role === 'authenticator';
    lines.push(
      `ROLE\t${role}\tlogin=${login} inherit=true bypassrls=${role === 'service_role'} super=false createrole=false createdb=false replication=false connlimit=-1\t${login ? 'anon,authenticated,service_role' : '(none)'}`
    );
  }
  for (const objtype of ['r', 'S', 'f']) {
    for (const role of ['postgres', 'anon', 'authenticated', 'service_role']) {
      for (const priv of [
        'SELECT',
        'INSERT',
        'UPDATE',
        'DELETE',
        'REFERENCES',
        'TRIGGER',
        'TRUNCATE',
      ]) {
        lines.push(`DEFACL\tpostgres\t${objtype}\t${role}\t${priv}`);
      }
    }
  }
  // Environment records. server_version_num is REQUIRED — the comparator treats
  // its absence as a hard failure, because an assertion that cannot run is not an
  // assertion. Values are production's real ones as of 2026-09-24.
  lines.push('SETTING\tserver_version_num\t170006');
  lines.push('SETTING\tserver_version\t17.6');
  lines.push('SETTING\tsearch_path\t"$user", public, extensions');
  lines.push('SETTING\tTimeZone\tUTC');
  lines.push('SETTING\trow_security\ton');
  lines.push(
    'DBPROPS\tcollation\tencoding=UTF8 collate=en_US.UTF-8 ctype=en_US.UTF-8 locale_provider=i'
  );
  lines.push('EXTENSION\tuuid-ossp\t1.1 schema=extensions');
  lines.push('EXTENSION\tpgcrypto\t1.3 schema=extensions');
  return lines;
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'drift-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Run the comparator; returns { code, out }. Never throws on non-zero.
 *
 * `allowlistPatch` shallow-merges into the REAL allowlist and runs against the
 * merged copy, so a test can add an `expected_skew` or raise a floor without
 * editing the file every other test here depends on.
 */
function run(
  prodLines: string[],
  migLines: string[],
  newestMigrationEpoch?: number,
  allowlistPatch?: Record<string, unknown>
): { code: number; out: string } {
  const p = join(dir, 'production.tsv');
  const m = join(dir, 'migrations.tsv');
  writeFileSync(p, prodLines.join('\n') + '\n');
  writeFileSync(m, migLines.join('\n') + '\n');
  const args = [SCRIPT, p, m];
  if (newestMigrationEpoch !== undefined) args.push(String(newestMigrationEpoch));

  const env = { ...process.env };
  if (allowlistPatch) {
    const real = JSON.parse(
      readFileSync(join(process.cwd(), 'supabase', 'schema-drift-allowlist.json'), 'utf8')
    );
    const patched = join(dir, 'allowlist.json');
    writeFileSync(patched, JSON.stringify({ ...real, ...allowlistPatch }));
    env.SCHEMA_DRIFT_ALLOWLIST = patched;
  }

  try {
    const out = execFileSync('node', args, { encoding: 'utf8', env });
    return { code: 0, out };
  } catch (err) {
    const e = err as { status: number; stdout?: string; stderr?: string };
    return { code: e.status, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

describe('schema drift check — server version', () => {
  it('HARD FAILS on a Postgres major-version mismatch, naming both versions', () => {
    // THE ASSERTION THAT EXISTS BECAUSE THE FIRST MISMATCH WAS FOUND BY ACCIDENT.
    // Local 15 against production 17 surfaced only as 52 phantom grant
    // differences, because PG17 happened to add the MAINTAIN privilege and
    // aclexplode happened to show it. A version difference that changed behaviour
    // without changing the catalog's shape would have been invisible.
    const mig = baseline().map((l) =>
      l === 'SETTING\tserver_version_num\t170006' ? 'SETTING\tserver_version_num\t150008' : l
    );
    const { code, out } = run(baseline(), mig);
    expect(out).toContain('Postgres version mismatch');
    // Both values named: "local 15, production 17" is actionable, "versions
    // differ" sends someone hunting.
    expect(out).toContain('local 15');
    expect(out).toContain('production 17');
    expect(code).toBe(1);
  });

  it('HARD FAILS when the version record is missing, rather than skipping the check', () => {
    // Absence is as fatal as a mismatch. An assertion that silently does not run
    // is the failure mode this project hit three times in one week.
    const prod = baseline().filter((l) => !l.startsWith('SETTING\tserver_version_num'));
    const { code, out } = run(prod, baseline());
    expect(out).toContain('version assertion did not run');
    expect(code).toBe(1);
  });

  /**
   * Replace the version records on one side. The assertion reads ONLY the numeric
   * form, so `dotted` exists for fidelity with a real dump rather than for the
   * comparison — see the note on `pretty` in compare.mjs.
   */
  function withVersion(lines: string[], num: string, dotted: string): string[] {
    return lines.map((l) => {
      if (l === 'SETTING\tserver_version_num\t170006') return `SETTING\tserver_version_num\t${num}`;
      if (l === 'SETTING\tserver_version\t17.6') return `SETTING\tserver_version\t${dotted}`;
      return l;
    });
  }

  it('a MINOR mismatch still RUNS the comparison and reports what it found', () => {
    // THE REGRESSION THAT COST THREE DAYS. On 2026-10-01 the CLI's Postgres image
    // moved 17.6 -> 17.11 while production stayed on 17.6. The assertion sat
    // BEFORE the comparison and aborted, so three consecutive daily runs failed
    // without comparing a single catalog object: production could have grown an
    // open policy on every one of those days and the check would have said
    // nothing. An assertion placed before the work converts any false positive on
    // the assertion into total blindness.
    //
    // So the planted drift here is a PRODUCTION_ONLY policy — the dangerous
    // direction, the one both 2026-09-24 vulnerabilities arrived by — and it must
    // appear in the output DESPITE the version difference.
    const prod = [...baseline(), 'POLICY\tt00\tdanger_open_to_all\tSELECT\tPUBLIC\ttrue\tNULL'];
    const mig = withVersion(baseline(), '170011', '17.11');

    const { code, out } = run(prod, mig);

    // The comparison ran...
    expect(out).toContain('================ RESULT ================');
    // ...and found the thing that matters.
    expect(out).toContain('danger_open_to_all');
    expect(out).toContain('PRODUCTION HAS OBJECTS THE MIGRATIONS DO NOT');
    expect(code).toBe(1);
  });

  it('BOTH results are stated when the schema and the version differ together', () => {
    // "Fail at the end with both results stated." A run that reported only the
    // first reason would get the version pinned, go green on the next run, and
    // the policy would still be there — fixed one surprise into another.
    const prod = [...baseline(), 'POLICY\tt00\tdanger_open_to_all\tSELECT\tPUBLIC\ttrue\tNULL'];
    const mig = withVersion(baseline(), '170011', '17.11');

    const { code, out } = run(prod, mig);

    expect(out).toContain('unacknowledged difference(s)');
    expect(out).toContain('Postgres minor-version mismatch');
    expect(code).toBe(1);
  });

  it('a MINOR mismatch FAILS rather than passing with a warning', () => {
    // Identical catalogs, versions one patch apart. A green run with a warning in
    // it is a green run, and nobody reads one — this project's own rule about a
    // job whose healthy state is indistinguishable from its dead state.
    const { code, out } = run(baseline(), withVersion(baseline(), '170011', '17.11'));

    expect(out).toContain('MINOR MISMATCH');
    expect(out).toContain('local 17.11');
    expect(out).toContain('production 17.6');
    // Named consequence, not a bare mismatch: the reader must know which side to move.
    expect(out).toContain('production moved');
    expect(out).toContain('our pin moved');
    expect(out).not.toContain('DRIFT CHECK PASSED');
    expect(code).toBe(1);
  });

  it('a MAJOR mismatch aborts BEFORE the comparison, on purpose', () => {
    // The other half of the split, and it has to be asserted rather than assumed:
    // across majors the privilege sets and system views differ, so the comparison
    // would be garbage, and printing garbage is worse than printing nothing. If
    // this ever starts reaching the RESULT block, the abort has been lost.
    const { code, out } = run(baseline(), withVersion(baseline(), '150008', '15.8'));

    expect(out).toContain('Postgres version mismatch');
    expect(out).not.toContain('================ RESULT ================');
    expect(code).toBe(1);
  });

  it('reports other environment differences without failing', () => {
    // Classification, not remediation. Most of these cannot affect what the RLS
    // suite proves; the ones that can should be named rather than found by
    // accident a fourth time.
    const mig = baseline().map((l) =>
      l.startsWith('DBPROPS\tcollation')
        ? 'DBPROPS\tcollation\tencoding=UTF8 collate=C ctype=C locale_provider=c'
        : l
    );
    const { code, out } = run(baseline(), mig);
    expect(out).toContain('ENVIRONMENT AXES THAT DIFFER');
    expect(out).toContain('locale_provider');
    expect(out).toContain('DRIFT CHECK PASSED');
    expect(code).toBe(0);
  });
});

describe('schema drift check', () => {
  it('passes when the two catalogs agree', () => {
    // The acceptance condition. If this cannot be made to pass, the check is
    // red on the day it lands and gets disabled within a week.
    const { code, out } = run(baseline(), baseline());
    expect(out).toContain('DRIFT CHECK PASSED');
    expect(code).toBe(0);
  });

  it('FAILS when production has a policy the migrations do not', () => {
    // THE DIRECTION BOTH VULNERABILITIES ARRIVED BY. household_members carried
    // "Users can join as themselves", which migration 020 explicitly drops.
    const prod = baseline();
    prod.push('POLICY\tt00\tUsers can join as themselves\tINSERT\tPUBLIC\tNULL\t(user_id = uid)');
    const { code, out } = run(prod, baseline());
    expect(out).toContain('PRODUCTION HAS OBJECTS THE MIGRATIONS DO NOT');
    expect(out).toContain('Users can join as themselves');
    expect(code).toBe(1);
  });

  it('FAILS when production is missing a trigger the migrations create', () => {
    // The second one: categories lacked trg_category_visibility_owner entirely.
    // Missing-in-production is reported as PENDING by direction, so this asserts
    // the pending path is REACHED rather than the object being silently dropped.
    const mig = baseline();
    mig.push('TRIGGER\tcategories\ttrg_category_visibility_owner\tabc123');
    const { code, out } = run(baseline(), mig);
    expect(out).toContain('IN THE MIGRATIONS, NOT YET IN PRODUCTION');
    expect(out).toContain('trg_category_visibility_owner');
    // Pending is visible but not fatal — a migration between writing and
    // applying is the normal state, and failing on it turns every migration PR
    // red for doing its job.
    expect(code).toBe(0);
  });

  it('FAILS when a policy predicate differs on both sides', () => {
    const prod = baseline();
    const mig = baseline();
    const i = mig.findIndex((l) => l.startsWith('POLICY\tt00\tpol0'));
    mig[i] = 'POLICY\tt00\tpol0\tSELECT\tPUBLIC\t(true)\tNULL';
    const { code, out } = run(prod, mig);
    expect(out).toContain('PRESENT ON BOTH SIDES AND DIFFERENT');
    expect(code).toBe(1);
  });

  it('FAILS when RLS is switched off in production but on in the migrations', () => {
    // A table with perfect policies and RLS disabled has no protection, and the
    // policy list alone cannot show it.
    const prod = baseline().map((l) =>
      l === 'RLS\tt00\ttrue\tfalse' ? 'RLS\tt00\tfalse\tfalse' : l
    );
    const { code, out } = run(prod, baseline());
    expect(out).toContain('PRESENT ON BOTH SIDES AND DIFFERENT');
    expect(code).toBe(1);
  });

  it('classifies a comment-only function difference as COSMETIC, not a failure', () => {
    // raw hash differs, normalised matches, security properties match. This is
    // the real state of patch_user_preferences and record_feature_activity:
    // production's stored body lacks the migration file's inline comments.
    const prod = baseline().map((l) =>
      l.startsWith('FUNCTION\tpublic.fn0()')
        ? 'FUNCTION\tpublic.fn0()\tRAWDIFF\tnorm0\tfalse\tsearch_path=public'
        : l
    );
    const { code, out } = run(prod, baseline());
    expect(out).toContain('BEHAVIOUR DOES NOT');
    expect(code).toBe(0);
  });

  it('FAILS when a function body differs BEHAVIOURALLY', () => {
    // normalised hash differs — that is a real change, never cosmetic.
    const prod = baseline().map((l) =>
      l.startsWith('FUNCTION\tpublic.fn0()')
        ? 'FUNCTION\tpublic.fn0()\tRAWDIFF\tNORMDIFF\tfalse\tsearch_path=public'
        : l
    );
    const { code, out } = run(prod, baseline());
    expect(out).toContain('PRESENT ON BOTH SIDES AND DIFFERENT');
    expect(code).toBe(1);
  });

  it('FAILS when a reformatted function also flips SECURITY DEFINER', () => {
    // FOUND BY AUDIT 2026-10-04. `secDiffers` was not covered by any test:
    // replacing it with `false` left all 22 green.
    //
    // The "search_path pinned on one side only" test below cannot cover it,
    // because its fixture leaves the raw hash equal — so `rawDiffers` is false,
    // the cosmetic branch is unreachable, and the row lands in MODIFIED whether
    // or not security attributes are compared at all.
    //
    // THE CASE THAT NEEDS IT is a function whose raw text changed, whose
    // NORMALISED body is identical, and whose security attributes moved. Without
    // `secDiffers` that is classified COSMETIC and the run stays GREEN — a
    // SECURITY DEFINER flip arriving disguised as a reformat.
    const mig = baseline().map((l) =>
      l.startsWith('FUNCTION\tpublic.fn0()')
        ? 'FUNCTION\tpublic.fn0()\traw0-reformatted\tnorm0\ttrue\tsearch_path=public'
        : l
    );

    const { code, out } = run(baseline(), mig);

    expect(out).toContain('PRESENT ON BOTH SIDES AND DIFFERENT');
    expect(out).not.toContain('DRIFT CHECK PASSED');
    expect(code).toBe(1);
  });

  it('FAILS when a reformatted function also drops its search_path pin', () => {
    // The proconfig half of the same hole: raw differs, normalised body matches,
    // and the search_path pin is gone. 038 hardened every SECURITY DEFINER
    // function with a pinned search_path; losing one behind a cosmetic-looking
    // diff is precisely the drift this check exists to refuse.
    const mig = baseline().map((l) =>
      l.startsWith('FUNCTION\tpublic.fn0()')
        ? 'FUNCTION\tpublic.fn0()\traw0-reformatted\tnorm0\tfalse\t(none)'
        : l
    );

    const { code, out } = run(baseline(), mig);

    expect(out).toContain('PRESENT ON BOTH SIDES AND DIFFERENT');
    expect(code).toBe(1);
  });

  it('a pure reformat with identical security attributes is STILL cosmetic', () => {
    // Non-vacuity for the two above: if everything with a changed raw hash hard
    // failed, they would prove nothing about security attributes. This is the
    // same shape with prosecdef and proconfig untouched, and it must stay
    // cosmetic and green.
    const mig = baseline().map((l) =>
      l.startsWith('FUNCTION\tpublic.fn0()')
        ? 'FUNCTION\tpublic.fn0()\traw0-reformatted\tnorm0\tfalse\tsearch_path=public'
        : l
    );

    const { code, out } = run(baseline(), mig);

    expect(out).toContain('FUNCTION TEXT DIFFERS, BEHAVIOUR DOES NOT');
    expect(out).toContain('DRIFT CHECK PASSED');
    expect(code).toBe(0);
  });

  it('FAILS when search_path is pinned on one side only', () => {
    // seed_user_categories' actual drift: production pins search_path, the
    // migrations do not, so applying forward would REGRESS 038's hardening. Same
    // body would not save it — proconfig is compared separately for this reason.
    const mig = baseline().map((l) =>
      l.startsWith('FUNCTION\tpublic.fn0()')
        ? 'FUNCTION\tpublic.fn0()\traw0\tnorm0\tfalse\t(none)'
        : l
    );
    const { code, out } = run(baseline(), mig);
    expect(out).toContain('PRESENT ON BOTH SIDES AND DIFFERENT');
    expect(code).toBe(1);
  });

  it('stays GREEN for a difference that is on the allowlist', () => {
    // The other half of the mutation. An acknowledged difference must not fail,
    // or the check is red by design and gets switched off.
    //
    // THIS TEST USED TO PASS FOR THE WRONG REASON. Its first version put the
    // difference on the MIGRATIONS side, which is PENDING and so exits 0 whatever
    // the allowlist says — it would have passed with the allowlist EMPTY and
    // proved nothing about matching. It now uses a MODIFIED case, fatal by
    // default, and asserts the word ALLOWED rather than inferring consent from a
    // zero exit code.
    //
    // The real entry: wishlist_items' UPDATE policy, whose WITH CHECK validates
    // category ownership in production and does not in the migrations.
    const prod = baseline();
    const mig = baseline();
    const head = 'POLICY\twishlist_items\tUsers can update their own wishlist items\tUPDATE';
    prod.push(`${head}\tPUBLIC\t(uid = user_id)\t(uid = user_id AND category_id IN (...))`);
    mig.push(`${head}\tPUBLIC\t(uid = user_id)\t(uid = user_id)`);
    const { code, out } = run(prod, mig);
    expect(out).toContain('ALLOWED');
    expect(out).toContain('wishlist-update-with-check');
    expect(out).toContain('DRIFT CHECK PASSED');
    expect(code).toBe(0);
  });

  it('that allowlist result is NOT automatic — the same shape fails with no matching entry', () => {
    // Non-vacuity for the allowlist path itself. An unacknowledged MODIFIED
    // policy on a table no entry mentions must be a hard fail, which is what
    // makes the ALLOWED above meaningful rather than a default.
    const prod = baseline();
    const mig = baseline();
    const head = 'POLICY\tsome_untracked_table\tsome policy\tUPDATE';
    prod.push(`${head}\tPUBLIC\t(uid = user_id)\t(strict)`);
    mig.push(`${head}\tPUBLIC\t(uid = user_id)\t(loose)`);
    const { code, out } = run(prod, mig);
    expect(out).toContain('PRESENT ON BOTH SIDES AND DIFFERENT');
    expect(code).toBe(1);
  });

  it('a COSMETIC difference is NOT counted as pending, so it cannot trip the age gate', () => {
    // FOUND 2026-10-03, on the first run of the comparison the version abort had
    // been skipping. COSMETIC shared the `pending` branch with MIGRATIONS_ONLY, so
    // a function present on BOTH sides with an identical normalised body was
    // counted as pending, printed as "not yet in production", and then reported by
    // the age gate as "absent from production" — three false statements about an
    // object that is fine. Real instances: patch_user_preferences and
    // record_feature_activity.
    //
    // The epoch here is 60 days old, so if cosmetic still fed `pending` the age
    // gate would fire and this run would be red.
    const sixtyDaysAgo = Math.floor(Date.now() / 1000) - 60 * 86400;
    const prod = baseline().map((l) =>
      l.startsWith('FUNCTION\tpublic.fn0()')
        ? 'FUNCTION\tpublic.fn0()\traw0-with-a-comment\tnorm0\tfalse\tsearch_path=public'
        : l
    );

    const { code, out } = run(prod, baseline(), sixtyDaysAgo);

    expect(out).toContain('FUNCTION TEXT DIFFERS, BEHAVIOUR DOES NOT');
    expect(out).toContain('cosmetic      : 1');
    expect(out).toContain('pending       : 0');
    // The age gate must not have run at all: it is gated on pending > 0.
    expect(out).not.toContain('=== pending age');
    expect(out).not.toContain('OVERDUE');
    expect(out).toContain('DRIFT CHECK PASSED');
    expect(code).toBe(0);
  });

  it('a genuinely pending object DOES trip the age gate, and the gate names its date', () => {
    // Non-vacuity for the test above: if nothing could trip the gate, "cosmetic
    // does not trip it" would prove nothing. A migrations-only POLICY is the real
    // pending shape.
    //
    // The date is asserted because the epoch itself was wrong in CI from the day
    // this check shipped until 2026-10-03 — a shallow checkout made every
    // `git log -1 -- <file>` return the tip commit — and an age in days alone
    // looked plausible throughout. A printed date names the wrong commit on sight.
    const sixtyDaysAgo = Math.floor(Date.now() / 1000) - 60 * 86400;
    const mig = [
      ...baseline(),
      'POLICY\tt00\tnot_deployed_yet\tSELECT\tPUBLIC\t(uid = user_id)\tNULL',
    ];

    const { code, out } = run(baseline(), mig, sixtyDaysAgo);

    expect(out).toContain('pending       : 1');
    expect(out).toContain('=== pending age');
    expect(out).toContain(`epoch given: ${sixtyDaysAgo}`);
    expect(out).toContain('OVERDUE');
    expect(code).toBe(1);
  });

  it('HARD FAILS on a truncated catalog rather than reporting no drift', () => {
    // THE FAILURE MODE THIS PROJECT HIT THREE TIMES IN ONE WEEK: an instrument
    // that reports agreement because it compared nothing. Bad credentials, a
    // half-finished migration run and a dropped connection all look like this.
    const truncated = baseline().slice(0, 40);
    const { code, out } = run(truncated, baseline());
    expect(out).toContain('BELOW FLOOR');
    expect(out).toContain('HARD FAILURE');
    expect(out).not.toContain('DRIFT CHECK PASSED');
    expect(code).toBe(1);
  });

  it('the FLOORS are what fails a below-floor catalog — not another guard', () => {
    // FOUND BY AUDIT 2026-10-04, and it is the floors' own vacuity problem.
    //
    // The two tests either side of this one assert `BELOW FLOOR` and
    // `HARD FAILURE` and an exit of 1. Disabling the floors entirely —
    // `if (bad) vacuous = true` -> `if (false)` — left BOTH of them GREEN:
    //   * `BELOW FLOOR` is pushed into floorReport whether or not it fails the
    //     run, so the label proves the label, not the behaviour;
    //   * a truncated fixture also loses the trailing SETTING rows, so the
    //     version assertion supplies `HARD FAILURE` and the exit of 1.
    // They passed through a different code path. This one cannot.
    //
    // The fixture is below floor while KEEPING both version records, so the
    // version assertion is satisfied and the floors are the only guard left that
    // can fail the run.
    const env = baseline().filter(
      (l) => l.startsWith('SETTING') || l.startsWith('DBPROPS') || l.startsWith('EXTENSION')
    );
    const thin = [...env, 'TABLE\tt00', 'RLS\tt00\ttrue\tfalse', 'COLUMN\tt00.c0\tuuid\tfalse\t-'];

    const { code, out } = run(thin, baseline());

    // The floors' OWN message, which no other guard emits.
    expect(out).toContain('a catalog returned fewer objects than its floor');
    expect(out).toContain('BELOW FLOOR');
    // And it must be fatal. Without the floors this comparison exits 0: a
    // production side missing almost everything reads as MIGRATIONS_ONLY, which
    // is pending, which passes.
    expect(code).toBe(1);
    expect(out).not.toContain('DRIFT CHECK PASSED');
  });

  it('baseline() clears EVERY non-vacuity floor, read from the allowlist', () => {
    // WHAT THIS PROTECTS. Every other test in this file uses `baseline()` and is
    // about DRIFT. If the fixture ever slipped below a floor, all of them would
    // fail on the floors instead and would still be green on the wrong grounds
    // for the opposite reason — or, if a floor were LOWERED, a below-floor test
    // would quietly stop being below floor. Both directions are covered by
    // reading the real floors rather than a copy of them.
    const allowlist = JSON.parse(
      readFileSync(join(process.cwd(), 'supabase', 'schema-drift-allowlist.json'), 'utf8')
    );
    const floors: Record<string, number> = allowlist.non_vacuity_floors;
    const kinds: Record<string, string> = {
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

    const rows = baseline();
    // Non-vacuity of this test itself: if the mapping stopped matching the
    // comparator's FLOOR_KINDS, every count would be 0 and the assertions would
    // be about nothing.
    const counted = Object.entries(kinds).filter(([name]) => typeof floors[name] === 'number');
    expect(counted.length).toBe(13);

    for (const [name, kind] of counted) {
      // `floors[name]` is `number | undefined` under noUncheckedIndexedAccess.
      // `counted` already established it is a number, but a filter does not
      // narrow the type, so it is read once into a local.
      const floor = floors[name] as number;
      const n = rows.filter((l) => l.startsWith(`${kind}\t`)).length;
      expect(n).toBeGreaterThan(0);
      if (n < floor) {
        throw new Error(
          `baseline() has ${n} ${kind} rows but the floor is ${floor}: ` +
            'every drift test in this file is now testing the floors instead.'
        );
      }
    }
  });

  it('HARD FAILS on a ONE-SIDED PARTIAL truncation that clears every floor', () => {
    // PART 2 OF NON-VACUITY, and the case part 1 provably cannot see.
    //
    // A short PRODUCTION read is the dangerous direction: every object missing
    // from production reads as MIGRATIONS_ONLY, which is classified pending,
    // which passes the gate until it ages out. So a truncated read looks exactly
    // like a big unapplied migration, and before this check nothing could tell
    // them apart.
    //
    // The fixture drops production's TGRANT rows from 364 to 250 - still ABOVE
    // the floor of 200, so part 1 reports `ok` for every kind - and leaves every
    // other kind and both version records intact, so neither the floors nor the
    // version assertion can be what fails the run.
    const full = baseline();
    const tgrants = full.filter((l) => l.startsWith('TGRANT\t'));
    const keep = new Set(tgrants.slice(0, 250));
    const shortProd = full.filter((l) => !l.startsWith('TGRANT\t') || keep.has(l));

    const { code, out } = run(shortProd, full);

    // Part 1 passed: this is not a floor failure wearing an agreement label.
    expect(out).not.toContain('BELOW FLOOR');
    expect(out).not.toContain('fewer objects than its floor');

    // Part 2's own words, which no other guard emits.
    expect(out).toContain('DISAGREE');
    expect(out).toContain('disagree in MAGNITUDE');
    expect(code).toBe(1);
    expect(out).not.toContain('DRIFT CHECK PASSED');
  });

  it('a SMALL legitimate difference does not trip the agreement check', () => {
    // The real observed skew, which must stay green or the check is useless:
    // production has 74 policies and the migrations 76, because two insights
    // policies are allowlisted as pending.
    const full = baseline();
    const policies = full.filter((l) => l.startsWith('POLICY\t'));
    const dropped = new Set(policies.slice(0, 2));
    const prodSide = full.filter((l) => !dropped.has(l));

    const { out } = run(prodSide, full);

    expect(out).not.toContain('DISAGREE');
    expect(out).not.toContain('disagree in MAGNITUDE');
  });

  it('the ABSOLUTE term in the allowance is what keeps a SMALL kind usable', () => {
    // WHY THIS EXISTS: the test above does not discriminate. Deleting slackAbs
    // from the allowance left the whole file green, because 2 policies out of 78
    // is inside the 10% relative term as well. An assertion that passes either
    // way is not testing the thing it names.
    //
    // TRIGGER is the kind that separates them. baseline has 12; dropping 2 gives
    // a difference of 2 against a relative allowance of round(0.1 * 12) = 1 —
    // which a relative-only allowance FAILS and max(10, 1) tolerates. Two
    // pending triggers is an ordinary migration, so failing on it would make the
    // check unusable on exactly the kinds that are small.
    const full = baseline();
    const triggers = full.filter((l) => l.startsWith('TRIGGER\t'));
    expect(triggers.length).toBe(12); // non-vacuity: the arithmetic above depends on it
    const dropped = new Set(triggers.slice(0, 2));
    const prodSide = full.filter((l) => !dropped.has(l));

    const { out, code } = run(prodSide, full);

    expect(out).not.toContain('DISAGREE');
    expect(code).toBe(0);
  });

  it('expected_skew waives a large difference, and it is NOT automatic', () => {
    // A genuinely large pending migration SHOULD trip part 2 - a human then
    // confirms the shortfall is a migration and not a short read. It is cleared
    // by an allowlist entry, the same mechanism every other known difference
    // here uses, carrying a reason and an exit.
    //
    // Asserted in BOTH directions, because an escape hatch that always opens is
    // not an escape hatch: the identical fixture with no waiver must fail.
    //
    // 25 columns, not 60: the columns floor is 180 and baseline has 208, so a
    // drop of 60 would land at 148 and part 1 would fire first - the test would
    // then be about the floors again. 183 clears the floor, and 25 still exceeds
    // the allowance of max(10, 21).
    const full = baseline();
    const columns = full.filter((l) => l.startsWith('COLUMN\t'));
    const dropped = new Set(columns.slice(0, 25));
    const prodSide = full.filter((l) => !dropped.has(l));

    const withoutWaiver = run(prodSide, full);
    expect(withoutWaiver.out).not.toContain('BELOW FLOOR');
    expect(withoutWaiver.out).toContain('DISAGREE');
    expect(withoutWaiver.code).toBe(1);

    const withWaiver = run(prodSide, full, undefined, {
      cross_side_agreement: { slack_abs: 10, slack_relative: 0.1, expected_skew: { columns: 25 } },
    });
    expect(withWaiver.out).toContain('WAIVED');
    expect(withWaiver.out).not.toContain('DISAGREE');

    // AND THE WAIVER IS A CEILING, NOT A SWITCH. Without this case, dropping the
    // `diff <= waiver` comparison — so any waiver at all opens the gate — left
    // the file green: the case above sets the waiver EQUAL to the difference, so
    // it cannot tell a ceiling from a switch. A waiver of 5 against a difference
    // of 25 must still fail, or an entry written for last month's migration
    // silently covers this month's truncated read.
    const tooSmall = run(prodSide, full, undefined, {
      cross_side_agreement: { slack_abs: 10, slack_relative: 0.1, expected_skew: { columns: 5 } },
    });
    expect(tooSmall.out).toContain('DISAGREE');
    expect(tooSmall.out).not.toContain('WAIVED');
    expect(tooSmall.code).toBe(1);
  });

  it('HARD FAILS when BOTH catalogs are empty', () => {
    // Two empty files agree perfectly. Without the floors this is a pass.
    const { code, out } = run([], []);
    expect(out).toContain('HARD FAILURE');
    expect(code).toBe(1);
  });

  it('reports an allowlist entry that no longer matches anything', () => {
    // Resolved drift left behind becomes permanent noise, and noise is how
    // allowlists stop being read. Not fatal — it is hygiene, not a breach.
    const { out } = run(baseline(), baseline());
    expect(out).toContain('allowlist hygiene');
    expect(out).toContain('UNMATCHED');
  });
});

/**
 * THE BLIND SPOTS (2026-12-16). Each kind has a must-find: a planted difference
 * goes red, with an unchanged CONTROL (the baseline passes, tested above). The
 * kinds' non-vacuity is the floors test above, which now counts all 13.
 */
describe('schema drift check: the blind-spot kinds', () => {
  const replace = (lines: string[], from: string, to: string) => {
    const i = lines.findIndex((l) => l === from);
    if (i < 0) throw new Error(`fixture has no line ${from}`);
    lines[i] = to;
    return lines;
  };

  it.each([
    [
      'a function owner changed (SECURITY DEFINER runs as its owner)',
      'FOWNER\tpublic.fn3()\tpostgres',
      'FOWNER\tpublic.fn3()\tsupabase_admin',
      'FOWNER public.fn3()',
    ],
    [
      'a FK lost its ON DELETE CASCADE',
      'CONSTRAINT\tt05\tt05_c1_fkey\tf\tFOREIGN KEY (c1) REFERENCES t00(c0) ON DELETE CASCADE',
      'CONSTRAINT\tt05\tt05_c1_fkey\tf\tFOREIGN KEY (c1) REFERENCES t00(c0)',
      'CONSTRAINT t05\tt05_c1_fkey',
    ],
    [
      'a CHECK changed',
      'CONSTRAINT\tt05\tt05_c2_check\tc\tCHECK ((c2 >= 0))',
      'CONSTRAINT\tt05\tt05_c2_check\tc\tCHECK ((c2 > 0))',
      'CONSTRAINT t05\tt05_c2_check',
    ],
    [
      "a partial index's predicate changed (idx_invitations_active)",
      'INDEX\tt07\tidx_t07_1\tCREATE INDEX idx_t07_1 ON public.t07 USING btree (c1)',
      'INDEX\tt07\tidx_t07_1\tCREATE INDEX idx_t07_1 ON public.t07 USING btree (c1) WHERE (c2 = 1)',
      'INDEX t07\tidx_t07_1',
    ],
    [
      'an app role gained BYPASSRLS',
      'ROLE\tauthenticated\tlogin=false inherit=true bypassrls=false super=false createrole=false createdb=false replication=false connlimit=-1\t(none)',
      'ROLE\tauthenticated\tlogin=false inherit=true bypassrls=true super=false createrole=false createdb=false replication=false connlimit=-1\t(none)',
      'ROLE authenticated',
    ],
  ])('MUST-FIND: %s', (_what, from, to, named) => {
    const { code, out } = run(replace(baseline(), from, to), baseline());
    expect(out).toContain(`FAIL     ${named}`);
    // Reported as ONE changed object, with both sides, not as an add plus a removal.
    expect(out).toContain('DIRECTION  : MODIFIED');
    expect(out).not.toContain('DIRECTION  : PRODUCTION_ONLY');
    expect(out).not.toContain('PENDING ');
    expect(code).toBe(1);
  });

  it('MUST-FIND: production grants EXECUTE to anon that the migrations revoke', () => {
    const prod = baseline();
    prod.push('FGRANT\tpublic.fn9()\tanon\tEXECUTE');
    const { code, out } = run(prod, baseline());
    expect(out).toContain('PRODUCTION HAS OBJECTS THE MIGRATIONS DO NOT');
    expect(out).toContain('FAIL     FGRANT public.fn9()\tanon\tEXECUTE');
    expect(code).toBe(1);
  });

  it('MUST-FIND: an index that exists only in production', () => {
    const prod = baseline();
    prod.push('INDEX\tt03\tidx_extra\tCREATE INDEX idx_extra ON public.t03 USING btree (c5)');
    const { code, out } = run(prod, baseline());
    expect(out).toContain('FAIL     INDEX t03\tidx_extra');
    expect(code).toBe(1);
  });

  it('MUST-FIND: production stopped the default grants on new tables, and it fails AT ONCE', () => {
    // What Supabase announced for existing projects (2026-10-30). A missing record
    // would otherwise be "pending" and pass until the age gate.
    const prod = baseline().filter((l) => !l.startsWith('DEFACL\tpostgres\tr\tanon\t'));
    const { code, out } = run(prod, baseline(), Math.floor(Date.now() / 1000));
    expect(out).toContain('PRODUCTION LACKS A ROLE OR DEFAULT PRIVILEGE THE MIGRATIONS HAVE');
    expect(out).toContain('FAIL     DEFACL postgres\tr\tanon\tSELECT');
    expect(out).not.toContain('PENDING  DEFACL');
    expect(code).toBe(1);
  });

  it('MUST-FIND: a read that lost an app role trips the ROLE floor (all five must exist)', () => {
    const short = (lines: string[]) => lines.filter((l) => !l.startsWith('ROLE\tschema_reader\t'));
    const { code, out } = run(short(baseline()), short(baseline()));
    expect(out).toMatch(/BELOW FLOOR ROLE +floor=5 +production=4 +migrations=4/);
    expect(code).toBe(1);
  });

  it('a constraint only in the migrations is still PENDING: a migration in flight', () => {
    const mig = baseline();
    mig.push('CONSTRAINT\tt04\tt04_new_check\tc\tCHECK ((c4 > 0))');
    const { code, out } = run(baseline(), mig, Math.floor(Date.now() / 1000));
    expect(out).toContain('PENDING  CONSTRAINT t04\tt04_new_check');
    expect(code).toBe(0);
  });

  it("schema_reader's LOGIN is the one allowed role difference, and only LOGIN", () => {
    const attrs = (login: boolean, extra = '') =>
      `ROLE\tschema_reader\tlogin=${login} inherit=false bypassrls=false super=false createrole=false createdb=false replication=false connlimit=-1\t(none)${extra}`;
    const withReader = (line: string) =>
      baseline().map((l) => (l.startsWith('ROLE\tschema_reader\t') ? line : l));
    const migrations = withReader(attrs(false));
    // CONTROL: production's real record, LOGIN and nothing else.
    const allowed = run(withReader(attrs(true)), migrations);
    expect(allowed.out).toContain('ALLOWED  ROLE schema_reader');
    expect(allowed.code).toBe(0);
    // MUST-FIND: LOGIN plus BYPASSRLS. The allowlist names the whole record, so the
    // second attribute cannot ride along on the first one's exemption.
    const bypass = run(
      withReader(attrs(true).replace('bypassrls=false', 'bypassrls=true')),
      migrations
    );
    expect(bypass.out).toContain('FAIL     ROLE schema_reader');
    expect(bypass.code).toBe(1);
    // MUST-FIND: LOGIN plus a membership in service_role.
    const member = run(withReader(attrs(true).replace('(none)', 'service_role')), migrations);
    expect(member.out).toContain('FAIL     ROLE schema_reader');
    expect(member.code).toBe(1);
  });
});
