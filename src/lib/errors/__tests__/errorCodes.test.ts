/**
 * @jest-environment node
 *
 * The contract between the routes and the screens (Phase B, PR 3):
 *   - every code has its message in BOTH languages, or is null on purpose;
 *   - in the routes behind a screen that shows errors, EVERY error body carries
 *     a code (a body without one still shows the generic text, so nothing breaks
 *     loudly: the person just stops learning why).
 */
export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
import en from '../../../../messages/en.json';
import bg from '../../../../messages/bg.json';
import { ERROR_MESSAGE_KEYS, errorBody, flatErrorBody, isErrorCode } from '../errorCodes';

const lookup = (messages: unknown, key: string): unknown =>
  key
    .split('.')
    .reduce<unknown>((m, k) => (m as Record<string, unknown> | undefined)?.[k], messages);

describe('every code has its message', () => {
  const withText = Object.entries(ERROR_MESSAGE_KEYS).filter(([, key]) => key !== null);

  test('CONTROL: there are codes with a message, and codes without one', () => {
    expect(withText.length).toBeGreaterThan(20);
    expect(withText.length).toBeLessThan(Object.keys(ERROR_MESSAGE_KEYS).length);
  });

  test.each(withText)('%s -> %s, in en and bg', (_code, key) => {
    const [e, b] = [lookup(en, key as string), lookup(bg, key as string)];
    expect(typeof e).toBe('string');
    expect(typeof b).toBe('string');
    expect(b).not.toBe(e);
    // useErrorText passes no values, so a placeholder would reach the screen.
    expect(`${e}${b}`).not.toMatch(/[{}]/);
  });

  test('no message in the "errors" namespace is left without a code that shows it', () => {
    const used = new Set<unknown>(Object.values(ERROR_MESSAGE_KEYS));
    const unused = Object.keys(en.errors).filter((k) => !used.has(`errors.${k}`));
    expect(unused).toEqual(['generic']); // the hook's own fallback
  });
});

test('isErrorCode accepts only listed codes, not inherited names', () => {
  expect(isErrorCode('CATEGORY_NAME_TAKEN')).toBe(true);
  for (const x of ['toString', 'constructor', 'NOPE', '', undefined, null, 42]) {
    expect(isErrorCode(x)).toBe(false);
  }
});

test('both body shapes carry the code and any extras', () => {
  expect(errorBody('GOAL_NOT_FOUND', 'Not found', { problem: 'x' })).toEqual({
    error: { message: 'Not found', code: 'GOAL_NOT_FOUND', problem: 'x' },
  });
  expect(flatErrorBody('CATEGORY_NOT_FOUND', 'Category not found', { a: 1 })).toEqual({
    error: 'Category not found',
    code: 'CATEGORY_NOT_FOUND',
    a: 1,
  });
});

/** Error bodies written by hand, with no code: `{ error: 'x' }` or `{ error: { message } }`. */
function bodiesWithoutCode(source: string): string[] {
  const out: string[] = [];
  const open = /(?:NextResponse\.json\(|\?\?|[?:]|return)\s*\{/g;
  for (let m = open.exec(source); m; m = open.exec(source)) {
    const start = m.index + m[0].length - 1;
    let depth = 0;
    let end = start;
    do {
      if (source[end] === '{') depth += 1;
      if (source[end] === '}') depth -= 1;
      end += 1;
    } while (depth > 0 && end < source.length);
    const body = source.slice(start, end);
    // A route's own success bodies and Supabase's `{ data, error }` do not start with `error:`.
    if (/^\{\s*(?:success: false,\s*)?error: ?['"`{]/.test(body) && !/\bcode:/.test(body)) {
      out.push(body.replace(/\s+/g, ' ').slice(0, 80));
    }
  }
  return out;
}

describe('the routes behind the screens that show errors', () => {
  const API = path.resolve(__dirname, '../../../app/api');
  const ROUTES = [
    'categories',
    'categories/[id]',
    'transactions',
    'transactions/[id]',
    'budgets',
    'goals',
    'goals/[id]',
    'goals/[id]/contribute',
    'wishlist',
    'values',
    'values/[id]',
    'invitations/accept',
    'push/test',
    'user/profile-picture',
  ];

  test.each(ROUTES)('%s: no error body without a code', (route) => {
    const source = fs.readFileSync(path.join(API, route, 'route.ts'), 'utf8');
    expect(source).toMatch(/errorBody\(|flatErrorBody\(|code: '/); // it does answer with codes
    expect(bodiesWithoutCode(source)).toEqual([]);
  });

  test('MUST-FIND: the shapes these routes used before', () => {
    const before = `
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      return NextResponse.json(
        {
          error: \`Category "\${category.name}" is for another type\`,
        },
        { status: 400 }
      );
      return NextResponse.json({ error: { message: error.message } }, { status: 400 });
      nameFailure(parsed.error) ?? { error: { message: 'A value name is required' } },
      return problem ? { error: { message: nameApiMessage('Value', problem, 50), problem } } : null;
      return NextResponse.json({ success: false, error: 'Rate limit exceeded' });`;
    expect(bodiesWithoutCode(before)).toHaveLength(6);
  });

  test('MUST-NOT-FIND: coded bodies and successes', () => {
    const fine = `
      return NextResponse.json(flatErrorBody('UNAUTHORIZED', 'Unauthorized'), { status: 401 });
      return NextResponse.json({ error: { code: 'INVALID_URL', message: 'x' } }, { status: 400 });
      return NextResponse.json({ data: value }, { status: 201 });`;
    expect(bodiesWithoutCode(fine)).toEqual([]);
  });
});
