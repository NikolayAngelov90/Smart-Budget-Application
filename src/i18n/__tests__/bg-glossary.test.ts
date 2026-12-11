/**
 * @jest-environment node
 *
 * THE GLOSSARY, ENFORCED (docs/bg-glossary-and-style.md, decided by Niki on
 * 2026-11-27). The forms he rejected must not appear in messages/bg.json.
 *
 * It was decided and then sat untracked for two weeks with nothing checking it,
 * so a new text used „споделена“ on 2026-12-10. A decision nobody enforces is
 * only a memory.
 *
 * One list, by KEY, never by word. ALLOWED: the form is right there, because it
 * means something else. With why. Nothing else is excused: the second list, of older
 * texts that waited for Phase C's first batch, was emptied on 2026-12-11 and removed.
 */
import bg from '../../../messages/bg.json';

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');

/** The rejected forms. The names are the first column of the table in the glossary. */
const RULES: Record<string, { pattern: RegExp; instead: string }> = {
  // The verb (прегледайте, прегледате) is a different word and stays.
  прегледи: { pattern: /преглед(?!ай|ат)/i, instead: 'анализ' },
  прозрение: { pattern: /прозрени/i, instead: 'анализ' },
  споделен: { pattern: /споделен/i, instead: 'общ' },
  артикул: { pattern: /артикул/i, instead: 'желание' },
  баланс: { pattern: /баланс/i, instead: 'салдо' },
  символ: { pattern: /символ/i, instead: 'знак' },
  максимум: { pattern: /максимум|макс\./i, instead: 'най-много' },
  // Both stood for the digest. Where a text really means a summary, allow its key below.
  резюме: { pattern: /резюме/i, instead: 'обзор' },
  дайджест: { pattern: /дайджест/i, instead: 'обзор' },
  '…': { pattern: /…/, instead: '...' },
  // '' is how ICU writes one straight quote, so both spellings are covered.
  'прави кавички': { pattern: /"|'[^']*\{\w+\}[^']*'/, instead: '„…“' },
};

/** The form is correct here: it means something else. */
const ALLOWED: Record<string, Record<string, string>> = {
  прегледи: {
    'dashboard.subtitle': 'a financial overview',
    'profile.previewFailed': 'the preview of a picture',
    'heatmap.viewAsTable': 'a way to view the heatmap',
    'heatmap.viewAsGrid': 'a way to view the heatmap',
    'analytics.views': 'how many times something was viewed',
  },
};

type Messages = { [key: string]: string | Messages };

const flatten = (messages: Messages, prefix = ''): Array<[string, string]> =>
  Object.entries(messages).flatMap(([k, v]) =>
    typeof v === 'string' ? [[prefix + k, v] as [string, string]] : flatten(v, `${prefix}${k}.`)
  );

/** "key: rejected form -> the form to use", for every text that is not on a list. */
function rejected(messages: Messages): string[] {
  return flatten(messages).flatMap(([key, text]) =>
    Object.entries(RULES)
      .filter(([, { pattern }]) => pattern.test(text))
      .filter(([rule]) => !ALLOWED[rule]?.[key])
      .map(([rule, { instead }]) => `${key}: „${rule}“ -> „${instead}“`)
  );
}

test('no rejected form in messages/bg.json', () => {
  expect(rejected(bg)).toEqual([]);
});

test('every allowed key still needs it', () => {
  const texts = new Map(flatten(bg));
  const stale = Object.entries(ALLOWED)
    .flatMap(([rule, keys]) => Object.keys(keys).map((k) => [rule, k]))
    .filter(([rule, key]) => !RULES[rule!]!.pattern.test(texts.get(key!) ?? ''))
    .map(([rule, key]) => `${key} (${rule})`);
  expect(stale).toEqual([]);
});

test('the glossary in docs/ lists exactly the forms checked here', () => {
  const doc = fs.readFileSync(
    path.resolve(__dirname, '../../../docs/bg-glossary-and-style.md'),
    'utf8'
  );
  const table = doc.split('<!-- rejected-forms -->')[1] ?? '';
  const rows = [...table.matchAll(/^\| „(.+?)“ \| „(.+?)“ \|/gm)];
  expect(rows.map((r) => [r[1], r[2]])).toEqual(
    Object.entries(RULES).map(([rule, { instead }]) => [rule, instead])
  );
});

describe('MUST-FIND: a planted rejected form', () => {
  test.each([
    ['прегледи', 'Няма нови Прегледи'],
    ['прозрение', 'Ново прозрение'],
    ['споделен', 'Създайте споделена категория'],
    ['артикул', 'Добавете артикула'],
    ['баланс', 'Месечен баланс'],
    ['символ', 'До 100 символа'],
    ['максимум', 'Сума (макс. 2 знака)'],
    ['резюме', 'Седмичното ви резюме е готово'],
    ['дайджест', 'Седмичен Дайджест'],
    ['…', 'Зареждане…'],
    ['прави кавички', "Категория ''{name}'' е създадена"],
    ['прави кавички', 'Бутонът "Запази"'],
  ])('%s', (rule, text) => {
    expect(rejected({ planted: { key: text } })).toEqual([
      `planted.key: „${rule}“ -> „${RULES[rule]!.instead}“`,
    ]);
  });

  test('a listed key is excused only for its own rule', () => {
    expect(rejected({ dashboard: { subtitle: 'Финансов преглед' } })).toEqual([]);
    expect(rejected({ dashboard: { subtitle: 'Вашият баланс' } })).toHaveLength(1);
  });
});

test('MUST-NOT-FIND: the right forms, and words that only look similar', () => {
  expect(
    rejected({
      a: 'Обща категория „{name}“',
      b: 'Прегледайте транзакцията. Искате ли да я прегледате?',
      c: 'Най-много {max} знака...',
      d: "Позволени знаци: & - ' . , ( )",
      e: 'Сподели с домакинството',
      f: 'Седмичен обзор. Обобщение на разходите',
    })
  ).toEqual([]);
});
