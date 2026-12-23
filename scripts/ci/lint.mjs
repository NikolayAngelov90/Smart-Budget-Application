#!/usr/bin/env node
// =============================================================================
// The lint gate, with its scope DERIVED FROM JEST rather than listed by hand.
//
//   node scripts/ci/lint.mjs [--cache] [--print-scope]
//
// A GATE CANNOT FAIL ON A FILE IT NEVER READS. `eslint src/` could not read the
// root __tests__/ suite, nor the test files Jest runs under scripts/ and docs/,
// so a lint rule aimed at test code was blind to a fifth of it. The scope here
// is whatever Jest actually runs:
//
//   src/                                  product code, as before
//   every __tests__/ directory that holds a test file `jest --listTests` returns
//   Jest's setupFiles / setupFilesAfterEnv
//
// Asking Jest means testMatch and testPathIgnorePatterns are applied by the
// tool that owns them, so a new test root joins the gate without anyone
// remembering to add it. Two things stay out BY CONSTRUCTION, not by exception:
// the masked-failure fixture (Jest's own ignore list excludes it) and the
// lint-rule fixtures (not under __tests__/). The production tooling in scripts/
// stays out too - .eslintignore keeps it out deliberately, and it is not Jest's.
//
// It is PAIRED: the derived scope must contain `src` and at least one test
// directory, and every file Jest lists must lie inside it - otherwise this
// exits NOT MEASURED instead of reporting a clean lint over a scope that
// silently shrank.
// =============================================================================
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { ESLint } = require('eslint');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const args = process.argv.slice(2);
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const jestBin = require.resolve('jest/bin/jest');

function jest(...flags) {
  return execFileSync(process.execPath, [jestBin, ...flags], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

// --- what Jest runs -----------------------------------------------------------
const testFiles = jest('--listTests').split(/\r?\n/).filter(Boolean).map((p) => path.resolve(p));
const config = JSON.parse(jest('--showConfig')).configs[0];
const setup = [...(config.setupFiles ?? []), ...(config.setupFilesAfterEnv ?? [])];

const testDirs = new Set();
for (const f of testFiles) {
  const parts = rel(f).split('/');
  const i = parts.lastIndexOf('__tests__');
  if (i >= 0) testDirs.add(parts.slice(0, i + 1).join('/'));
}
// src/ is linted whole, so test dirs inside it are already covered.
const extraTestDirs = [...testDirs].filter((d) => !d.startsWith('src/')).sort();
const scope = ['src', ...extraTestDirs, ...setup.map(rel)];

// --- pairing: the scope must cover every file Jest runs ----------------------
const covered = (f) => scope.some((s) => rel(f) === s || rel(f).startsWith(s + '/'));
const uncovered = testFiles.filter((f) => !covered(f));
if (!scope.includes('src') || testDirs.size === 0 || uncovered.length) {
  console.error('::error::NOT MEASURED - the derived lint scope does not cover what Jest runs.');
  uncovered.slice(0, 10).forEach((f) => console.error('  not covered: ' + rel(f)));
  process.exit(2);
}

console.log(`lint scope (derived from jest: ${testFiles.length} test files):`);
scope.forEach((s) => console.log('  ' + s));
if (args.includes('--print-scope')) process.exit(0);

// --- lint ---------------------------------------------------------------------
// ignore:false so .eslintignore's `scripts/` (production tooling, deliberately
// unlinted) does not also hide the __tests__/ directories Jest runs inside it.
// Every path passed here was derived above; nothing else is reached.
// no-silent-catch (silent-catch story, 2026-12-16) is a custom rule, loaded
// HERE through rulePaths and switched on for product code only. It is not in
// .eslintrc.json, so `next build` does not need to find it. Its docs, including
// what it cannot see (code inside strings), are in the rule file.
const PRODUCT_FILES = ['src/**/*.ts', 'src/**/*.tsx'];
// no-original-amount-arithmetic (currencies, 2026-12-20) is the second one, wired the
// same way and for the same files.
const CUSTOM_RULES = { 'no-silent-catch': 'error', 'no-original-amount-arithmetic': 'error' };
const NOT_PRODUCT = ['**/__tests__/**', '**/*.test.ts', '**/*.test.tsx', '**/test-utils/**', '**/__mocks__/**'];
const eslint = new ESLint({
  cwd: ROOT,
  extensions: ['.js', '.jsx', '.ts', '.tsx'],
  ignore: false,
  rulePaths: [path.join(ROOT, 'scripts', 'ci', 'eslint-rules')],
  overrideConfig: {
    overrides: [{ files: PRODUCT_FILES, excludedFiles: NOT_PRODUCT, rules: CUSTOM_RULES }],
  },
  cache: args.includes('--cache'),
  cacheLocation: path.join(ROOT, '.eslintcache'),
});
// --- self-test: the hand-rolled-chain rule fires THROUGH THIS CONFIG ----------
// The rule is extended into .eslintrc.json, and `no-restricted-syntax` does not
// merge across overrides: a later override that matches test files and sets
// that rule would REPLACE it there, and the lint would go green over exactly the
// code the rule exists for. So the must-find fixture is linted AS IF it lived
// in every test directory Jest runs from (lintText takes a virtual path) and
// must produce one hit per shape there; the look-alikes must produce none.
// Shapes the selectors cannot see (a module mock narrower than its module) are
// the runtime detector's job, not this rule's.
const FIX = path.join(ROOT, 'scripts', 'ci', '__lint-fixtures__');
const { readFileSync } = await import('node:fs');
const mustFind = readFileSync(path.join(FIX, 'chain-shapes.must-find.test.ts'), 'utf8');
const mustNot = readFileSync(path.join(FIX, 'chain-shapes.must-not-find.test.ts'), 'utf8');
const chainHits = (res) =>
  res.flatMap((r) => r.messages).filter((m) => (m.message ?? '').startsWith('Hand-rolled Supabase chain')).length;
const selfTestDirs = [...testDirs].sort();
const blind = [];
// BOTH extensions: the first version tested only `.test.ts`, and an override
// aimed at `**/__tests__/**/*.tsx` - every component test - disabled the rule
// there without the self-test noticing (mutation-tested 2026-11-19).
for (const dir of selfTestDirs) {
  for (const ext of ['.test.ts', '.test.tsx']) {
    const filePath = path.join(ROOT, dir, '__chain_rule_selftest__' + ext);
    const found = chainHits(await eslint.lintText(mustFind, { filePath }));
    const falsePos = chainHits(await eslint.lintText(mustNot, { filePath }));
    if (found !== 6 || falsePos !== 0) {
      blind.push(`${dir} (${ext}): must-find ${found}/6, must-not-find ${falsePos}/0`);
    }
  }
}
if (blind.length) {
  console.error('::error::NOT MEASURED - the hand-rolled-chain rule does not fire as defined in:');
  blind.forEach((b) => console.error('  ' + b));
  console.error('An override replacing no-restricted-syntax for these paths would explain it.');
  process.exit(2);
}
console.log(`chain rule self-test: 6/6 shapes caught and 0 look-alikes flagged in all ${selfTestDirs.length} test directories (.ts and .tsx)`);

// --- self-test: the literal-text rule fires in EVERY product directory --------
// Same trap, product side (Phase B, PR 2): the literal-text selectors share one
// no-restricted-syntax list with the parseFloat selector, and an override that
// later sets that rule for some product path would REPLACE the list there. So
// the must-find fixture is linted as if it lived in every directory holding a
// product .tsx file, and in every directory holding a .ts file the rule covers
// (src/components, src/lib/hooks: toasts can be raised from plain .ts). Each
// must give exactly the fixture's hits; the look-alikes must give none.
const { readdirSync } = await import('node:fs');
const LIT = (res) =>
  res.flatMap((r) => r.messages).filter((m) => (m.message ?? '').startsWith('Literal text')).length;
const PF = (res) =>
  res.flatMap((r) => r.messages).filter((m) => (m.message ?? '').startsWith('Bare parseFloat')).length;
const LE = (res) =>
  res.flatMap((r) => r.messages).filter((m) => (m.message ?? '').startsWith('Library English')).length;
const RE = (res) =>
  res.flatMap((r) => r.messages).filter((m) => (m.message ?? '').startsWith('Raw error text')).length;
const reMustFind = readFileSync(path.join(FIX, 'raw-error.must-find.tsx'), 'utf8');
const reMustNot = readFileSync(path.join(FIX, 'raw-error.must-not-find.tsx'), 'utf8');
const leMustFind = readFileSync(path.join(FIX, 'library-english.must-find.tsx'), 'utf8');
const leMustNot = readFileSync(path.join(FIX, 'library-english.must-not-find.tsx'), 'utf8');
const litMustFind = readFileSync(path.join(FIX, 'literal-text.must-find.tsx'), 'utf8');
const litMustNot = readFileSync(path.join(FIX, 'literal-text.must-not-find.tsx'), 'utf8');
const litTs = "declare const toast: (o: object) => void;\ndeclare const setError: (s: string) => void;\ntoast({ title: 'Saved' });\nsetError('Failed to save');\nexport const n = parseFloat('1');\n";
const productDirs = { tsx: new Set(), ts: new Set() };
(function walk(dir) {
  for (const e of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) {
      if (!['__tests__', '__mocks__', 'test-utils'].includes(e.name)) walk(p);
    } else if (/\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name)) productDirs.tsx.add(dir);
    else if (/\.ts$/.test(e.name) && !/\.(test|d)\.ts$/.test(e.name) && /^src\/(components|lib\/hooks)(\/|$)/.test(dir)) productDirs.ts.add(dir);
  }
})('src');
const litBlind = [];
for (const dir of [...productDirs.tsx].sort()) {
  const filePath = path.join(ROOT, dir, '__literal_rule_selftest__.tsx');
  const found = await eslint.lintText(litMustFind, { filePath });
  const falsePos = LIT(await eslint.lintText(litMustNot, { filePath }));
  if (LIT(found) !== 14 || PF(found) !== 1 || falsePos !== 0) {
    litBlind.push(`${dir} (.tsx): must-find ${LIT(found)}/14 + parseFloat ${PF(found)}/1, must-not-find ${falsePos}/0`);
  }
  const le = LE(await eslint.lintText(leMustFind, { filePath }));
  const leFalse = LE(await eslint.lintText(leMustNot, { filePath }));
  if (le !== 8 || leFalse !== 0) litBlind.push(`${dir} (.tsx): library English ${le}/8, must-not-find ${leFalse}/0`);
  const re = RE(await eslint.lintText(reMustFind, { filePath }));
  const reFalse = RE(await eslint.lintText(reMustNot, { filePath }));
  if (re !== 14 || reFalse !== 0) litBlind.push(`${dir} (.tsx): raw error ${re}/14, must-not-find ${reFalse}/0`);
}
for (const dir of [...productDirs.ts].sort()) {
  const found = await eslint.lintText(litTs, { filePath: path.join(ROOT, dir, '__literal_rule_selftest__.ts') });
  if (LIT(found) !== 1 || PF(found) !== 1 || RE(found) !== 1) {
    litBlind.push(`${dir} (.ts): toast ${LIT(found)}/1 + parseFloat ${PF(found)}/1 + raw error ${RE(found)}/1`);
  }
}
if (litBlind.length || productDirs.tsx.size === 0) {
  console.error('::error::NOT MEASURED - the literal-text rule does not fire as defined in:');
  litBlind.forEach((b) => console.error('  ' + b));
  console.error('An override replacing no-restricted-syntax for these paths would explain it.');
  process.exit(2);
}
console.log(`literal-text rule self-test: 14/14 shapes + parseFloat + library English 8/8 + raw error 14/14 caught and 0 look-alikes flagged in all ${productDirs.tsx.size} product .tsx directories; toast + parseFloat + raw error in all ${productDirs.ts.size} covered .ts directories`);

// --- self-test: no-silent-catch fires in EVERY product directory -------------
// Linted as if the fixture lived in each directory holding product code, as .ts
// and .tsx: the must-find gives exactly its 8 hits (bare, (e), comment-only,
// reasonless swallow-ok, token reason, .catch(() => {}), .catch(() => null), a
// throw only in a nested function); the must-not-find gives none. A config
// change that stops the rule reaching some directory exits NOT MEASURED.
const SC = (res) => res.flatMap((r) => r.messages).filter((m) => m.ruleId === 'no-silent-catch').length;
const OA = (res) => res.flatMap((r) => r.messages).filter((m) => m.ruleId === 'no-original-amount-arithmetic').length;
const oaMustFind = readFileSync(path.join(FIX, 'original-amount.must-find.ts'), 'utf8');
const oaMustNot = readFileSync(path.join(FIX, 'original-amount.must-not-find.ts'), 'utf8');
const scMustFind = readFileSync(path.join(FIX, 'silent-catch.must-find.ts'), 'utf8');
const scMustNot = readFileSync(path.join(FIX, 'silent-catch.must-not-find.ts'), 'utf8');
const allProductDirs = new Set();
(function walkAll(dir) {
  for (const e of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = dir + '/' + e.name;
    if (e.isDirectory()) {
      if (!['__tests__', '__mocks__', 'test-utils'].includes(e.name)) walkAll(p);
    } else if (/\.tsx?$/.test(e.name) && !/\.(test|d)\.tsx?$/.test(e.name)) allProductDirs.add(dir);
  }
})('src');
// A virtual fixture is not in the TypeScript program, and three product trees
// lint with type information (parserOptions.project), which refuses it. So the
// self-test uses the same config with type information switched off - which
// cannot weaken it: the rule comes from overrideConfig, which no .eslintrc
// override can replace; what is proven here is that its globs reach every
// product directory.
const scEslint = new ESLint({
  cwd: ROOT,
  extensions: ['.ts', '.tsx'],
  ignore: false,
  rulePaths: [path.join(ROOT, 'scripts', 'ci', 'eslint-rules')],
  overrideConfig: {
    overrides: [
      { files: PRODUCT_FILES, excludedFiles: NOT_PRODUCT, rules: CUSTOM_RULES },
      {
        files: PRODUCT_FILES,
        parserOptions: { project: null },
        rules: { '@typescript-eslint/no-floating-promises': 'off' },
      },
    ],
  },
});
const scBlind = [];
for (const dir of [...allProductDirs].sort()) {
  for (const ext of ['.ts', '.tsx']) {
    const filePath = path.join(ROOT, dir, '__silent_catch_selftest__' + ext);
    const mf = await scEslint.lintText(scMustFind, { filePath });
    const fatal = mf.flatMap((r) => r.messages).find((m) => m.fatal);
    if (fatal) {
      scBlind.push(`${dir} (${ext}): ${fatal.message.split('\n')[0]}`);
      continue;
    }
    const found = SC(mf);
    const falsePos = SC(await scEslint.lintText(scMustNot, { filePath }));
    if (found !== 8 || falsePos !== 0) scBlind.push(`${dir} (${ext}): must-find ${found}/8, must-not-find ${falsePos}/0`);
    const oa = OA(await scEslint.lintText(oaMustFind, { filePath }));
    const oaFalse = OA(await scEslint.lintText(oaMustNot, { filePath }));
    if (oa !== 12 || oaFalse !== 0) scBlind.push(`${dir} (${ext}): original amount ${oa}/12, must-not-find ${oaFalse}/0`);
  }
}
if (scBlind.length || allProductDirs.size === 0) {
  console.error('::error::NOT MEASURED - no-silent-catch or no-original-amount-arithmetic does not fire as defined in:');
  scBlind.forEach((b) => console.error('  ' + b));
  process.exit(2);
}
console.log(`no-silent-catch self-test: 8/8 shapes caught and 0 look-alikes flagged in all ${allProductDirs.size} product directories (.ts and .tsx)`);
console.log(`no-original-amount-arithmetic self-test: 12/12 shapes caught and 0 look-alikes flagged in all ${allProductDirs.size} product directories (.ts and .tsx)`);

const results = await eslint.lintFiles(scope);
const silent = results.reduce((n, r) => n + r.messages.filter((m) => m.ruleId === 'no-silent-catch').length, 0);
console.log(`no-silent-catch: ${silent} silent catch(es) in product code (blocking; the meter is this number)`);
const original = results.reduce((n, r) => n + r.messages.filter((m) => m.ruleId === 'no-original-amount-arithmetic').length, 0);
console.log(`no-original-amount-arithmetic: ${original} in product code (blocking; the meter is this number)`);
const formatter = await eslint.loadFormatter('stylish');
const out = await formatter.format(results);
if (out) console.log(out);
const errors = results.reduce((n, r) => n + r.errorCount, 0);
const warnings = results.reduce((n, r) => n + r.warningCount, 0);
console.log(`files linted: ${results.length}   errors: ${errors}   warnings: ${warnings} (max 0)`);
process.exit(errors || warnings ? 1 : 0);
