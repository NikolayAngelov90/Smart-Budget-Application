/**
 * MUST-FIND CONTROL, real-logger half (silent-catch story): a swallow logged
 * with the REAL logger's warn. Under NODE_ENV=test the logger prints only
 * `error`, so before jest.logger-bridge.js this was invisible in EVERY file.
 * Deliberately dirty; ignored by the ordinary suite by the same pattern as its
 * siblings; only detect-masked-failures.sh runs it.
 */
import { logger } from '@/lib/utils/logger';

function bestEffortWithRealLogger(): string {
  try {
    throw new Error('best-effort step failed');
  } catch (err) {
    logger.warn('FixtureService', 'real-logger path failed (non-fatal):', err);
    return 'swallowed';
  }
}

describe('masked-failure detector control, real logger warn', () => {
  it('PASSES while the real logger.warn (not printed in tests) absorbs a failure', () => {
    expect(jest.isMockFunction(logger.warn)).toBe(false);
    expect(bestEffortWithRealLogger()).toBe('swallowed');
  });
});
