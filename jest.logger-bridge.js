/**
 * THE LOGGER BRIDGE for the masked-failure detector (silent-catch story, item c).
 *
 * The detector (scripts/ci/detect-masked-failures.sh) reads only what reaches
 * the console. Two kinds of logger call never do in a test run:
 *
 *   1. Every call in a test file that MOCKS @/lib/utils/logger (96 files on
 *      2026-12-17): the jest.fn records the call and prints nothing.
 *   2. logger.warn / info / debug with the REAL logger: under NODE_ENV=test its
 *      level is `error`, so they print nothing. 12 of the 17 "(non-fatal)" sites
 *      in src log with warn, so the detector was blind to them in EVERY file.
 *
 * This bridge RECORDS those calls (arguments + the call-time stack) and, after
 * each test, prints the ones that carry a detector signature ("is not a
 * function", "(non-fatal)") through the ORIGINAL console.error, as a normal
 * Jest console block. The recorded stack holds the test-file frame, so the
 * scanner attributes it to its it()/test() and honours expected-swallow markers
 * exactly as for any other swallow. Nothing is un-mocked, and tests that assert
 * on their logger mock see the same calls as before.
 *
 * Limits, stated so the detector's 0 is not mistaken for more:
 *   - A test that gives its logger mock its OWN implementation replaces the
 *     recorder: its calls are still read from mock.calls, but without a stack,
 *     so the scanner reports them UNATTRIBUTABLE (a finding, never hidden).
 *   - Only the two signatures are looked for, as before.
 *   - A real logger.error prints by itself; it is bridged only while the test
 *     has console.error mocked (otherwise it would be counted twice).
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const SIGNATURES = ['is not a function', '(non-fatal)'];
const METHODS = ['error', 'warn', 'info', 'debug'];
const BRIDGE_TAG = '[masked-failure-bridge]';

// Captured at load, before any test can spy on it.
const printError = console.error.bind(console);

function describeArg(a) {
  if (a instanceof Error || (a && typeof a === 'object' && 'message' in a && 'name' in a)) {
    return `${a.name}: ${a.message}`;
  }
  if (typeof a === 'string') return a;
  try {
    return JSON.stringify(a);
  } catch {
    // swallow-ok: an argument that cannot be serialised is shown by its type only
    return `<${typeof a}>`;
  }
}

function callStack() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 60;
  const stack = new Error('recorded call').stack ?? '';
  Error.stackTraceLimit = limit;
  return stack.split('\n').slice(1).join('\n');
}

/**
 * The logger THIS test file sees. Resolved inside the hooks, never at load:
 * this file runs before the test file's hoisted jest.mock(), so a load-time
 * require would get the real module while the code under test gets the mock.
 */
function currentLogger() {
  try {
    return require('@/lib/utils/logger').logger ?? null;
  } catch {
    // swallow-ok: a test environment without the module alias has no logger to bridge
    return null;
  }
}

const sameArgs = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

/** Per test: what was recorded, and where each mocked method's calls started. */
let recorded = [];
let baselines = new Map();
let wrapped = [];
let logger = null;

beforeEach(() => {
  recorded = [];
  baselines = new Map();
  wrapped = [];
  logger = currentLogger();
  if (!logger) return;
  for (const m of METHODS) {
    const fn = logger[m];
    if (typeof fn !== 'function') continue;
    if (jest.isMockFunction(fn)) {
      // 1. Mocked: record through an implementation, unless the test set its own.
      // The calls array AND its length: a test file's own beforeEach (which runs
      // after this one) may jest.clearAllMocks(), and Jest then REPLACES the
      // array. A bare count would skip that many of the test's own calls.
      baselines.set(m, { calls: fn.mock.calls, from: fn.mock.calls.length });
      if (!fn.getMockImplementation()) {
        const recorder = (...args) => {
          recorded.push({ method: m, how: 'logger mocked', args, stack: callStack() });
        };
        fn.mockImplementation(recorder);
        wrapped.push({ m, fn, recorder, mocked: true });
      }
    } else {
      // 2. Real: call through, and record what the level would hide.
      const original = fn;
      const bridged = function bridgedLog(...args) {
        const hidden = m !== 'error' || jest.isMockFunction(console.error);
        if (hidden) {
          recorded.push({
            method: m,
            how: m === 'error' ? 'console.error mocked' : `${m} not printed in tests`,
            args,
            stack: callStack(),
          });
        }
        return original.apply(this, args);
      };
      logger[m] = bridged;
      wrapped.push({ m, original, bridged, mocked: false });
    }
  }
});

afterEach(() => {
  if (!logger) return;
  const found = [];
  // Mocked methods: read mock.calls too, so a test's own implementation cannot
  // hide a call (it is reported, without a stack).
  for (const [m, base] of baselines) {
    const fn = logger[m];
    if (!jest.isMockFunction(fn)) continue;
    const unused = recorded.filter((r) => r.method === m && r.how === 'logger mocked');
    for (const args of fn.mock.calls.slice(fn.mock.calls === base.calls ? base.from : 0)) {
      const i = unused.findIndex((r) => sameArgs(r.args, args));
      if (i >= 0) found.push(unused.splice(i, 1)[0]);
      else found.push({ method: m, how: 'logger mocked, own implementation', args, stack: '' });
    }
  }
  found.push(...recorded.filter((r) => r.how !== 'logger mocked'));

  for (const r of found) {
    const text = r.args.map(describeArg).join(' ');
    if (!SIGNATURES.some((s) => text.includes(s))) continue;
    // The running test, for the scanner's fallback attribution when an async
    // boundary dropped the test-file frame from the recorded stack.
    const { testPath, currentTestName } = expect.getState();
    printError(
      `${BRIDGE_TAG} logger.${r.method} (${r.how}): ${text}\n` +
        `[masked-failure-bridge:test] ${testPath} :: ${currentTestName}\n${r.stack}`
    );
  }

  // Undo: our mock implementation, and our wrapper on the real logger (unless a
  // test has since replaced it, e.g. with a spy it did not restore).
  for (const w of wrapped) {
    if (w.mocked) {
      if (w.fn.getMockImplementation() === w.recorder) w.fn.mockImplementation(undefined);
    } else if (logger[w.m] === w.bridged) {
      logger[w.m] = w.original;
    }
  }
});
