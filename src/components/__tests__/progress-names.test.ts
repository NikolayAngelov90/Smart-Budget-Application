/**
 * @jest-environment node
 *
 * 17-2: every progress bar has a name (axe: aria-progressbar-name, WCAG 4.1.2). A bar without
 * one is announced as "progress bar, 75%" with nothing saying of what. axe in CI sees only
 * the bars on screen for the seeded person; this sees every one in the code.
 *
 * A `<Progress` or `<CircularProgress` element passes when it has aria-label,
 * aria-labelledby, or aria-hidden (a bar inside a control that is named already).
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');

const SRC = path.resolve(__dirname, '..', '..');
const NAMED = /\baria-(label|labelledby|hidden)\b/;

/** Every product .tsx file. */
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : files(p);
    return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : [];
  });
}

/**
 * The opening tag of every bar: from `<Progress` to its own `>`. Braces and `>` inside a
 * string do not count; a tag that never closes is an error, never a pass.
 */
function bars(source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(/<(Progress|CircularProgress)(?=[\s>/])/g)) {
    let depth = 0;
    let quote = '';
    let end = m.index!;
    for (; end < source.length; end++) {
      const c = source[end];
      if (quote) {
        if (c === '\\') end++;
        else if (c === quote) quote = '';
      } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    if (end >= source.length) throw new Error(`a <${m[1]}> tag that never closes`);
    found.push(source.slice(m.index!, end + 1));
  }
  return found;
}

/** Attributes that look like a name but give none. */
const EMPTY_NAME =
  /\baria-hidden=\{\s*false\s*\}|\baria-(label|labelledby)=(""|''|\{\s*(undefined|null|''|"")\s*\})/g;

/** The bars without a name. Only a tag's own attributes count, not text inside an expression. */
function unnamedBars(source: string): string[] {
  return bars(source)
    .filter((tag) => {
      let own = tag.replace(EMPTY_NAME, '');
      for (let prev = ''; prev !== own; ) [prev, own] = [own, own.replace(/\{[^{}]*\}/g, '')];
      return !NAMED.test(own);
    })
    .map((tag) => tag.replace(/\s+/g, ' ').slice(0, 80));
}

test('MUST-FIND: a bar with no name, and one whose "label" sits inside an expression', () => {
  expect(unnamedBars('<Progress value={pct} size="sm" />')).toHaveLength(1);
  expect(unnamedBars('<CircularProgress value={pct}>{x}</CircularProgress>')).toHaveLength(1);
  expect(unnamedBars('<Progress value={pct} sx={{ note: "aria-label" }} />')).toHaveLength(1);
  expect(unnamedBars('<Progress sx={{ a: { b: { c: 1 } }, note: "aria-label" }} />')).toHaveLength(
    1
  );
});

test('MUST-FIND: a name that names nothing, and a tag that never closes', () => {
  expect(unnamedBars('<Progress value={pct} aria-hidden={false} />')).toHaveLength(1);
  expect(unnamedBars('<Progress value={pct} aria-label="" />')).toHaveLength(1);
  expect(unnamedBars('<Progress value={pct} aria-label={undefined} />')).toHaveLength(1);
  expect(() => unnamedBars('<Progress value={pct} label="}" ')).toThrow('never closes');
});

test('a brace or a > inside a string does not end or extend the tag', () => {
  expect(unnamedBars('<Progress title="a > b" aria-label="x" />')).toEqual([]);
  expect(unnamedBars('<Progress title="{" value={1} /> <p aria-label="y" />')).toHaveLength(1);
});

test('no file imports a bar under another name (the scan looks for the real names)', () => {
  const aliased = files(SRC).filter((f) =>
    /\b(Progress|CircularProgress)\s+as\s+\w+/.test(fs.readFileSync(f, 'utf8'))
  );
  expect(aliased).toEqual([]);
});

test('look-alikes pass: a label, labelledby, hidden, and components that are not bars', () => {
  expect(unnamedBars('<Progress value={pct} aria-label={t("spent")} />')).toEqual([]);
  expect(unnamedBars('<Progress value={pct} aria-labelledby="h" />')).toEqual([]);
  expect(unnamedBars('<CircularProgress value={pct} aria-hidden>{x}</CircularProgress>')).toEqual(
    []
  );
  expect(unnamedBars('<ProgressLabel>x</ProgressLabel>')).toEqual([]);
  expect(unnamedBars('<CircularProgressLabel>x</CircularProgressLabel>')).toEqual([]);
});

test('the scan sees the product: at least the 17 bars there were when this was written (2026-12-23)', () => {
  const all = files(SRC).flatMap((f) => bars(fs.readFileSync(f, 'utf8')));
  expect(all.length).toBeGreaterThanOrEqual(17);
});

test('every progress bar in the product has a name', () => {
  const offenders = files(SRC).flatMap((f) =>
    unnamedBars(fs.readFileSync(f, 'utf8')).map((tag) => `${path.relative(SRC, f)}: ${tag}`)
  );
  expect(offenders).toEqual([]);
});
