/**
 * @jest-environment node
 *
 * docs/email-templates/ is the source of truth for Supabase's emails (Niki pastes
 * them into the dashboard). Rendered on 2026-12-03 through the real local
 * Supabase Auth for bg, en and no language, all six correct. This test keeps the
 * files honest between pastes:
 *   - each body and subject chooses on the metadata key the app writes;
 *   - each has its three branches (bg, en, and both when no language is stored);
 *   - every branch carries the link;
 *   - no English is left in the Bulgarian branch, no Cyrillic in the English one;
 *   - every subject fits the dashboard's 255-character limit.
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
import { EMAIL_LOCALE_KEY } from '@/lib/auth/emailLocale';

const DIR = path.resolve(__dirname, '../../../../docs/email-templates');
const read = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
const TEMPLATES = ['confirm-signup', 'reset-password'];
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

  test('three branches, each with the link', () => {
    for (const part of [bg, en, both]) {
      expect(part.trim().length).toBeGreaterThan(50);
      expect(part).toContain('{{ .ConfirmationURL }}');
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

test('the README names both templates and their dashboard fields', () => {
  const readme = read('README.md');
  for (const name of TEMPLATES) {
    expect(readme).toContain(`${name}.subject.txt`);
    expect(readme).toContain(`${name}.html`);
  }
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
