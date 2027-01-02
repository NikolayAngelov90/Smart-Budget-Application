/**
 * @jest-environment node
 *
 * A RAW CATEGORY NAME NEVER REACHES A PERSON (Phase D).
 *
 * The type StoredCategoryName makes rendering one, or passing it where text is
 * wanted, a compile error. Four things the compiler allows are looked for here, with
 * its own type information: a stored name inside a `template` or joined with +, a
 * category described with a plain `name: string` (fetched JSON has no type, so such a
 * description would be believed), and the two casts used outside their places.
 *
 * And A TRANSACTION'S CATEGORY CAN BE MISSING (noCategory.ts): a description of a
 * transaction whose category is not `| null` is found too. That one crashed the home page
 * and the transactions of everybody who had been removed from a household.
 */
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const MODULE = 'src/lib/categories/categoryName.ts';

/** Who may read the stored name as text, and why. Everything else is for a person. */
const MAY_MATCH: Record<string, string> = {
  'src/app/api/categories/[id]/route.ts': 'is this a rename?',
  'src/app/api/transactions/route.ts': 'search by category name',
  'src/lib/services/householdService.ts': 'the Roommates keywords',
};
/** Who may say "this string is a stored name". */
const MAY_CAST: Record<string, string> = {
  'src/app/api/categories/route.ts': 'is the name taken?',
  'src/app/api/categories/[id]/route.ts': 'is the name taken?',
  'src/lib/accountNotices/noticeMessage.ts': 'a notice stores names without ids',
};
/** Plain names that are right: what is written, or ALREADY the shown name. */
const SHOWN: Record<string, string> = {
  'src/app/api/categories/[id]/route.ts': 'the new name, to be stored',
  'src/components/budgets/BudgetEditor.tsx': 'the page passes the shown name',
  'src/types/export.types.ts': 'the rows of the PDF',
  'src/components/dashboard/CategorySpendingChart.tsx': 'the points of the chart',
};

/** What is sent to be stored is text: a table's Insert and Update, and the *Input types. */
const isInput = (node: ts.InterfaceDeclaration | ts.TypeLiteralNode) =>
  /^(Insert|Update|\w*Input)$/.test(
    (ts.isInterfaceDeclaration(node)
      ? node.name
      : (node.parent as ts.PropertySignature).name
    )?.getText() ?? ''
  );

type Finding = { file: string; what: string };

function scan(program: ts.Program, files: (file: string) => boolean): Finding[] {
  const checker = program.getTypeChecker();
  const found: Finding[] = [];
  const isStored = (node: ts.Expression) => {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
    return (type.isUnion() ? type.types : [type]).some(
      (t) => (t.symbol ?? t.aliasSymbol)?.name === 'StoredCategoryName'
    );
  };
  for (const source of program.getSourceFiles()) {
    const file = path.relative(ROOT, source.fileName).split(path.sep).join('/');
    if (!files(file)) continue;
    const add = (what: string) => found.push({ file, what });
    const visit = (node: ts.Node): void => {
      if (ts.isTemplateSpan(node) && isStored(node.expression)) add('template');
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
        (isStored(node.left) || isStored(node.right))
      ) {
        add('joined');
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const callee = node.expression.text;
        if (callee === 'storedName' || callee === 'asStoredName') add(callee);
        if (callee === 'String' && node.arguments[0] && isStored(node.arguments[0])) add('joined');
      }
      if ((ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node)) && !isInput(node)) {
        const text = new Map(
          node.members
            .filter(ts.isPropertySignature)
            .map((m) => [m.name.getText(source), m.type?.getText(source)])
        );
        const plain = (name: string) => /^string( \| null)?$/.test(text.get(name) ?? '');
        if (plain('category_name') || plain('categoryName')) add('described');
        if (plain('name') && text.has('color')) add('described');
        // A row with an amount and a category, as the join answers it
        const category = node.members.find(
          (m): m is ts.PropertySignature =>
            ts.isPropertySignature(m) && /^categor(y|ies)$/.test(m.name.getText(source))
        );
        if (text.has('amount') && text.has('date') && category?.type) {
          const type = checker.getTypeFromTypeNode(category.type);
          if (checker.getPropertyOfType(type, 'color')) add('category never missing');
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

const config = ts.parseJsonConfigFileContent(
  ts.readConfigFile(path.join(ROOT, 'tsconfig.json'), ts.sys.readFile).config,
  ts.sys,
  ROOT
);
const product = (file: string) =>
  file.startsWith('src/') && !/__tests__|test-utils/.test(file) && file !== MODULE;

// Both scans in one program: building it is what takes the time.
const PLANTED = path.join(ROOT, 'src/lib/categories/__tests__/planted.ts');
const planted = `
  import { asStoredName, storedName, type StoredCategoryName } from '@/lib/categories/categoryName';
  declare const c: { name: StoredCategoryName; maybe?: StoredCategoryName | null };
  export const inTemplate = \`Budget for \${c.name}\`;
  export const optional = \`Budget for \${c.maybe}\`;
  export const joined = 'Budget for ' + c.name;
  export const asString = String(c.name);
  export const read = storedName(c.name);
  export const cast = asStoredName('x');
  export interface Fetched { id: string; name: string; color: string }
  export type Answer = { category_name: string | null };
  type Joined = { name: StoredCategoryName; color: string };
  export interface Crashes { amount: number; date: string; category: Joined }
  export interface Right { amount: number; date: string; category: Joined | null }
  export const fine = \`\${c.name === asStoredName('y')} \${'text'}\`;
`;
const host = ts.createCompilerHost(config.options);
const { getSourceFile, fileExists } = host;
const same = (a: string) => path.resolve(a) === PLANTED;
host.fileExists = (file) => same(file) || fileExists(file);
host.getSourceFile = (file, ...rest) =>
  same(file)
    ? ts.createSourceFile(file, planted, ts.ScriptTarget.Latest, true)
    : getSourceFile(file, ...rest);
const program = ts.createProgram([...config.fileNames, PLANTED], config.options, host);

const found = scan(program, product);
const filesWith = (what: string) =>
  [...new Set(found.filter((f) => f.what === what).map((f) => f.file))].sort();

test('no stored name is put into a text', () => {
  expect([...filesWith('template'), ...filesWith('joined')]).toEqual([]);
});

test('no category is described with a plain name', () => {
  expect(filesWith('described')).toEqual(Object.keys(SHOWN).sort());
});

test('a transaction is never described as always having a category', () => {
  expect(filesWith('category never missing')).toEqual([]);
});

test('the stored name is read as text only where it is matched', () => {
  expect(filesWith('storedName')).toEqual(Object.keys(MAY_MATCH).sort());
  expect(filesWith('asStoredName')).toEqual(Object.keys(MAY_CAST).sort());
});

test('MUST-FIND: every shape, planted', () => {
  const what = scan(program, (file) => file.endsWith('/planted.ts')).map((f) => f.what);
  expect(what.sort()).toEqual(
    [
      ...['template', 'template', 'joined', 'joined', 'storedName', 'asStoredName'],
      ...['asStoredName', 'described', 'described', 'category never missing'],
    ].sort()
  );
});

test('the compiler itself refuses the rest', () => {
  // tsc checks this file: without an error on the next line, the build fails.
  const name = {} as import('@/lib/categories/categoryName').StoredCategoryName;
  // @ts-expect-error - a stored name is not text
  const text: string = name;
  // @ts-expect-error - and React does not render it
  const node: import('react').ReactNode = name;
  expect([text, node]).toHaveLength(2);
});
