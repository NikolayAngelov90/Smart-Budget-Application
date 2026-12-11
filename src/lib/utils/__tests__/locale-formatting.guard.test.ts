/**
 * @jest-environment node
 *
 * Every user-visible number, amount and date is formatted in the APP's language
 * (Phase B, 2026-12-03). The type checker enforces it for our own formatters
 * (formatCurrency, formatAmount, formatCurrencyWithSign and the date helpers take a
 * required `SupportedLocale`; see the @ts-expect-error lines in currency.test.ts).
 * This guard covers what the type checker cannot see, on the TypeScript syntax
 * tree of every product file:
 *   1. `Intl.*` formatters with no locale, `undefined`, or a hard-coded English one;
 *   2. `toLocaleString / toLocaleDateString / toLocaleTimeString` with no locale;
 *   3. date-fns `format` with a pattern that renders month or day NAMES
 *      (MMM, EEE, LLL, PP, do, ...) and no `locale` option;
 *   4. date-fns relative times (formatDistance*, formatRelative, formatDuration)
 *      with no `locale`;
 *   5. in a component: `toFixed` (a point, where Bulgarian has a comma) and a date
 *      pattern with the month before the day ("дек 9"); formatPercent, formatNumber
 *      and formatDay know both languages.
 * Machine formats (yyyy-MM-dd keys, a timezone lookup, an hour parsed as a
 * number) are not user-visible; the few that use Intl are listed below, each
 * with its reason, and an entry that no longer matches fails (no stale passes).
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
const ts = jest.requireActual('typescript') as typeof import('typescript');

const ROOT = path.resolve(__dirname, '../../../..');

function productFiles(dir = 'src'): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) {
      if (['__tests__', 'test-utils', '__mocks__'].includes(e.name)) continue;
      out.push(...productFiles(rel));
    } else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec|d)\.tsx?$/.test(e.name)) {
      out.push(rel);
    }
  }
  return out;
}

const INTL = /^Intl\.(NumberFormat|DateTimeFormat|RelativeTimeFormat|PluralRules|ListFormat)$/;
const TO_LOCALE = /\.(toLocaleString|toLocaleDateString|toLocaleTimeString)$/;
const NAME_TOKENS = /MMM|LLL|EEE|eee|ccc|PP|\bdo\b|\bp\b|aaa/;
const RELATIVE =
  /^(formatDistance|formatDistanceToNow|formatDistanceStrict|formatRelative|formatDuration)$/;

/** Each violation: `file:line  what`. */
export function scan(file: string, source: string): string[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const usesDateFns = /from ['"]date-fns['"]/.test(source);
  const out: string[] = [];
  const at = (n: import('typescript').Node, what: string) =>
    out.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}  ${what}`);
  const hasLocale = (args: readonly import('typescript').Expression[]) =>
    args.some((a) => /\blocale\b/.test(a.getText(sf)));
  const noLocaleArg = (a?: import('typescript').Expression) =>
    !a ||
    (ts.isIdentifier(a) && a.text === 'undefined') ||
    (ts.isStringLiteral(a) && /^en/i.test(a.text));
  const visit = (node: import('typescript').Node) => {
    if (
      (ts.isNewExpression(node) || ts.isCallExpression(node)) &&
      INTL.test(node.expression.getText(sf))
    ) {
      const args = node.arguments ?? ts.factory.createNodeArray();
      if (noLocaleArg(args[0])) {
        // `Intl.DateTimeFormat().resolvedOptions()` asks for the time zone, it formats nothing
        const parent = node.parent;
        const resolved =
          parent && ts.isPropertyAccessExpression(parent) && parent.name.text === 'resolvedOptions';
        if (!resolved)
          at(
            node,
            `${node.expression.getText(sf)}(${args[0] ? args[0].getText(sf) : ''}) - no app locale`
          );
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sf);
      if (TO_LOCALE.test(callee) && noLocaleArg(node.arguments[0]))
        at(node, `${callee.split('.').pop()}() - no app locale`);
      if (usesDateFns && callee === 'format' && node.arguments[1]) {
        const pattern = node.arguments[1];
        const text =
          ts.isStringLiteral(pattern) || ts.isNoSubstitutionTemplateLiteral(pattern)
            ? pattern.text
            : '';
        if (NAME_TOKENS.test(text) && !hasLocale(node.arguments.slice(2)))
          at(node, `format(…, '${text}') - names without a locale`);
      }
      if (file.endsWith('x') && callee.endsWith('.toFixed')) at(node, `${callee}()`);
      if (file.endsWith('x') && usesDateFns && callee === 'format') {
        const pattern = node.arguments[1]?.getText(sf) ?? '';
        if (/MMM+ d/.test(pattern)) at(node, `format(…, ${pattern}) - the English order`);
      }
      if (usesDateFns && RELATIVE.test(callee) && !hasLocale(node.arguments))
        at(node, `${callee}() - relative time without a locale`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Not user-visible: machine formats that use Intl. Keyed by `file  what`, each with its reason. */
const ALLOWED: Record<string, string> = {
  "src/lib/utils/date.ts  Intl.DateTimeFormat('en-CA') - no app locale":
    "en-CA only to produce yyyy-mm-dd (a machine date in the person's time zone)",
  "src/lib/services/pushService.ts  Intl.DateTimeFormat('en-US') - no app locale":
    'reads the local HOUR as a number for quiet hours; nothing is shown',
  'src/components/categories/BudgetEditor.tsx  budget.limit_amount.toFixed()':
    'the value of an input, which reads both a comma and a point',
  'src/components/transactions/TransactionEntryModal.tsx  parsed.toFixed()':
    'the value of an input, which reads both a comma and a point',
  'src/components/transactions/TransactionEntryModal.tsx  transaction.amount.toFixed()':
    'the value of an input, which reads both a comma and a point',
  'src/components/goals/MilestoneOverlay.tsx  (Math.random() * 1.2).toFixed()':
    'the delay of an animation; nothing is shown',
};
const key = (v: string) => v.replace(/:\d+ {2}/, '  ');

describe('every user-visible number and date takes the app locale', () => {
  const files = productFiles();

  test('CONTROL: the scan reads the product tree', () => {
    expect(files.length).toBeGreaterThan(300);
  });

  test('no formatter without the app locale in product code, except the listed machine formats', () => {
    const found = files.flatMap((f) => scan(f, fs.readFileSync(path.join(ROOT, f), 'utf8')));
    expect(found.filter((v) => !(key(v) in ALLOWED))).toEqual([]);
    // Every allowance still matches something; a stale one is removed, not kept.
    expect(Object.keys(ALLOWED).filter((k) => !found.some((v) => key(v) === k))).toEqual([]);
  });

  test('MUST-FIND, on a synthetic fixture: every shape it guards, and none of the right forms', () => {
    const fixture = [
      "import { format, formatDistanceToNow } from 'date-fns';",
      'const a = new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR" });',
      'const b = new Intl.DateTimeFormat();',
      "const c = Intl.NumberFormat('en-US');",
      'const d = new Date().toLocaleDateString();',
      "const e = format(new Date(), 'MMMM yyyy');",
      'const f = formatDistanceToNow(new Date(), { addSuffix: true });',
      // the right forms:
      'const g = new Intl.NumberFormat(intlLocale(locale));',
      'const h = new Date().toLocaleDateString(intlLocale(locale));',
      "const i = format(new Date(), 'MMMM yyyy', { locale: getDateLocale(locale) });",
      "const j = format(new Date(), 'yyyy-MM-dd');",
      'const k = formatDistanceToNow(new Date(), { addSuffix: true, locale: getDateLocale(locale) });',
      'const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;',
    ].join('\n');
    const hits = scan('src/fixture.ts', fixture).map((v) => v.replace(/^src\/fixture\.ts:/, ''));
    expect(hits).toEqual([
      '2  Intl.NumberFormat(undefined) - no app locale',
      '3  Intl.DateTimeFormat() - no app locale',
      "4  Intl.NumberFormat('en-US') - no app locale",
      '5  toLocaleDateString() - no app locale',
      "6  format(…, 'MMMM yyyy') - names without a locale",
      '7  formatDistanceToNow() - relative time without a locale',
    ]);

    const component = [
      "import { format } from 'date-fns';",
      'const a = `${rate.toFixed(1)}%`;',
      "const b = format(day, 'MMM d, yyyy', { locale: dateLocale });",
      // the right forms:
      'const c = formatPercent(rate, locale);',
      'const d = formatDay(day, locale);',
      "const e = format(day, 'd MMM', { locale: dateLocale });",
    ].join('\n');
    expect(scan('src/fixture.tsx', component)).toEqual([
      'src/fixture.tsx:2  rate.toFixed()',
      "src/fixture.tsx:3  format(…, 'MMM d, yyyy') - the English order",
    ]);
  });
});
