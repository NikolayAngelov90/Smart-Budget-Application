/**
 * @jest-environment node
 *
 * The message files (about 160 KB) reach a page as the texts of ONE language, through
 * the provider. A browser module that imports them, directly or through another
 * module, ships both files to everybody. exportService.ts did, by importing the app's
 * name from the manifest module (2026-12-11).
 */
export {}; // a module, so its names cannot clash with another test file's
const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
const ROOT = process.cwd();

/** Reads one namespace through a static path, so the bundler drops the rest (checked in a build). */
const READS_ONE_PART = ['src/lib/categories/categoryName.ts'];

type Sources = Record<string, string>;
const walk = (dir: string): string[] =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });

/** What a module imports at run time ("import type" is gone by then). */
function imports(file: string, sources: Sources): string[] {
  const found = sources[file]!.matchAll(
    /(?:^|\n)\s*(?:import(?!\s+type\b)[^;'"]*?|export[^;'"]*?\bfrom\s*)['"]([^'"]+)['"]/g
  );
  return [...found].flatMap(([, spec]) => {
    if (/messages\/(en|bg)\.json$/.test(spec!)) return ['messages'];
    if (!/^(@\/|\.)/.test(spec!)) return [];
    const base = spec!.startsWith('@/')
      ? spec!.replace('@/', 'src/')
      : path.posix.join(path.posix.dirname(file), spec!);
    const hit = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
      (candidate) => candidate in sources
    );
    return hit ? [hit] : [];
  });
}

/** The way from a browser module to the message files, or null. */
function wayToMessages(start: string, sources: Sources): string | null {
  const queue: string[][] = [[start]];
  const seen = new Set([start]);
  while (queue.length > 0) {
    const way = queue.shift()!;
    for (const next of imports(way.at(-1)!, sources)) {
      if (next === 'messages') return way.join(' -> ');
      if (seen.has(next) || READS_ONE_PART.includes(next)) continue;
      seen.add(next);
      queue.push([...way, next]);
    }
  }
  return null;
}
const browser = (sources: Sources) =>
  Object.keys(sources).filter((file) =>
    /^\s*(\/\*[\s\S]*?\*\/\s*)?['"]use client['"]/.test(sources[file]!)
  );

const SOURCES: Sources = Object.fromEntries(
  walk('src').map((file) => [file, fs.readFileSync(path.join(ROOT, file), 'utf8')])
);

test('no browser module reaches the message files', () => {
  expect(browser(SOURCES).length).toBeGreaterThan(100); // the scan sees the app
  expect(browser(SOURCES).flatMap((file) => wayToMessages(file, SOURCES) ?? [])).toEqual([]);
});

test('MUST-FIND: the way exportService had', () => {
  const planted = {
    'src/page.tsx': "'use client';\nimport {\n  x,\n} from '@/lib/export';",
    'src/lib/export.ts': "import type { T } from './types';\nimport { NAME } from './manifest';",
    'src/lib/manifest.ts': "import en from '../../messages/en.json';",
    'src/lib/types.ts': "import bg from '../../messages/bg.json';",
  };
  expect(browser(planted).map((file) => wayToMessages(file, planted))).toEqual([
    'src/page.tsx -> src/lib/export.ts -> src/lib/manifest.ts',
  ]);
});
