// no-silent-catch must-find: EVERY catch here must be reported (8). lint.mjs
// lints this as if it lived in every product directory, as .ts and .tsx.
declare function work(): void;
declare function later(): Promise<number>;

export function shapes() {
  // 1. bare catch {}
  try {
    work();
  } catch {}
  // 2. catch (e) {}
  try {
    work();
  } catch (e) {}
  // 3. comment-only
  try {
    work();
  } catch {
    // nothing to see here
  }
  // 4. swallow-ok with NO reason
  try {
    work();
  } catch {
    // swallow-ok
  }
  // 5. swallow-ok with a token reason
  try {
    work();
  } catch {
    // swallow-ok: intentional
  }
  // 6. .catch(() => {})
  later().catch(() => {});
  // 7. .catch(() => null)
  later().catch(() => null);
  // 8. the only throw is in a NESTED function, which is not this catch's code
  try {
    work();
  } catch (e) {
    const rethrowLater = () => {
      throw e;
    };
    void rethrowLater;
  }
}
