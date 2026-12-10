# Supabase email templates (bilingual)

**The source of truth for the emails Supabase Auth sends.** Nothing in the repo can
apply them: Niki pastes them into the dashboard. Change them HERE first, then paste.

All three are live on Supabase's default email service. Confirm signup and Reset
password were pasted again from source on 2026-12-10, after the incident described
at the end of this file, and Password changed was pasted the same day.

**Copy the SOURCE of a template, never the page a browser shows.** A browser shows
the rendered email, and copying that drops every tag, the link included. The steps
below name the tools that show the source.

## Which emails this app sends

| Supabase template | Sent when | Used by this app? |
|---|---|---|
| **Confirm signup** | someone signs up with email and password | **yes** (`signUp`, sign-up page) |
| **Reset password** | someone asks for a new password | **yes** (`resetPasswordForEmail`, forgot-password page) |
| Magic link | passwordless sign-in | no: the app never calls `signInWithOtp` |
| Change email address | an email change | no: the app never changes the email |
| Invite user | Supabase's own invitations | no: household invitations are the app's own (in-app link and push) |
| Reauthentication | a sensitive operation needs a code | no |
| **Password changed** (security notification) | after any password change (the reset-password page) | **yes**: enabled in the dashboard (Niki, 2026-12-04). It has no link: Supabase gives notifications no `{{ .ConfirmationURL }}`, so it points to „Забравена парола?“ on the sign-in page instead |

Google sign-in sends no Supabase email.

## How the language is chosen

The templates read `{{ .Data.locale }}`, the user's auth metadata
(`src/lib/auth/emailLocale.ts` keeps it equal to the app language):

- **sign-up** stores the language the sign-up page was in;
- **Google sign-in** stores the language cookie the first time (a Google account has none);
- **a language change** in Settings updates it.

`bg` gives Bulgarian, `en` English. **No language stored** (the accounts created
before this change, until they sign in again or change their language) gives
**both**, Bulgarian first, so nobody gets an email they cannot read.

The test `src/lib/auth/__tests__/email-templates.test.ts` checks that each template
has all three branches, a working link in each, and no English left in the
Bulgarian one.

## How the HTML is built, and why

Every template is:

- **a complete HTML document** (`<!DOCTYPE html>`, `<head>` with
  `<meta charset="utf-8">`, `<body>`), whose first character is markup. The
  language binding (`{{ $l := … }}`) sits inside `<body>`;
- **styled inline only** (no `<style>` block), with a simple table for the button;
- **the link twice**: a button (`<a href="{{ .ConfirmationURL }}">`) and, under
  it, the raw address as visible text („Ако бутонът не работи, копирайте този
  адрес в браузъра си:“ / "If the button doesn't work, copy this address into your
  browser:"). A mail client that strips links still shows a usable address.

This shape was introduced during the 2026-12-04 incident, for a cause that turned
out to be wrong. It was not the fix. It stays because it is good practice for email
HTML, and abv.bg, the inbox we test with, renders it correctly.

`email-templates.test.ts` fails a template that is not a complete document, has a
`<style>` block, or lacks the link as an href or as visible text.

## The subject limit: 255 characters

The dashboard rejects a subject longer than **255 characters** ("Too big: expected
string to have <=255 characters"). It counts characters, not bytes, and the
template code inside `{{ }}` counts too. The same test fails any
`*.subject.txt` over 255, so a subject that is too long fails CI before anyone
pastes it. **The local Supabase stack does not enforce this limit**: on
2026-12-04 a subject rendered correctly there and the dashboard rejected it.

To stay well under it, aim for **240 or less**:

- the subject binds the language once (`{{$l := printf "%v" .Data.locale}}`)
  instead of repeating `printf` in every branch;
- a subject's no-language fallback may be shorter than "Bulgarian / English", as
  long as it has both languages, Bulgarian first. Confirm signup's is
  **„Smart Budget: потвърдете имейла си / confirm your email“** (Niki, 2026-12-04).

| File | Characters |
|---|---|
| `confirm-signup.subject.txt` | 228 |
| `reset-password.subject.txt` | 229 |
| `password-changed.subject.txt` | 226 |

## Steps for Niki (Supabase dashboard)

**1. Copy the source**, one file at a time, in one of these two ways:

- **Notepad:** right-click the file → **Open with** → **Notepad**, then Ctrl+A, Ctrl+C.
  Do not double-click an `.html` file: it opens in a browser.
- **PowerShell**, from this folder (change the file name each time):

  ```powershell
  Get-Content -Raw -Encoding UTF8 reset-password.html | Set-Clipboard
  ```

  Keep `-Encoding UTF8`. Without it, Windows PowerShell 5.1 garbles the Bulgarian.

**2. Paste it.** Open the project → **Authentication** → **Emails** → **Templates**:

| Template | Subject | Message body (the source view; replace everything) |
|---|---|---|
| **Confirm signup** | `confirm-signup.subject.txt` | `confirm-signup.html` |
| **Reset password** | `reset-password.subject.txt` | `reset-password.html` |
| **Password changed** (security notifications, same page; leave it enabled) | `password-changed.subject.txt` | `password-changed.html` |

**3. Before Save, check that the tags are visible.** The message body must start with
`<!DOCTYPE html>` and contain `<a href="{{ .ConfirmationURL }}"` (Password changed has
no link, so look for `<h2` there). If you see plain sentences with no `<` and `>`, it
is a rendered copy: do not save it, go back to step 1.

**4. Save, then tell Claude.** Claude sends ONE real password-reset email to the QA
account, which changes nothing unless the link is used. You check that it arrived in
the right language, with the button, the visible address and a link.

## Incident, 2026-12-04 to 2026-12-10: reset emails with no link

**What happened.** The templates saved in the dashboard were a rendered copy, without
any tags. Every password-reset email sent in that time had no link to click.

**Impact.** 0 sign-ups and 0 confirmation emails. Two accounts asked for a reset, both
ours (measured in production on 2026-12-10).

**Cause.** Ours. The steps said "replace everything with the content of
`confirm-signup.html`" and did not say how to open it. An `.html` file opens in a
browser, and the copy was taken from there. Supabase's default email service does not
strip templates, and abv.bg does not either.

| When (UTC) | What |
|---|---|
| 4 Dec, 11:58 to 13:06 | The bilingual templates are pasted for the first time, as a rendered copy. |
| 4 Dec, 13:06 | The first QA reset arrives as one paragraph, with no link. We blame the receiver and rebuild the templates as complete documents. |
| 4 Dec, afternoon | The rebuilt email, sent straight to abv.bg without Supabase, renders correctly. That clears the receiver, so we blame Supabase's default service and go back to its English templates, pasted the same way. |
| 4 Dec, 15:02 | The second QA reset, on the English templates, has no link either. |
| 10 Dec, morning | The full source of the email (`.eml`) shows that the tags are missing. We first read that as proof that Supabase removes them. |
| 10 Dec, morning | The line breaks settle it. The body matches, character for character, what Chrome copies from the opened `.html` file. It does not match the source with its tags removed. |
| 10 Dec | Niki looks at the saved template: no tags. Cause confirmed. He pastes the bilingual templates again, from Notepad. |
| 10 Dec, 10:17 | The next QA reset has both languages, the button, the visible address, and a link to `…supabase.co/auth/v1/verify`. Fixed, still on the default service. |

**Not checked:** that the reset page accepts the link (nobody has clicked one since the
fix), and a real Password changed email (none has been sent since its paste).

**Lessons, for both of us.**

- An instruction to copy a file must name the tool that shows its source.
- Three times we named a cause (the receiver, then Supabase as "most likely", then
  Supabase as "decided") before anyone looked at what was saved. Check the input first:
  here it took ten seconds.

**Not needed: our own `token_hash` link.** We considered replacing Supabase's link with
one to our own site, plus a new route to accept it, in case something was removing links
to `supabase.co`. Nothing was, so there is nothing for it to fix.

**Still on the board: custom SMTP**, only because the default service sends about 2
emails an hour and from a Supabase address (`deferred-work.md`). The templates do not
depend on it.
