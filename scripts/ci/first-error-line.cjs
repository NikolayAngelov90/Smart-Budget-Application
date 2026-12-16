/**
 * The line that says why a command failed, for a CI step that must turn RED with
 * the real error (Niki, 2026-12-16), not report a failure as a skip.
 *
 * Used by .github/workflows/test.yml's preview step through actions/github-script,
 * which runs CommonJS. Tested in scripts/__tests__/first-error-line.test.ts against
 * the real log of the failure it was written for.
 */
// `Error:` anywhere, so TypeError: and [Error: ...] count too.
const ERROR = /^(error\b|npm ERR!|> Build error occurred)|Error:/;

/** The first line of `output` that names an error, or the exit code when none does. */
function firstErrorLine(output, status) {
  const line = String(output ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => ERROR.test(l));
  return line ?? `exit ${status}`;
}

module.exports = { firstErrorLine };
