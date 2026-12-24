/**
 * The service worker's activate handler (worker/index.ts, merged into public/sw.js by next-pwa)
 * deletes the answer cache old installs filled ("api-cache") and nothing else: the page caches
 * stay for offline use (review P1/A14, 2026-12-24).
 */
it('on activation, only "api-cache" is deleted', async () => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const spy = jest.spyOn(self, 'addEventListener').mockImplementation(((
    type: string,
    handler: (event: unknown) => void
  ) => {
    handlers[type] = handler;
  }) as typeof self.addEventListener);
  const deleted: string[] = [];
  (globalThis as { caches?: unknown }).caches = {
    delete: jest.fn(async (name: string) => {
      deleted.push(name);
      return true;
    }),
  };
  try {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../index');
    });
    const waits: Promise<unknown>[] = [];
    handlers.activate!({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(deleted).toEqual(['api-cache']);
  } finally {
    spy.mockRestore();
    delete (globalThis as { caches?: unknown }).caches;
  }
});
