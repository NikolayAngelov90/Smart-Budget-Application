/**
 * @jest-environment node
 *
 * The server is the only one that calls the rate source (Niki, 2026-12-17).
 *   1. The rate source's address appears in exactly one product file, ecbRates.ts.
 *   2. No browser module ('use client') reaches ecbRates, directly or through the
 *      modules that import it, so the browser can never fetch or supply a rate.
 * (ecbRates also throws when it runs where `window` exists: ecbRates.test.ts.)
 */
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';

const SRC = path.join(__dirname, '../../..');
const ECB = path.join(SRC, 'lib', 'services', 'ecbRates.ts');

const productFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory())
      return ['__tests__', 'test-utils', '__mocks__'].includes(name) ? [] : productFiles(p);
    return /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) ? [p] : [];
  });

const files = productFiles(SRC);
const source = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));

/** '@/lib/services/x' or a relative import -> the file it resolves to, if it is one of ours. */
function resolveImport(from: string, spec: string): string | undefined {
  const base = spec.startsWith('@/')
    ? path.join(SRC, spec.slice(2))
    : spec.startsWith('.')
      ? path.resolve(path.dirname(from), spec)
      : undefined;
  if (!base) return undefined;
  return [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((c) => source.has(c));
}

/** Every product file whose imports reach `target`, `target` included. */
function reaching(target: string): Set<string> {
  const importsOf = new Map<string, string[]>();
  for (const [f, text] of source) {
    // `import type` is erased at build: it bundles nothing, so it reaches nothing.
    const statements = [
      ...text.matchAll(/^\s*(?:import|export)\s+(type\s+)?[^;]*?from\s+['"]([^'"]+)['"]/gm),
    ]
      .filter((m) => !m[1])
      .map((m) => m[2]!);
    const dynamic = [...text.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]!);
    const specs = [...statements, ...dynamic];
    importsOf.set(
      f,
      specs.map((s) => resolveImport(f, s)).filter((x): x is string => !!x)
    );
  }
  const found = new Set([target]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [f, deps] of importsOf) {
      if (!found.has(f) && deps.some((d) => found.has(d))) {
        found.add(f);
        grew = true;
      }
    }
  }
  return found;
}

const isClient = (text: string) => /^\s*['"]use client['"]/m.test(text.slice(0, 300));

describe('the rate source is called by the server only', () => {
  it('its address appears only in ecbRates.ts', () => {
    const mentions = files.filter((f) => /frankfurter\.dev/i.test(source.get(f)!));
    expect(mentions.map((f) => path.relative(SRC, f))).toEqual([path.relative(SRC, ECB)]);
  });

  it('no browser module reaches ecbRates', () => {
    const reach = reaching(ECB);
    // Non-vacuous: the server paths that should reach it do.
    expect(reach.has(path.join(SRC, 'lib', 'services', 'transactionConversion.ts'))).toBe(true);
    expect(reach.has(path.join(SRC, 'app', 'api', 'transactions', 'route.ts'))).toBe(true);
    const clients = [...reach].filter((f) => isClient(source.get(f)!));
    expect(clients.map((f) => path.relative(SRC, f))).toEqual([]);
  });

  it('must-find: a type-only import does not count, a real one does', () => {
    const typeOnly = path.join(SRC, 'components', '__type_only__.tsx');
    source.set(
      typeOnly,
      "'use client';\nimport type { ConversionResult } from '@/lib/services/transactionConversion';\n"
    );
    try {
      expect(reaching(ECB).has(typeOnly)).toBe(false);
    } finally {
      source.delete(typeOnly);
    }
  });

  it('must-find: a client module importing a reaching module is seen', () => {
    const planted = path.join(SRC, 'components', '__planted__.tsx');
    source.set(
      planted,
      "'use client';\nimport { convertAfterWrite } from '@/lib/services/transactionConversion';\n"
    );
    try {
      const clients = [...reaching(ECB)].filter((f) => isClient(source.get(f)!));
      expect(clients).toContain(planted);
    } finally {
      source.delete(planted);
    }
  });
});
