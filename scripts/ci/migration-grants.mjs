#!/usr/bin/env node
/**
 * A migration that creates a table in `public` says, in the same file, what each API
 * role may do with it: a GRANT or a REVOKE naming the table, for anon, authenticated
 * and service_role. (Niki, 2026-12-16.)
 *
 * WHY. Supabase announced that new public tables stop being exposed to the Data API
 * by default, for existing projects from 2026-10-30. Production has not been switched
 * yet (its default privileges still grant; the drift check's DEFACL kind is the alarm).
 * The day it is, a table that relied on the defaults is invisible to the app, and
 * nothing says why. A table whose migration decides every role works either way.
 * It is also our older rule: default privileges are ADDITIVE, so a migration that
 * wants a role kept out must REVOKE, not stay silent.
 *
 * Only migrations newer than FIRST_CHECKED: the applied ones are frozen.
 *
 *   node scripts/ci/migration-grants.mjs        checks supabase/migrations/
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = 'supabase/migrations';

/** The newest migration when the rule arrived; every later one is checked. */
export const FIRST_CHECKED = '20261216100000';
export const ROLES = ['anon', 'authenticated', 'service_role'];

/** SQL without comments, so a commented-out GRANT does not count. */
export function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

const ident = String.raw`"?([A-Za-z_][A-Za-z0-9_]*)"?`;

/** The public tables a migration creates. An unqualified name lands in public. */
export function createdTables(sql) {
  const re = new RegExp(
    String.raw`\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:${ident}\s*\.\s*)?${ident}`,
    'gi'
  );
  const tables = [];
  for (const m of stripComments(sql).matchAll(re)) {
    const schema = (m[1] ?? 'public').toLowerCase();
    if (schema === 'public') tables.push(m[2].toLowerCase());
  }
  return [...new Set(tables)];
}

/** The roles a GRANT or REVOKE in this SQL decides for `table`. */
export function decidedRoles(sql, table) {
  const decided = new Set();
  const statements = stripComments(sql).split(';');
  const onTable = new RegExp(
    // ON a, b, c: other tables may come first in the list, but never past TO / FROM.
    String.raw`\bon\s+(?:table\s+)?(?:(?:(?!\bto\b|\bfrom\b)[^;])*?,\s*)?(?:"?public"?\s*\.\s*)?"?${table}"?\b(?!\s*\.)`,
    'i'
  );
  const onAll = /\bon\s+all\s+tables\s+in\s+schema\s+"?public"?/i;
  for (const statement of statements) {
    const s = statement.replace(/\s+/g, ' ');
    const kind = s.match(/^\s*(grant|revoke)\b/i)?.[1]?.toLowerCase();
    if (!kind) continue;
    if (
      /\bon\s+(function|procedure|routine|sequence|schema|all\s+(functions|sequences))\b/i.test(s)
    )
      continue;
    if (!onTable.test(s) && !onAll.test(s)) continue;
    const who = kind === 'grant' ? s.split(/\bto\b/i)[1] : s.split(/\bfrom\b/i)[1];
    for (const role of ROLES) {
      if (new RegExp(String.raw`(^|[\s,"])${role}([\s,";]|$)`, 'i').test(who ?? ''))
        decided.add(role);
    }
  }
  return decided;
}

/** Each problem: `file: public.table: no GRANT or REVOKE for anon, ...`. */
export function problems(file, sql) {
  return createdTables(sql).flatMap((table) => {
    const decided = decidedRoles(sql, table);
    const missing = ROLES.filter((role) => !decided.has(role));
    return missing.length
      ? [
          `${file}: public.${table}: no GRANT or REVOKE for ${missing.join(', ')}. Say what ` +
            'each role may do (GRANT ... TO role, or REVOKE ALL ... FROM role): a table that ' +
            "relies on Supabase's default privileges disappears from the API when they stop.",
        ]
      : [];
  });
}

export function checkedFiles(names) {
  return names.filter((n) => /^\d{14}_.*\.sql$/.test(n) && n.slice(0, 14) > FIRST_CHECKED).sort();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = checkedFiles(readdirSync(path.join(ROOT, DIR)));
  const found = files.flatMap((f) =>
    problems(`${DIR}/${f}`, readFileSync(path.join(ROOT, DIR, f), 'utf8'))
  );
  for (const p of found) console.error(`::error::${p}`);
  console.log(
    `migration grants: ${files.length} migration(s) after ${FIRST_CHECKED} checked, ${found.length} problem(s)`
  );
  process.exit(found.length ? 1 : 0);
}
