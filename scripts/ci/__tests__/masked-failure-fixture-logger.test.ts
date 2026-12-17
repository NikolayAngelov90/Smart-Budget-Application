/**
 * MUST-FIND CONTROL, logger half (silent-catch story): a swallow that goes
 * through a MOCKED logger. Before jest.logger-bridge.js this printed nothing,
 * so the detector could not see it. Deliberately dirty, like its sibling
 * masked-failure-fixture.test.ts, and ignored by the ordinary suite by the
 * same pattern; only detect-masked-failures.sh runs it.
 */
import { logger } from '@/lib/utils/logger';
import { bestEffortAfterATimer } from './masked-failure-fixture-support';

jest.mock('@/lib/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

/** Production's shape: best-effort work, failure logged as non-fatal through the logger. */
function bestEffortViaLogger(): string {
  try {
    throw new TypeError('db.from(...).maybeSingle is not a function');
  } catch (err) {
    logger.warn('FixtureService', 'fixture path failed (non-fatal):', err);
    return 'swallowed';
  }
}

describe('masked-failure detector control, mocked logger', () => {
  // Like many real suites. It runs AFTER the bridge's own beforeEach and replaces
  // the mock's calls array; the bridge once counted from the old length and so
  // missed a test's swallow after a logging test (found 2026-12-17). The marked
  // tests below then read as STALE, and the control fails.
  beforeEach(() => jest.clearAllMocks());

  it('PASSES while a mocked logger absorbs a non-fatal failure', () => {
    expect(bestEffortViaLogger()).toBe('swallowed');
    // The test may still assert on its mock: the bridge does not change mock.calls.
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  // detector: expected-swallow — fixture: a MARKED swallow through a mocked logger is explained
  it('swallows through the mocked logger on purpose, and says so', () => {
    expect(bestEffortViaLogger()).toBe('swallowed');
  });

  // detector: expected-swallow — fixture: a marked swallow with NO test-file frame is attributed by the running test's name
  it('swallows after a timer on purpose, and says so', async () => {
    await expect(bestEffortAfterATimer()).resolves.toBe('swallowed');
  });
});
