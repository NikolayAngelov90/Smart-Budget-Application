/**
 * @jest-environment node
 *
 * The QA account check: by fingerprint, so the public repo never names the address.
 */
import { execFileSync } from 'node:child_process';

const path = jest.requireActual('path') as typeof import('path');
const ROOT = path.resolve(__dirname, '..', '..');

const check = (email: unknown) =>
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { isQaAccount } from './scripts/qa-account.mjs';
       process.stdout.write(String(isQaAccount(JSON.parse(process.argv[1]))));`,
      JSON.stringify(email),
    ],
    { cwd: ROOT, encoding: 'utf8' }
  );

it('the QA address, in any case and with spaces around it, is the QA account', () => {
  // The address itself comes from QA_EMAIL where it is set (CI); here only its shape is tested.
  const fromEnv = process.env.QA_EMAIL;
  if (fromEnv) expect(check(` ${fromEnv.toUpperCase()} `)).toBe('true');
});

it('MUST-FIND: another address, an empty one, or no string is not the QA account', () => {
  expect(check('someone@example.test')).toBe('false');
  expect(check('')).toBe('false');
  expect(check(null)).toBe('false');
});
