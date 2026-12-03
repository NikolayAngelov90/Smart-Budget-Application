#!/usr/bin/env node
/**
 * The migration-PR check (.github/workflows/migration-pr.yml), on every PR.
 *
 * WHY THIS EXISTS. Since PR #39 (2026-08-12) the Supabase GitHub integration
 * applies every pending migration to PRODUCTION when main changes: MERGING A
 * MIGRATION PR IS THE APPLY, and Niki's merge is his yes. Our rules described
 * another process ("merge, deploy, then Niki's yes, then apply") for months. It
 * stayed hidden because #108-#110 were applied before they were merged, so the
 * integration found nothing to do. #112 bundled a RESTRICTING migration with the
 * app code it needed, and the integration applied it at the merge, about five
 * minutes before the new app was live. The lesson, recorded against both Niki
 * and me: A RELEASE PLAN IS A CLAIM ABOUT THE PIPELINE. Check it against the
 * pipeline, not against our rules. This check is the rule, enforced:
 *
 *   - A PR that touches supabase/migrations/ gets ONE comment, kept up to date:
 *     "MERGING IT APPLIES IT TO PRODUCTION", so it is seen at the merge button.
 *   - Its body must declare `migration-order: apply-first` or
 *     `migration-order: app-first`. Without a declaration, the check fails.
 *   - app-first (a migration that RESTRICTS what the deployed app may write):
 *     the PR may contain ONLY the migration, plus its own docs and database
 *     tests. Any app code fails the check: the app ships first, in its own PR,
 *     merged and deployed. That is the two-PR rule (Niki, 2026-12-03).
 *   - apply-first (ADDITIVE, the #103-#110 kind): bundling with app code is
 *     allowed. The pipeline applies the migration at the merge, before the
 *     deploy finishes, so the deployed old app meets the new schema for a few
 *     minutes, which is safe only when that old app tolerates it.
 *
 * Usage (the workflow): node scripts/ci/migration-pr-check.mjs
 *   --files <file listing the changed paths, one per line>
 *   --body <file holding the PR body>
 *   --comment-out <file the comment is written to, if one is due>
 * Exit 1 when the check fails; exit 0 otherwise (also when no migration is touched).
 */

import { readFileSync, writeFileSync } from 'node:fs';

export const MARKER = '<!-- migration-pr-check -->';
const MIGRATION = /^supabase\/migrations\/[^/]+\.sql$/;

/**
 * What an app-first PR may contain besides the migration: its own docs and
 * database tests, and the drift allowlist a migration may need to touch.
 * Everything else is app code.
 */
const APP_FIRST_ALLOWED = [
  MIGRATION,
  /^docs\//,
  /^_bmad-output\//,
  /\.md$/,
  /^src\/lib\/test-utils\/__tests__\/[^/]+\.rls\.test\.ts$/,
  /^supabase\/schema-drift-allowlist\.json$/,
];

/** The declaration: a line `migration-order: apply-first|app-first`, optionally in backticks. */
export function declaredOrders(body) {
  return [...String(body ?? '').matchAll(/^[\s>*-]*`?migration-order:\s*([a-z-]+)`?\s*$/gim)].map(
    (m) => m[1].toLowerCase()
  );
}

export function check({ files, body }) {
  const migrations = files.filter((f) => MIGRATION.test(f));
  if (migrations.length === 0) return { touches: false, ok: true, errors: [], migrations };

  const errors = [];
  const orders = [...new Set(declaredOrders(body))];
  let order;
  if (orders.length === 0) {
    errors.push(
      'The PR body does not declare the order. Add a line `migration-order: apply-first` (additive; bundling with app code is allowed) or `migration-order: app-first` (restricting; this PR may contain only the migration).'
    );
  } else if (orders.length > 1) {
    errors.push(
      `The PR body declares more than one order (${orders.join(', ')}). Declare exactly one.`
    );
  } else if (!['apply-first', 'app-first'].includes(orders[0])) {
    errors.push(`Unknown order \`${orders[0]}\`: use \`apply-first\` or \`app-first\`.`);
  } else {
    order = orders[0];
  }

  let appCode = [];
  if (order === 'app-first') {
    appCode = files.filter((f) => !APP_FIRST_ALLOWED.some((re) => re.test(f)));
    if (appCode.length) {
      errors.push(
        `\`app-first\` means this PR contains ONLY the migration, plus its own docs and database tests. The app ships first, in its own PR, merged and deployed. These files are app code: ${appCode.map((f) => `\`${f}\``).join(', ')}.`
      );
    }
  }
  return { touches: true, ok: errors.length === 0, errors, migrations, order, appCode };
}

export function comment(result) {
  const list = result.migrations.map((m) => `\`${m}\``).join(', ');
  const lines = [
    MARKER,
    `### ⚠️ This PR contains migration ${list}. MERGING IT APPLIES IT TO PRODUCTION.`,
    '',
    "The Supabase GitHub integration (#39) applies every pending migration to the production database when this PR is merged. **Merging is the apply, and the merge is Niki's yes.** There is no later apply step.",
    '',
  ];
  if (result.order === 'apply-first') {
    lines.push(
      '**Declared order: `apply-first`** (an ADDITIVE migration).',
      '',
      'This is the ordering the pipeline gives: the integration applies the migration at the merge, and the new app goes live only when its Vercel deploy finishes. Measured on #112: the apply came about **40 seconds** after the merge, and the deploy finished about **5 minutes** after it. So for those minutes the old app runs against the new schema. That is safe only because an additive migration is something the deployed app tolerates (old code × new schema, proven by its tests).'
    );
  } else if (result.order === 'app-first') {
    lines.push(
      '**Declared order: `app-first`** (a migration that RESTRICTS what the app may write).',
      '',
      'This PR may contain only the migration, plus its own docs and database tests (checked). The app that no longer needs to write what the migration forbids must already be **merged and deployed**. Re-measure every existing value against the migration right before merging.'
    );
  } else {
    lines.push('**No valid order is declared.**');
  }
  lines.push(
    '',
    result.ok ? '✅ The migration-PR check passes.' : '❌ The migration-PR check fails:'
  );
  for (const e of result.errors) lines.push(`- ${e}`);
  return lines.join('\n');
}

/** For a PR that no longer touches a migration but still carries the comment. */
export const NO_LONGER = `${MARKER}\nThis PR no longer contains a migration. Merging it applies nothing to the database.`;

const arg = (n) => {
  const i = process.argv.indexOf(n);
  return i < 0 ? undefined : process.argv[i + 1];
};

if (process.argv[1] && /migration-pr-check\.mjs$/.test(process.argv[1])) {
  const files = readFileSync(arg('--files'), 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (files.length === 0) {
    // A PR always changes something: an empty list means the diff was not read,
    // and a check that saw no files would pass a migration unseen.
    console.error(
      'migration-pr-check: FAILED - the list of changed files is empty; the diff was not read.'
    );
    process.exit(1);
  }
  const body = readFileSync(arg('--body'), 'utf8');
  const result = check({ files, body });
  console.log(
    `changed files: ${files.length}; migrations: ${result.migrations.join(', ') || 'none'}`
  );
  if (!result.touches) {
    console.log('ok: this PR touches no migration.');
    process.exit(0);
  }
  const text = comment(result);
  if (arg('--comment-out')) writeFileSync(arg('--comment-out'), text);
  console.log(text);
  process.exit(result.ok ? 0 : 1);
}
