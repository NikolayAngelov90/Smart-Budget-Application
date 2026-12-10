/**
 * @jest-environment node
 *
 * docs/email-templates/ is the source of truth for Supabase's emails (Niki pastes
 * them into the dashboard). Rendered on 2026-12-03 through the real local
 * Supabase Auth for bg, en and no language, all six correct. This test keeps the
 * files honest between pastes:
 *   - each body and subject chooses on the metadata key the app writes;
 *   - each has its three branches (bg, en, and both when no language is stored);
 *   - every branch carries the link (the security notification has none, and must not);
 *   - no English is left in the Bulgarian branch, no Cyrillic in the English one;
 *   - every subject fits the dashboard's 255-character limit;
 *   - the README's paste steps name a tool that shows the SOURCE of a template.
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
import { EMAIL_LOCALE_KEY } from '@/lib/auth/emailLocale';

const DIR = path.resolve(__dirname, '../../../../docs/email-templates');
const read = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
const TEMPLATES = ['confirm-signup', 'reset-password', 'password-changed'];
/** Templates that carry a link. A security notification (password changed) has none:
 * Supabase gives it no {{ .ConfirmationURL }}, so a link there would render empty. */
const WITH_LINK = ['confirm-signup', 'reset-password'];
const CYRILLIC = /[\u0400-\u04FF]/;

/** The text a reader sees: tags and template actions removed. */
const visible = (s: string) => s.replace(/\{\{[\s\S]*?\}\}/g, ' ').replace(/<[^>]+>/g, ' ');
const LATIN_WORDS = (s: string) =>
  (visible(s).match(/[A-Za-z]{2,}/g) ?? []).filter((w) => !['Smart', 'Budget'].includes(w));

describe.each(TEMPLATES)('%s', (name) => {
  const body = read(`${name}.html`);
  const subject = read(`${name}.subject.txt`).trim();
  const branch = (marker: string, next: string) =>
    body.split(`{{/* ${marker} */}}`)[1]?.split(next)[0] ?? '';
  const bg = branch('bg', '{{ else if');
  const en = branch('en', '{{ else }}');
  const both = branch('both: no language stored', '{{ end }}');

  test('it chooses on the metadata key the app writes', () => {
    expect(body).toContain(`{{ $l := printf "%v" .Data.${EMAIL_LOCALE_KEY} }}`);
    // The subject may bind it once ({{$l := ...}}, which saves characters) or
    // read it inline; either way it reads the key the app writes, and compares
    // it with "bg" and with "en".
    expect(subject).toContain(`printf "%v" .Data.${EMAIL_LOCALE_KEY}`);
    expect(subject).toMatch(/\{\{\s*if eq [^}]*"bg"/);
    expect(subject).toMatch(/\{\{\s*else if eq [^}]*"en"/);
  });

  test('three branches, each with the link where the template has one', () => {
    for (const part of [bg, en, both]) {
      expect(part.trim().length).toBeGreaterThan(50);
      if (WITH_LINK.includes(name)) expect(part).toContain('{{ .ConfirmationURL }}');
      else expect(part).not.toContain('.ConfirmationURL');
    }
  });

  test('no English in the Bulgarian branch, no Cyrillic in the English one', () => {
    expect(LATIN_WORDS(bg)).toEqual([]);
    expect(visible(en)).not.toMatch(CYRILLIC);
  });

  test('with no language stored, both languages, Bulgarian first', () => {
    expect(both).toContain(bg.trim());
    expect(both).toContain(en.trim());
    expect(both.indexOf(bg.trim())).toBeLessThan(both.indexOf(en.trim()));
  });

  test('the subject: Bulgarian, English, and a bilingual fallback with Bulgarian first', () => {
    const [bgSubject = '', enSubject = '', bothSubject = ''] = subject
      .split(/\{\{[^}]*\}\}/)
      .filter((s) => s.trim());
    expect([bgSubject, enSubject, bothSubject].every(Boolean)).toBe(true);
    expect(LATIN_WORDS(bgSubject)).toEqual([]);
    expect(enSubject).not.toMatch(CYRILLIC);
    // The fallback may be shorter than "bg / en" (the 255-character limit), but
    // it must still be readable in both languages, Bulgarian first.
    const firstCyrillic = bothSubject.search(CYRILLIC);
    const firstEnglishWord = LATIN_WORDS(bothSubject)[0] ?? '';
    expect(firstCyrillic).toBeGreaterThanOrEqual(0);
    expect(firstEnglishWord).not.toBe('');
    expect(firstCyrillic).toBeLessThan(bothSubject.indexOf(` ${firstEnglishWord}`));
  });
});

// =============================================================================
// THE PASTE STEPS NAME THE TOOL THAT SHOWS THE SOURCE.
//
// 2026-12-04 to 2026-12-10: the dashboard held a RENDERED copy of these
// templates, with no tags, so every reset email arrived with no link. The steps
// said "replace everything with the content of confirm-signup.html", and an
// .html file opens in a browser. The steps must name a tool that shows the
// source, and must ask for a look at the tags before Save.
// =============================================================================

/** What is wrong with the README's paste steps (empty = nothing). */
function pasteStepProblems(readme: string): string[] {
  const steps = readme.split(/^## Steps for Niki/m)[1]?.split(/^## /m)[0];
  if (!steps) return ['no "Steps for Niki" section'];
  const problems: string[] = [];
  if (!/Open with[^\n]*Notepad/.test(steps)) problems.push('does not say: Open with Notepad');
  // Windows PowerShell 5.1 reads UTF-8 as ANSI without -Encoding, and garbles Bulgarian.
  const clipboard = steps.split('\n').filter((l) => l.includes('| Set-Clipboard'));
  if (clipboard.length === 0) problems.push('no Set-Clipboard command');
  if (clipboard.some((l) => !/Get-Content -Raw -Encoding UTF8 /.test(l)))
    problems.push('a Set-Clipboard command without -Raw -Encoding UTF8');
  const check = steps.search(/Before Save, check that the tags are visible/);
  const save = steps.search(/^\*\*\d+\. Save/m);
  if (check < 0) problems.push('no check that the tags are visible');
  else if (save < check) problems.push('the tag check does not come before Save');
  for (const name of TEMPLATES)
    for (const file of [`${name}.subject.txt`, `${name}.html`])
      if (!steps.includes(`\`${file}\``)) problems.push(`does not name ${file}`);
  return problems;
}

describe("the README's paste steps", () => {
  const readme = read('README.md');

  test('name the source tools, the tag check before Save, and every file', () => {
    expect(pasteStepProblems(readme)).toEqual([]);
  });

  test('MUST-FIND: the steps that caused the incident', () => {
    const old = [
      '## Steps for Niki (Supabase dashboard)',
      '- **Subject**: paste the whole content of `confirm-signup.subject.txt` (one line).',
      '- **Message body**: replace everything with the content of `confirm-signup.html`.',
      '- **Save**.',
    ].join('\n');
    expect(pasteStepProblems(old)).toEqual(
      expect.arrayContaining([
        'does not say: Open with Notepad',
        'no Set-Clipboard command',
        'no check that the tags are visible',
      ])
    );
  });

  test('MUST-FIND: a clipboard command that garbles the Bulgarian', () => {
    expect(
      pasteStepProblems(readme.replace('Get-Content -Raw -Encoding UTF8', 'Get-Content -Raw'))
    ).toEqual(['a Set-Clipboard command without -Raw -Encoding UTF8']);
  });
});

// =============================================================================
// A COMPLETE DOCUMENT, AND A LINK THAT SURVIVES A SANITISER (2026-12-04).
//
// Written during the no-link incident, for a cause that turned out to be wrong
// (the real one: a rendered copy had been pasted, see the README). It was not
// the fix, but it is good practice for email HTML, so it stays.
// Every template is a full HTML document whose first character is
// markup, styled inline only (no <style> block), and every link appears twice:
// as an href, and as the raw address in visible text, so even a sanitiser that
// strips anchors leaves a usable address.
// =============================================================================
const LINK_ACTION = '{{ .ConfirmationURL }}';

/** What is wrong with a template as a document (empty = nothing). */
function documentProblems(html: string): string[] {
  const problems: string[] = [];
  const t = html.trim();
  if (!/^<!DOCTYPE html>/i.test(t)) problems.push('does not start with <!DOCTYPE html>');
  if (!/<html[\s>]/i.test(t) || !/<\/html>$/i.test(t)) problems.push('no <html> ... </html>');
  if (!/<head>[\s\S]*<meta charset="utf-8"[\s\S]*<\/head>/i.test(t))
    problems.push('no <head> with <meta charset="utf-8">');
  const body = t.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (!body) problems.push('no <body> ... </body>');
  else if (!body[1]!.includes('{{ $l := printf'))
    problems.push('the language binding is not inside <body>');
  if (/<style[\s>]/i.test(t)) problems.push('has a <style> block (inline styles only)');
  return problems;
}

/** What is wrong with a branch's link (empty = nothing). */
function linkProblems(part: string): string[] {
  const problems: string[] = [];
  if (!part.includes(`href="${LINK_ACTION}"`)) problems.push('no href to the link');
  // Text a reader sees: tags (and so the href inside them) removed, actions kept.
  if (!part.replace(/<[^>]+>/g, ' ').includes(LINK_ACTION))
    problems.push('the address is not visible text');
  return problems;
}

describe.each(TEMPLATES)('%s as an email document', (name) => {
  const html = read(`${name}.html`);
  const branch = (marker: string, next: string) =>
    html.split(`{{/* ${marker} */}}`)[1]?.split(next)[0] ?? '';

  test('a complete HTML document, starting with markup, inline styles only', () => {
    expect(documentProblems(html)).toEqual([]);
  });

  test('each branch: the link as an href AND as visible text (none in a notification)', () => {
    for (const part of [
      branch('bg', '{{ else if'),
      branch('en', '{{ else }}'),
      branch('both: no language stored', '{{ end }}'),
    ]) {
      if (WITH_LINK.includes(name)) expect(linkProblems(part)).toEqual([]);
      else expect(part).not.toContain('.ConfirmationURL');
    }
  });
});

describe('the document and link checks, against fixtures', () => {
  const good = `<!DOCTYPE html>
<html><head><meta charset="utf-8" /></head>
<body>{{ $l := printf "%v" .Data.locale }}<p>x</p></body></html>`;

  test('CONTROL: a complete document passes', () => {
    expect(documentProblems(good)).toEqual([]);
  });
  test('MUST-FIND: a template that starts with a template action and bare fragments', () => {
    expect(documentProblems('{{ $l := printf "%v" .Data.locale }}\n<h2>x</h2><p>y</p>')).toContain(
      'does not start with <!DOCTYPE html>'
    );
  });
  test('MUST-FIND: the language binding before <body>', () => {
    const bindingOutside = good
      .replace('<body>{{ $l := printf "%v" .Data.locale }}', '<body>')
      .replace('<!DOCTYPE html>', '<!DOCTYPE html>{{ $l := printf "%v" .Data.locale }}');
    expect(documentProblems(bindingOutside)).toContain('the language binding is not inside <body>');
  });
  test('MUST-FIND: a <style> block', () => {
    expect(
      documentProblems(good.replace('</head>', '<style>p{color:red}</style></head>'))
    ).toContain('has a <style> block (inline styles only)');
  });
  test('MUST-FIND: no charset', () => {
    expect(documentProblems(good.replace('<meta charset="utf-8" />', ''))).toContain(
      'no <head> with <meta charset="utf-8">'
    );
  });
  test('MUST-FIND: a link only as an href (a stripped anchor leaves nothing)', () => {
    expect(linkProblems(`<a href="${LINK_ACTION}">Set a new password</a>`)).toEqual([
      'the address is not visible text',
    ]);
  });
  test('MUST-FIND: a link only as text (nothing to click)', () => {
    expect(linkProblems(`<p>${LINK_ACTION}</p>`)).toEqual(['no href to the link']);
  });
});

// =============================================================================
// THE DASHBOARD'S SUBJECT LIMIT: 255 CHARACTERS.
//
// On 2026-12-04 the dashboard rejected the Confirm signup subject ("Too big:
// expected string to have <=255 characters"; it was 284). The local Supabase
// stack that rendered all six emails correctly does NOT enforce that limit, so
// the proof could not see it: the proof environment is not the production
// validator. This test is.
//
// Counted the way the dashboard counts, as JavaScript string length, NOT bytes
// (the Bulgarian subjects are about 1.2 bytes per character), after removing the
// trailing newline an editor adds to the file, which is not part of the line
// that gets pasted.
// =============================================================================
const SUBJECT_LIMIT = 255;
const subjectLength = (fileText: string) => fileText.replace(/\r?\n$/, '').length;

describe('every subject fits the dashboard limit', () => {
  const subjectFiles = fs.readdirSync(DIR).filter((f) => f.endsWith('.subject.txt'));

  test('the subject files are found (a test over no files would pass)', () => {
    expect(subjectFiles.sort()).toEqual(TEMPLATES.map((t) => `${t}.subject.txt`).sort());
  });

  test.each(subjectFiles)('%s is at most 255 characters', (file) => {
    expect(subjectLength(read(file))).toBeLessThanOrEqual(SUBJECT_LIMIT);
  });

  describe('the counter, against fixtures', () => {
    test('MUST-FIND: a 256-character subject fails', () => {
      expect(subjectLength('я'.repeat(256))).toBeGreaterThan(SUBJECT_LIMIT);
    });
    test('255 characters pass, with the trailing newline not counted', () => {
      expect(subjectLength(`${'я'.repeat(255)}\n`)).toBe(SUBJECT_LIMIT);
      expect(subjectLength(`${'я'.repeat(255)}\r\n`)).toBe(SUBJECT_LIMIT);
    });
    test('characters, not bytes: 200 Cyrillic letters are 400 bytes and pass', () => {
      const text = 'я'.repeat(200);
      expect(Buffer.byteLength(text, 'utf8')).toBe(400);
      expect(subjectLength(text)).toBeLessThanOrEqual(SUBJECT_LIMIT);
    });
  });
});
