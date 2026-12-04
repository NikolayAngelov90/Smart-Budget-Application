# Supabase email templates (bilingual)

> **NOT for the default Supabase email service: requires custom SMTP.**
> Do not paste these into the dashboard while the project sends through Supabase's
> built-in email service. Since 2026-12-04 the dashboard runs Supabase's **default
> English templates** again (Niki's decision). These files stay ready for the day
> the project has custom SMTP (board item: "custom SMTP", in
> `_bmad-output/implementation-artifacts/deferred-work.md`).

## What happened on 2026-12-04

The bilingual templates were pasted, and the first real password reset reached
abv.bg as one run-on paragraph **with no link**: our headings, paragraphs and
link were gone, while Supabase's own footer ("powered by Supabase", "Opt out")
rendered with working links. The saved source holds the headers only, not the
body: one part, `text/html; charset=UTF-8`, quoted-printable, sent through
Supabase's default service (Postmark). The same templates rendered with the link
intact through the local Supabase Auth.

**Most likely cause, NOT proven:** Supabase's default email service. Its changelog
of 3 June 2026 ("Changes to Email Template Customisation on Free Tier") describes
phishing through customised templates, automated detection and blocklists against
"suspicious template content", and no customisation at all for new free
projects. This project predates that, so the paste was accepted, but our markup
and link were stripped and their footer kept, which fits. Supabase's docs also
call the default service best-effort, not for production, and limited to about 2
emails an hour.

**Narrowed the same day: the receiving side is ruled out.** The hardened reset
email (complete document, inline styles, button plus the visible address) was sent
straight to the same abv.bg inbox, NOT through Supabase. abv.bg rendered it
properly: both headings, the green buttons, the visible address under each, the
divider, separate paragraphs, both languages (Niki's screenshot, 2026-12-04). So
the stripping happens on the default Supabase email service's side. That is still
inferred (nobody has observed it inside Supabase), but it is now narrowed to one
place. **Custom SMTP is the fix,** and these templates are confirmed to render in
abv.bg, the most used Bulgarian webmail.

**The source of truth for the emails Supabase Auth sends.** Nothing in the repo can
apply them: Niki pastes them into the dashboard. Change them HERE first, then paste.

Until 2026-12-03 every template in the dashboard was English only.

## Which emails this app sends

| Supabase template | Sent when | Used by this app? |
|---|---|---|
| **Confirm signup** | someone signs up with email and password | **yes** (`signUp`, sign-up page) |
| **Reset password** | someone asks for a new password | **yes** (`resetPasswordForEmail`, forgot-password page) |
| Magic link | passwordless sign-in | no: the app never calls `signInWithOtp` |
| Change email address | an email change | no: the app never changes the email |
| Invite user | Supabase's own invitations | no: household invitations are the app's own (in-app link and push) |
| Reauthentication | a sensitive operation needs a code | no |
| **Password changed** (security notification) | after any password change (the reset-password page) | **yes**: enabled in the dashboard (Niki, 2026-12-04), with Supabase's DEFAULT template for now. `password-changed.subject.txt` + `password-changed.html` are for custom SMTP. It has no link: Supabase gives notifications no `{{ .ConfirmationURL }}`, so it points to „Забравена парола?“ on the sign-in page instead |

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

On 2026-12-04 the first real reset reached abv.bg as one run-on paragraph with no
working link: our headings, paragraphs and link were gone, while Supabase's own
footer rendered fine. So every template is now:

- **a complete HTML document** (`<!DOCTYPE html>`, `<head>` with
  `<meta charset="utf-8">`, `<body>`), whose first character is markup. The
  language binding (`{{ $l := … }}`) sits inside `<body>`;
- **styled inline only** (no `<style>` block), with a simple table for the button;
- **the link twice**: a button (`<a href="{{ .ConfirmationURL }}">`) and, under
  it, the raw address as visible text („Ако бутонът не работи, копирайте този
  адрес в браузъра си:“ / "If the button doesn't work, copy this address into your
  browser:"). A mail client that strips links still shows a usable address.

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

## Steps for Niki (Supabase dashboard): ONLY WITH CUSTOM SMTP

**Do not follow these steps on the default email service** (see the top of this
file). With custom SMTP configured:

1. Open the project → **Authentication** → **Emails** → **Templates**.
2. **Confirm signup**:
   - **Subject**: paste the whole content of `confirm-signup.subject.txt` (one line).
   - **Message body** (the source / HTML view): replace everything with the content of `confirm-signup.html`.
   - **Save**.
3. **Reset password**: the same, with `reset-password.subject.txt` and `reset-password.html`. **Save**.
3a. **Password changed** (under the security notifications on the same page): the same, with
   `password-changed.subject.txt` and `password-changed.html`. **Save**. Leave it enabled.
4. Tell Claude when they are pasted. Claude then sends ONE real password-reset email to
   the QA account, which is safe (it changes nothing unless the link is used), and says
   where to look. You confirm it arrived in the right language.
