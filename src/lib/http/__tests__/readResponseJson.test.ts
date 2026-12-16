/**
 * @jest-environment node
 *
 * readResponseJson (Niki, 2026-12-16): a response that is not JSON gives null, and
 * nothing else is swallowed.
 */
import { readResponseJson } from '../readResponseJson';

describe('readResponseJson', () => {
  it('returns the parsed body', async () => {
    await expect(readResponseJson(new Response('{"error":{"code":"X"}}'))).resolves.toEqual({
      error: { code: 'X' },
    });
  });

  it('a platform error page (HTML) gives null', async () => {
    await expect(
      readResponseJson(new Response('<html>502 Bad Gateway</html>'))
    ).resolves.toBeNull();
  });

  it('an empty body gives null', async () => {
    await expect(readResponseJson(new Response(''))).resolves.toBeNull();
  });

  it('a body already read is a bug and is rethrown, not turned into null', async () => {
    const res = new Response('{}');
    await res.json();
    await expect(readResponseJson(res)).rejects.toMatchObject({ name: 'TypeError' });
  });
});
