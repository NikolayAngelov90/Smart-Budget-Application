#!/usr/bin/env node
/**
 * The scheduled dependency audit (.github/workflows/dependency-audit.yml): does
 * the lockfile carry a CRITICAL advisory?
 *
 * WHY THIS EXISTS. GHSA-ghv9-86vm-4v8m (cross-spawn, critical) was published on
 * 2026-12-01 and nobody heard. The CI test job's `npm audit` step is
 * continue-on-error, so a new critical advisory fails nothing, and a PR job runs
 * only when someone pushes. This runs on a schedule and reports through the
 * scheduled-failure watchdog, so a new critical advisory opens an issue the way
 * #111 did, and `npm run status` shows it.
 *
 * It reads `npm audit --package-lock-only --json`: the lockfile, no install.
 * Exit 1 when a critical advisory is present, AND when the audit could not run
 * or answered with something unreadable: an audit that did not run is not a
 * pass. Exit 0 otherwise.
 *
 * For the watchdog it writes to $GITHUB_OUTPUT:
 *   signature - a fingerprint of WHICH critical advisories (sorted GHSA ids), so
 *               silencing one advisory does not silence a new one;
 *   details   - one line per critical advisory, and npm's counts.
 *
 * --dir <path>       audit the lockfile in that directory (default: cwd)
 * --from-json <file> read a saved `npm audit --json` instead of running npm
 *                    (the tests' seam; no network)
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
};

function readAudit() {
  const file = arg('--from-json');
  if (file) return readFileSync(file, 'utf8');
  const r = spawnSync('npm', ['audit', '--package-lock-only', '--json'], {
    cwd: arg('--dir') || process.cwd(),
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 64 * 1024 * 1024,
  });
  // npm audit exits non-zero when it FINDS vulnerabilities, so the exit code
  // alone means nothing here; the JSON says whether it ran.
  return r.stdout || r.stderr || '';
}

export function classify(raw) {
  let audit;
  try {
    audit = JSON.parse(raw);
  } catch {
    return {
      failed: true,
      signature: 'audit-did-not-run',
      lines: ['npm audit did not answer with JSON:', String(raw).slice(0, 400)],
    };
  }
  const counts = audit?.metadata?.vulnerabilities;
  if (audit?.error || !counts || typeof counts.critical !== 'number') {
    const why = audit?.error
      ? `${audit.error.code ?? ''} ${audit.error.summary ?? ''}`.trim()
      : 'no metadata.vulnerabilities in the answer';
    return {
      failed: true,
      signature: 'audit-did-not-run',
      lines: [`npm audit did not run: ${why}`],
    };
  }
  const advisories = new Map();
  for (const v of Object.values(audit.vulnerabilities ?? {})) {
    for (const via of v.via ?? []) {
      if (typeof via === 'object' && via.severity === 'critical') {
        const id = (String(via.url).match(/GHSA-[\w-]+/) || [via.url])[0];
        advisories.set(id, `${id}  ${via.name} ${v.range}: ${via.title}  ${via.url}`);
      }
    }
  }
  const total = `npm audit: ${counts.total} vulnerabilities (${counts.critical} critical, ${counts.high} high, ${counts.moderate} moderate, ${counts.low} low)`;
  if (counts.critical === 0 && advisories.size === 0) {
    return { failed: false, signature: 'none', lines: ['no critical advisory', total] };
  }
  const ids = [...advisories.keys()].sort();
  const signature = createHash('sha256').update(ids.join(',')).digest('hex').slice(0, 12);
  return {
    failed: true,
    signature,
    lines: [
      `${ids.length || counts.critical} critical advisor${ids.length === 1 ? 'y' : 'ies'} in the lockfile:`,
      ...ids.map((id) => advisories.get(id)),
      '',
      total,
      'Fix: the smallest upgrade that clears it, no downgrade (see docs/dependency-audit-2026-11-20.md).',
    ],
  };
}

const result = classify(readAudit());
console.log(result.lines.join('\n'));
console.log(`signature: ${result.signature}`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `signature=${result.signature}\ndetails<<WATCHDOG_EOF\n${result.lines.join('\n')}\nWATCHDOG_EOF\n`
  );
}
process.exit(result.failed ? 1 : 0);
