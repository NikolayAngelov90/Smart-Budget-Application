/**
 * @jest-environment node
 *
 * The inline appearance <script> in app/layout.tsx is a STRING
 * (dangerouslySetInnerHTML), so the no-silent-catch lint rule cannot see its
 * catches. This test is that rule for the one place it cannot reach: every
 * catch in the script must carry a swallow-ok comment with a reason (no logger
 * exists before hydration, so a reason is the only honest handling).
 */
import { readFileSync } from 'fs';
import path from 'path';

const LAYOUT = path.join(__dirname, '..', 'layout.tsx');

/** The body of every `catch(...){...}` in the inline script (no nested braces there). */
function inlineScriptCatches(source: string): string[] {
  const script = /__html:\s*`([\s\S]*?)`/.exec(source)?.[1];
  if (!script) throw new Error('inline script not found in layout.tsx');
  return [...script.matchAll(/catch\s*\([^)]*\)\s*\{([^}]*)\}/g)].map((m) => m[1] ?? '');
}

const REASON = /swallow-ok:\s*(.{15,})/;

describe('app/layout.tsx inline script: catches the lint rule cannot see', () => {
  it('finds the catches (3 today), so a parsing change cannot make this pass vacuously', () => {
    expect(inlineScriptCatches(readFileSync(LAYOUT, 'utf8')).length).toBeGreaterThanOrEqual(3);
  });

  it('every catch in it carries "swallow-ok: <reason>"', () => {
    const bare = inlineScriptCatches(readFileSync(LAYOUT, 'utf8')).filter((b) => !REASON.test(b));
    expect(bare).toEqual([]);
  });

  it('must-find: a bare catch or a reasonless swallow-ok in such a script is reported', () => {
    const planted =
      'x = { __html: `try{a()}catch(e){}\ntry{b()}catch(e){/* swallow-ok */}\ntry{c()}catch(e){/* swallow-ok: a reason long enough */}` }';
    expect(inlineScriptCatches(planted).filter((b) => !REASON.test(b))).toHaveLength(2);
  });
});
