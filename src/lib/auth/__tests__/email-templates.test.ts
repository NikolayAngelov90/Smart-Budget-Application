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
 *   - no English is left in the Bulgarian branch, no Cyrillic in the English one.
 */

export {};

const fs = jest.requireActual('fs') as typeof import('fs');
const path = jest.requireActual('path') as typeof import('path');
import { EMAIL_LOCALE_KEY } from '@/lib/auth/emailLocale';

const DIR = path.resolve(__dirname, '../../../../docs/email-templates');
const read = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
const TEMPLATES = ['confirm-signup', 'reset-password'];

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
    expect(subject).toContain(`(printf "%v" .Data.${EMAIL_LOCALE_KEY}) "bg"`);
    expect(subject).toContain(`(printf "%v" .Data.${EMAIL_LOCALE_KEY}) "en"`);
  });

  test('three branches, each with the link', () => {
    for (const part of [bg, en, both]) {
      expect(part.trim().length).toBeGreaterThan(50);
      expect(part).toContain('{{ .ConfirmationURL }}');
    }
  });

  test('no English in the Bulgarian branch, no Cyrillic in the English one', () => {
    expect(LATIN_WORDS(bg)).toEqual([]);
    expect(visible(en)).not.toMatch(/[\u0400-\u04FF]/);
  });

  test('with no language stored, both languages, Bulgarian first', () => {
    expect(both).toContain(bg.trim());
    expect(both).toContain(en.trim());
    expect(both.indexOf(bg.trim())).toBeLessThan(both.indexOf(en.trim()));
  });

  test('the subject: Bulgarian, English, and both', () => {
    const [bgSubject, enSubject, bothSubject] = subject
      .split(/\{\{[^}]*\}\}/)
      .filter((s) => s.trim());
    expect([bgSubject, enSubject, bothSubject].every(Boolean)).toBe(true);
    expect(LATIN_WORDS(bgSubject ?? '')).toEqual([]);
    expect(enSubject).not.toMatch(/[\u0400-\u04FF]/);
    expect(bothSubject).toBe(`${bgSubject} / ${enSubject}`);
  });
});

test('the README names both templates and their dashboard fields', () => {
  const readme = read('README.md');
  for (const name of TEMPLATES) {
    expect(readme).toContain(`${name}.subject.txt`);
    expect(readme).toContain(`${name}.html`);
  }
});
