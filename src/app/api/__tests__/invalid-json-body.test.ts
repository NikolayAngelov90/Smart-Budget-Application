/**
 * @jest-environment node
 *
 * Every API handler that reads a JSON body answers a malformed one with 400 and the
 * stable code INVALID_JSON (Niki, 2026-12-16). The handler list is DERIVED from the
 * route sources (each `readJsonBody(` call and the exported handler around it), so
 * a new route that reads a body is swept automatically; and no route may go back to
 * `.json().catch(`, which read a bad body as "nothing".
 */
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(async () => ({
    auth: {
      getUser: jest.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })),
    },
  })),
  // Reached only after the body is read; a malformed body must never get there.
  createServiceRoleClient: jest.fn(() => {
    throw new Error('service-role client reached before the body was checked');
  }),
}));

jest.mock('@/lib/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

const API = join(__dirname, '..');

const routeFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : routeFiles(p);
    return name === 'route.ts' ? [p] : [];
  });

/** [file, exported handler] for every handler whose body calls readJsonBody. */
const handlersReadingBodies = routeFiles(API).flatMap((file) => {
  const src = readFileSync(file, 'utf8');
  const found: Array<[string, string]> = [];
  const re = /export async function (\w+)\(([\s\S]*?)\n\}\n/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[1] && m[0].includes('readJsonBody(')) found.push([file, m[1]]);
  }
  return found;
});

const ID = '11111111-1111-4111-8111-111111111111';

describe('a malformed JSON body', () => {
  it('the sweep found the handlers (all 19 converted sites, at least)', () => {
    expect(handlersReadingBodies.length).toBeGreaterThanOrEqual(19);
  });

  it('no route reads a body with .json().catch(...)', () => {
    const offenders = routeFiles(API).filter((f) =>
      /\.json\(\)\s*\.catch\(/.test(readFileSync(f, 'utf8'))
    );
    expect(offenders.map((f) => relative(API, f))).toEqual([]);
  });

  it.each(handlersReadingBodies.map(([f, m]) => [`${m} ${relative(API, f)}`, f, m]))(
    '%s answers 400 INVALID_JSON',
    async (_label, file, method) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(file) as Record<string, (...a: unknown[]) => Promise<Response>>;
      const request = new Request('http://localhost/api/x', {
        method,
        body: '{"not json',
        headers: { 'Content-Type': 'application/json' },
      });
      const handler = mod[method];
      if (!handler) throw new Error(`${file} does not export ${method}`);
      const res = await handler(request, { params: Promise.resolve({ id: ID }) });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { code?: string; error?: { code?: string } };
      expect(body.error?.code ?? body.code).toBe('INVALID_JSON');
    }
  );
});
