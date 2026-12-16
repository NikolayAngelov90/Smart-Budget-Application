/**
 * @jest-environment node
 *
 * readJsonBody / invalidJsonResponse (Niki, 2026-12-16): a body that is not JSON is
 * reported as INVALID_JSON, never read as "nothing"; anything that is not a parse
 * failure still throws.
 */
import { invalidJsonResponse, readJsonBody } from '../readJsonBody';

const req = (body?: string) =>
  new Request('http://localhost/api/x', {
    method: 'POST',
    ...(body === undefined ? {} : { body, headers: { 'Content-Type': 'application/json' } }),
  });

describe('readJsonBody', () => {
  it('returns the parsed body', async () => {
    await expect(readJsonBody(req('{"a":1}'))).resolves.toEqual({ ok: true, body: { a: 1 } });
  });

  it('a JSON null is a body, not a failure', async () => {
    await expect(readJsonBody(req('null'))).resolves.toEqual({ ok: true, body: null });
  });

  it('must-find: a malformed body is INVALID_JSON, not null', async () => {
    await expect(readJsonBody(req('{"a":'))).resolves.toEqual({ ok: false, code: 'INVALID_JSON' });
  });

  it('a missing body is INVALID_JSON when a body is required', async () => {
    await expect(readJsonBody(req())).resolves.toEqual({ ok: false, code: 'INVALID_JSON' });
  });

  it('optional: a request with no body is fine', async () => {
    await expect(readJsonBody(req(), { optional: true })).resolves.toEqual({
      ok: true,
      body: undefined,
    });
  });

  it('optional: a body that IS sent must still be JSON', async () => {
    await expect(readJsonBody(req('nope'), { optional: true })).resolves.toEqual({
      ok: false,
      code: 'INVALID_JSON',
    });
  });

  it('a failure that is not a parse error is rethrown, not reported as INVALID_JSON', async () => {
    const used = req('{"a":1}');
    await used.json(); // the body is now consumed: a second read is a TypeError
    await expect(readJsonBody(used)).rejects.toMatchObject({ name: 'TypeError' });
  });
});

describe('invalidJsonResponse', () => {
  it('nested shape: 400 with code INVALID_JSON', async () => {
    const res = invalidJsonResponse();
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: { message: 'Request body is not valid JSON', code: 'INVALID_JSON' },
    });
  });

  it('flat shape: 400 with code INVALID_JSON', async () => {
    const res = invalidJsonResponse('flat');
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ code: 'INVALID_JSON' });
  });
});
