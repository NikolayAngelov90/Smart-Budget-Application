// no-silent-catch must-NOT-find: none of these may be reported.
declare function work(): void;
declare function later(): Promise<number>;
declare const logger: { warn: (...a: unknown[]) => void };
declare function toast(o: object): void;
declare function setError(code: string): void;

export function handled() {
  try {
    work();
  } catch (e) {
    throw e;
  }
  try {
    work();
  } catch (error) {
    logger.warn('Tag', '[CODE] context', error);
  }
  try {
    work();
  } catch (error) {
    console.error('failed', error);
  }
  try {
    work();
  } catch {
    toast({ status: 'error' });
  }
  try {
    work();
  } catch {
    setError('turnOnFailed');
  }
  try {
    work();
  } catch {
    // swallow-ok: the fallback below is this function's documented "unknown" value
  }
  later().catch((e) => logger.warn('Tag', '[CODE]', e));
  later().catch((e) => e);
}

export function returnsTheError(): { ok: boolean; error?: unknown } {
  try {
    work();
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}
