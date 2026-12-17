/**
 * Support for masked-failure-fixture-logger.test.ts: production-shaped code that
 * lives OUTSIDE the test file, as a route does. Its timer callback logs with no
 * test-file frame anywhere in the stack (V8 keeps async frames across an await,
 * not across a timer), which is the case the scanner attributes by test NAME.
 */
import { logger } from '@/lib/utils/logger';

export function bestEffortAfterATimer(): Promise<string> {
  return new Promise((resolve) => {
    setTimeout(() => {
      logger.warn('FixtureService', 'timer path failed (non-fatal):', new Error('timer step failed'));
      resolve('swallowed');
    }, 0);
  });
}
