/**
 * The owner tag of the saved cache: a one-way hash of the user id, the same every time for the
 * same person, different for another, never the id or the email; and the cookie reader accepts
 * only a well-formed tag.
 */
/** @jest-environment node */
import { webcrypto } from 'node:crypto';
import { OWNER_COOKIE, ownerTag, readOwnerCookie } from '../cacheOwner';

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle });
}

const ID_A = '6f1c2a4e-9b7d-4c3e-8a2f-1d5e7b9c0a11';
const ID_B = '0a9b8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d';

it('is 64 hex characters, the same for the same id, different for another', async () => {
  const a = await ownerTag(ID_A);
  expect(a).toMatch(/^[0-9a-f]{64}$/);
  expect(await ownerTag(ID_A)).toBe(a);
  expect(await ownerTag(ID_B)).not.toBe(a);
});

it('is not the id, holds no part of it, and is not a bare hash of it (a fixed label is mixed in)', async () => {
  const a = await ownerTag(ID_A);
  expect(a).not.toContain(ID_A.replace(/-/g, ''));
  for (const part of ID_A.split('-')) expect(a).not.toContain(part);
  const bare = Buffer.from(
    await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(ID_A))
  ).toString('hex');
  expect(a).not.toBe(bare);
});

it('reads only a well-formed tag from the cookie string', async () => {
  const tag = await ownerTag(ID_A);
  expect(readOwnerCookie(`a=1; ${OWNER_COOKIE}=${tag}; b=2`)).toBe(tag);
  expect(readOwnerCookie('a=1')).toBeNull();
  expect(readOwnerCookie(`${OWNER_COOKIE}=`)).toBeNull();
  expect(readOwnerCookie(`${OWNER_COOKIE}=${ID_A}`)).toBeNull();
  expect(readOwnerCookie(`${OWNER_COOKIE}=${tag.toUpperCase()}`)).toBeNull();
  expect(readOwnerCookie(`x${OWNER_COOKIE}=${tag}`)).toBeNull();
});
