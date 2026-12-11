# Phase B: what is not translated at all - the inventory (2026-12-03)

Measured read-only on `main` at `4837797`, before any fix, as Niki specified: the list with counts per class first, then the fixes and the mechanism (a blocking lint rule against literal user-visible strings in JSX, and a rendered Bulgarian page check with a must-find).

**How it was measured.**
- Product code (378 files under `src/`, tests excluded) was scanned on the TypeScript compiler's syntax tree, so a string in a comment, a type or an import is never counted.
- Each class was then checked by hand for false positives. The class 3 machine formats are excluded below, with the reason.
- Data classes were counted in production, read-only, as counts only; no names or texts were read.
- The two things the scan cannot see are listed separately: `new Intl.*(undefined)` calls and the export labels were found with targeted searches.

## Counts per class

| # | Class | Count | Where |
|---|---|---|---|
| 1a | JSX text in components | **93** in 15 files | 61 of them on the five auth pages (login, signup, forgot/reset password, verify email); then settings modals, the inactivity warning, the insight error boundary, the landing page |
| 1b | Visible attributes (`placeholder`, `aria-label`, `title`, `alt`, `loadingText` …) | **44** in 13 files | the auth pages again (29), swipe actions, navigation landmarks, colour pickers |
| 1c | Toasts with literal text | **45** in 10 files | auth pages (32), profile picture, insight refresh, devices, goal card, category modal |
| 1d | English messages returned by API routes | **371** in 79 files | shown to a person only through 1e |
| 1e | Client code that shows a server message as is | **12** sites in 11 files | values, categories, budgets, goals, contributions, wishlist, invitations, insight refresh, devices, notifications |
| 1f | Export files (CSV/PDF labels) | **~20** labels, 1 file | `exportService.ts` has no translation at all ("Total Income", "Net Balance", "Spending by Category", column headers) |
| 2 | Validation messages | **16** English zod messages in client forms (5 files) + **1** library default; **13** English + **20** library defaults in API schemas (these reach a person only through 1e) | signup, transaction entry, goal form, category colour, contribution |
| 3 | Number, currency and date formatting | **51** `formatCurrency` calls, **all `en-US`**; **12** `Intl.NumberFormat(undefined, …)` sites (browser locale, not the app's); **10** month/day-name formats and **3** relative times without a locale; **1** `toLocaleDateString()` | see below |
| 4 | Charts | **0** untranslated labels | all 6 Recharts files use `t()` for series names, legends and `aria-label`s; their numbers come through `formatCurrency` (class 3) |
| 5 | Page titles, metadata, PWA, offline, 404/error | **8** metadata strings (root + 3 layouts), **9** manifest strings, **5** offline-page strings, and **no custom 404 or error page** (Next.js serves its own English ones) | |
| 6 | Push notifications | **9 push types, ~20 strings, English** | invitation, new member, member removed, shared-goal milestone, weekly digest, re-engagement, achievement, spending nudge, test push. The account-notice pushes (#108–#110) ARE translated per recipient. The two deletion-dialog messages ARE translated (14 keys in en and bg, since #106). |
| 7 | DATA shown as text | **11** default category names (app `DEFAULT_CATEGORIES` and production's `seed_user_categories`), on **33** predefined category rows; the auto-created **"Savings"** category (1 row); **2 insight types** without a localized renderer (`new_high_spend_category` 4 rows, `spending_anomaly` 8 rows) show their stored English; the weekly digest's stored English **`actionable_highlight`** (60 rows); the Roommates preset recognises bills by **English keywords only** (`BILL_KEYWORDS`: rent, utilities, electric …), so "Сметки за ток" is never a bill | achievements ARE translated (catalog keys) |

**Not measurable from the code:** the Supabase auth emails (sign-up confirmation, password reset) are dashboard templates. Their language has to be checked in the dashboard.

### Class 3 in detail
- **`formatCurrency(amount, language?, currency)`** maps no language to `'en-US'`, and none of its 51 calls passes one. So every money amount is formatted the US way (`€1,234.56`) for a Bulgarian reader, where bg-BG is `1 234,56 €`. Niki's glossary decision is "bg-BG formatting by code".
- **`new Intl.NumberFormat(undefined, …)`** follows the BROWSER's language, not the app's, at 12 sites (heatmap, digest card, goal progress, milestone overlay, subscriptions, `formatAmount.ts`). One of them is server-side (`pushService`, so the server's default locale).
- **Month or day names without a locale** (English month names in Bulgarian): `trends/route.ts` ('MMM', but the chart re-localizes it client-side), `SeasonalAwareness`, `WeeklyDigestCard` ×2, `InsightMetadata`, `AccountSection`, `DataSection`, `FilterBreadcrumbs`, `exportService` ×2.
- **Relative times without a locale:** `ActiveDevicesSection`, `OfflineBanner`, `SyncStatusIndicator`. Plus `PreferencesSection`'s `toLocaleDateString()`.
- **Excluded as not user-visible:** 41 machine formats (`yyyy-MM-dd`, `yyyy-MM` for keys and queries), 2 `Intl.DateTimeFormat().resolvedOptions().timeZone` lookups, and `date.ts`'s `en-CA` used only to produce `yyyy-mm-dd`.

## Detail, by file (classes 1 and 2)

### 1a JSX text: 93 in 15 files

- `src/app/(auth)/reset-password/page.tsx` (14): L184 "Reset link expired"; L187 "This password reset link is invalid or has expired"; L204 "Password reset links expire after 1 hour for security reasons. Please request a new reset "; L222 "Request new reset link"; L235 "Back to login"; L250 "Reset your password"; … 8 more
- `src/app/(auth)/forgot-password/page.tsx` (13): L110 "Check your email"; L113 "We&apos;ve sent a password reset link to"; L128 "Click the link in the email to reset your password. The link will expire in 1 hour for sec"; L132 "Didn&apos;t receive the email? Check your spam folder or"; L140 "try again"; L149 "Remember your password?"; … 7 more
- `src/app/(auth)/signup/page.tsx` (13): L230 "Create your account"; L233 "Start managing your finances with confidence"; L250 "Continue with Google"; L263 "Continue with GitHub"; L272 "or continue with email"; L292 "Email address"; … 7 more
- `src/app/(auth)/login/page.tsx` (11): L187 "Welcome back"; L190 "Sign in to continue managing your finances"; L207 "Continue with Google"; L220 "Continue with GitHub"; L229 "or continue with email"; L249 "Email address"; … 5 more
- `src/app/(auth)/verify-email/page.tsx` (10): L21 "Check your email"; L24 "We've sent you a verification email. Click the link in the email to activate your account."; L28 "The email should arrive within 15 minutes. Don't forget to check your spam folder!"; L34 "What's next?"; L36 "1. Check your inbox for a verification email"; L38 "2. Click the verification link"; … 4 more
- `src/components/settings/ConfirmRevokeSessionModal.tsx` (6): L40 "Revoke Device Access"; L48 "This will immediately log out this device."; L52 "Are you sure you want to revoke access for"; L56 "? The user will need to log in again on that device."; L63 "Cancel"; L71 "Revoke Access"
- `src/app/page.tsx` (5): L208 "Smart Budget Application"; L211 "AI-powered personal finance tracker with smart insights"; L214 "Loading..."; L218 "Login"; L228 "Sign Up"
- `src/components/common/InactivityWarningModal.tsx` (5): L55 "Are you still there?"; L63 "You&apos;ll be logged out in"; L63 "due to inactivity."; L67 "Your session will expire to protect your financial data on shared devices."; L84 "Stay logged in"
- `src/components/insights/InsightErrorBoundary.tsx` (3): L58 "Unable to display insight details"; L62 "There was an error loading the detailed information for this insight. The data may be inco"; L71 "Try Again"
- `src/components/settings/ActiveDevicesSection.tsx` (3): L293 "Failed to load active devices. Please try again."; L308 "No active sessions found."; L322 "Manage devices logged into your account. You can rename devices or revoke access to log th"
- `src/components/settings/ProfilePictureUpload.tsx` (3): L284 "Uploading..."; L314 "Upload"; L324 "JPG, PNG, or WEBP. Max 5MB."
- `src/components/settings/sections/PreferencesSection.tsx` (3): L105 "MM/DD/YYYY (US)"; L106 "DD/MM/YYYY (European)"; L107 "YYYY-MM-DD (ISO)"
- `src/components/insights/InsightMetadata.tsx` (2): L178 "transactions"; L189 "transactions"
- `src/components/categories/CategoryModal.tsx` (1): L318 "Category type cannot be changed after creation"
- `src/components/layout/BrandMark.tsx` (1): L60 "Smart Budget"

### 1b visible attributes: 44 in 13 files

- `src/app/(auth)/signup/page.tsx` (11): L248 "aria-label=\"Continue with Google\""; L261 "aria-label=\"Continue with GitHub\""; L297 "placeholder=\"you@example.com\""; L300 "aria-label=\"Email address\""; L326 "placeholder=\"Create a strong password\""; L328 "aria-label=\"Password\""; … 5 more
- `src/app/(auth)/login/page.tsx` (8): L205 "aria-label=\"Continue with Google\""; L218 "aria-label=\"Continue with GitHub\""; L254 "placeholder=\"you@example.com\""; L258 "aria-label=\"Email address\""; L284 "placeholder=\"Enter your password\""; L287 "aria-label=\"Password\""; … 2 more
- `src/app/(auth)/reset-password/page.tsx` (6): L278 "placeholder=\"Enter your new password\""; L281 "aria-label=\"New password\""; L322 "placeholder=\"Confirm your new password\""; L325 "aria-label=\"Confirm password\""; L363 "loadingText=\"Updating password...\""; L368 "aria-label=\"Reset password\""
- `src/app/(auth)/forgot-password/page.tsx` (4): L193 "placeholder=\"you@example.com\""; L197 "aria-label=\"Email address\""; L224 "loadingText=\"Sending link...\""; L229 "aria-label=\"Send reset link\""
- `src/components/transactions/SwipeableRow.tsx` (4): L137 "aria-label=\"Delete action\""; L140 "aria-label=\"Delete transaction\""; L162 "aria-label=\"Edit action\""; L165 "aria-label=\"Edit transaction\""
- `src/components/categories/CategoryModal.tsx` (2): L278 "aria-label=\"Selected color preview\""; L376 "aria-label=\"Select ${…} color\""
- `src/components/layout/BottomNav.tsx` (2): L57 "aria-label=\"Mobile navigation\""; L132 "aria-label=\"Add transaction\""
- `src/components/settings/ActiveDevicesSection.tsx` (2): L365 "aria-label=\"Save\""; L373 "aria-label=\"Cancel\""
- `src/components/ai/HeatmapGrid.tsx` (1): L183 "aria-label=\"${…} spending data\""
- `src/components/categories/CategoryBadge.tsx` (1): L114 "aria-label=\"${…} color indicator\""
- `src/components/layout/Sidebar.tsx` (1): L103 "aria-label=\"Main navigation\""
- `src/components/settings/ConfirmRevokeSessionModal.tsx` (1): L69 "loadingText=\"Revoking...\""
- `src/components/transactions/TransactionEntryModal.tsx` (1): L855 "loadingText=\"Saving...\""

### 1c toasts: 45 in 10 files

- `src/app/(auth)/signup/page.tsx` (13): L139 "title: \"Email already registered\""; L140 "description: \"This email is already in use. Please try logging in instead.\""; L147 "title: \"Too many requests\""; L148 "description: \"Please wait a moment before trying again.\""; L155 "title: \"Registration failed\""; L156 "description: \"Network error - please try again\""; … 7 more
- `src/app/(auth)/login/page.tsx` (8): L115 "title: \"Login failed\""; L127 "title: \"Welcome back!\""; L128 "description: \"You have successfully logged in.\""; L138 "title: \"Unexpected error\""; L139 "description: \"Network error - please try again\""; L160 "title: \"Authentication failed\""; … 2 more
- `src/app/(auth)/forgot-password/page.tsx` (6): L69 "title: \"Request failed\""; L70 "description: \"Network error - please try again\""; L83 "title: \"Reset link sent\""; L84 "description: \"Password reset link sent to your email\""; L91 "title: \"Unexpected error\""; L92 "description: \"Network error - please try again\""
- `src/app/(auth)/reset-password/page.tsx` (5): L138 "title: \"Password reset failed\""; L150 "title: \"Password updated!\""; L151 "description: \"Password updated successfully! Please log in.\""; L166 "title: \"Unexpected error\""; L167 "description: \"Network error - please try again\""
- `src/app/page.tsx` (4): L74 "title: \"Logged out\""; L75 "description: \"You were logged out due to inactivity\""; L125 "title: \"Welcome aboard!\""; L126 "description: \"You're all set to start tracking your finances.\""
- `src/components/settings/ProfilePictureUpload.tsx` (4): L88 "description: \"Could not generate file preview\""; L147 "description: \"Your profile picture has been successfully updated.\""; L228 "description: \"Your profile picture has been removed.\""; L238 "description: \"Failed to remove profile picture\""
- `src/components/insights/RefreshInsightsButton.tsx` (2): L93 "title: \"Please wait\""; L94 "description: \"Please wait before refreshing again. (${…} remaining)\""
- `src/components/categories/CategoryModal.tsx` (1): L204 "description: \"Failed to ${…} category. Please check your connection.\""
- `src/components/goals/GoalCard.tsx` (1): L130 "title: \"Something went wrong\""
- `src/components/settings/ActiveDevicesSection.tsx` (1): L239 "description: \"${…} has been logged out.\""

### 1e client shows a server message: 12 in 11 files

- `src/components/values/ValuesPlanSection.tsx` (2): L94 "json?.error?.message"; L120 "json?.error?.message"
- `src/app/categories/page.tsx` (1): L280 "result.error"
- `src/app/join/page.tsx` (1): L83 "json?.error?.message"
- `src/components/categories/BudgetEditor.tsx` (1): L109 "result?.error?.message"
- `src/components/categories/CategoryModal.tsx` (1): L182 "result.error"
- `src/components/goals/ContributionModal.tsx` (1): L87 "data.error?.message"
- `src/components/goals/GoalForm.tsx` (1): L126 "data.error?.message"
- `src/components/goals/WishlistSection.tsx` (1): L153 "result?.error?.message"
- `src/components/insights/RefreshInsightsButton.tsx` (1): L106 "data.error"
- `src/components/settings/ActiveDevicesSection.tsx` (1): L52 "data.error"
- `src/components/settings/sections/NotificationsSection.tsx` (1): L97 "json?.error?.message"

### 2 validation: English message (client): 16 in 5 files

- `src/app/(auth)/signup/page.tsx` (6): L49 ".refine(… \"Passwords do not match\")"; L51 ".email(… \"Please enter a valid email address\")"; L52 ".regex(… \"Password must contain at least 1 special character\")"; L52 ".regex(… \"Password must contain at least 1 number\")"; L52 ".regex(… \"Password must contain at least 1 uppercase letter\")"; L52 ".min(… \"Password must be at least 8 characters\")"
- `src/components/transactions/TransactionEntryModal.tsx` (6): L101 ".refine(… \"Amount can have maximum 2 decimal places\")"; L101 ".refine(… \"Amount must be a positive number\")"; L101 ".min(… \"Amount is required\")"; L125 ".min(… \"Please select a category\")"; L126 ".min(… \"Date is required\")"; L127 ".max(… \"Notes must be 100 characters or less\")"
- `src/components/goals/GoalForm.tsx` (2): L40 ".refine(… \"Deadline must be in the future\")"; L43 ".positive(… \"Must be greater than 0\")"
- `src/components/categories/CategoryModal.tsx` (1): L58 ".regex(… \"Invalid color format\")"
- `src/components/goals/ContributionModal.tsx` (1): L39 ".positive(… \"Must be greater than 0\")"

### 2 validation: library default message (client): 1 in 1 files

- `src/components/transactions/TransactionEntryModal.tsx` (1): L128 ".min(1)"

### 2 validation: English message (API): 13 in 11 files

- `src/app/api/allowance/route.ts` (2): L27 ".nonnegative(… \"Allowance amount must be non-negative\")"; L28 ".regex(… \"Invalid currency code\")"
- `src/app/api/households/contribution/route.ts` (2): L18 ".max(… \"Percentage must be 0–100\")"; L18 ".min(… \"Percentage must be 0–100\")"
- `src/app/api/budgets/route.ts` (1): L31 ".refine(… \"Amount can have maximum 2 decimal places\")"
- `src/app/api/categories/route.ts` (1): L179 ".regex(… \"Invalid hex color format\")"
- `src/app/api/categories/[id]/route.ts` (1): L25 ".regex(… \"Invalid color format\")"
- `src/app/api/households/goals/route.ts` (1): L27 ".positive(… \"Target must be greater than 0\")"
- `src/app/api/households/goals/[id]/contribute/route.ts` (1): L18 ".positive(… \"Amount must be greater than 0\")"
- `src/app/api/invitations/accept/route.ts` (1): L27 ".uuid(… \"Invalid invitation token\")"
- `src/app/api/invitations/route.ts` (1): L26 ".email(… \"A valid email address is required\")"
- `src/app/api/values/[id]/route.ts` (1): L24 ".refine(… \"Provide a name or priority to update\")"
- `src/app/api/wishlist/route.ts` (1): L43 ".refine(… \"Price can have maximum 2 decimal places\")"

### 2 validation: library default message (API): 20 in 12 files

- `src/app/api/budgets/route.ts` (4): L27 ".uuid()"; L31 ".max(9_999_999_999.99)"; L31 ".finite()"; L31 ".positive()"
- `src/app/api/wishlist/route.ts` (4): L43 ".max(9_999_999_999.99)"; L43 ".finite()"; L43 ".positive()"; L53 ".uuid()"
- `src/app/api/invitations/route.ts` (2): L26 ".max(254)"; L26 ".min(3)"
- `src/app/api/values/[id]/route.ts` (2): L27 ".min(0)"; L27 ".int()"
- `src/app/api/auth/onboarding/route.ts` (1): L58 ".uuid()"
- `src/app/api/budgets/[id]/route.ts` (1): L31 ".uuid()"
- `src/app/api/households/goals/route.ts` (1): L28 ".regex(/^\\d{4}-\\d{2}-\\d{2}$/)"
- `src/app/api/households/goals/[id]/contribute/route.ts` (1): L19 ".max(100)"
- `src/app/api/values/reorder/route.ts` (1): L16 ".uuid()"
- `src/app/api/values/route.ts` (1): L26 ".uuid()"
- `src/app/api/values/[id]/categories/route.ts` (1): L16 ".uuid()"
- `src/app/api/wishlist/[id]/route.ts` (1): L32 ".uuid()"

### 1d English messages returned by API routes: 371 in 79 files

Shown to a person only where a client displays them (1e above); the full list is in the scan output, not copied here.

## Found during PR 2 (2026-12-04)

- **1g. Hidden English from a library: Chakra's spinner.** `Spinner` defaults its screen-reader label to "Loading..." inside the component, so no theme setting reaches it, and every `<Button isLoading>` renders one. A Bulgarian screen-reader user hears "Loading..." on every loading button. Counted on `main` + PR 2: **47 `isLoading` props in 33 files and 8 `<Spinner>` elements in 8 files, 0 of them with a label.** The Bulgarian render check found it on the sign-in pages; PR 2 fixes those 4 buttons with `LocalizedSpinner` (`src/components/common/LocalizedSpinner.tsx`). The other ~51 sites are not fixed yet: they need a PR (proposed: with PR 4), plus a lint selector requiring `spinner` wherever `isLoading` is set, landed blocking at 0.
- **1g, continued: the same class beyond the spinner, found by the browser pass on PR 2's build** (served locally with `next start`, Bulgarian cookie, read-only). Every page, the sign-in pages included, has six toast regions whose screen-reader names are Chakra's hard-coded `Notifications-top`, `Notifications-top-left` … (`ToastProvider`, not configurable). And Chakra's `CloseButton` defaults to `aria-label="Close"`, which reaches **every closable toast (112 `isClosable: true` calls)** and **12 explicit close buttons in 11 files, only 1 of them with its own label** (counted on the same line). PR 2 labels 2 more, the revoke-device dialog and the contribution dialog, because the extended render check reached them; 9 remain. The jsdom render check cannot see either one: it renders the pages without Chakra's provider and stubs `useToast`. **Proposed:** one "library English" PR (spinner, toast regions, close buttons) whose check renders the app's real providers in Bulgarian. That check is red today, so it lands with the fix.
- **A live bug in the transaction form:** the exchange-rate warning called `t('exchangeRateUnavailable')` and `t('exchangeRateError')`, which did not exist in either language. next-intl returns the key path for a missing key, which is never falsy, so the `|| 'English'` fallbacks never ran and the toast showed `transactions.exchangeRateUnavailable` to the person. PR 2 adds both keys.
- **A decorative test setting:** `jest.config.js` listed next-intl, use-intl, @upstash and uncrypto as modules to transform (Story 9.1), but next/jest puts its own `/node_modules/` pattern first and Jest skips a file when any pattern matches, so the exception never applied. PR 2 replaces the patterns on the resolved config; the render check depends on it (mutant R7).
- **1g CLOSED (2026-12-10, the library-English PR).** Chakra's source was searched for every hard-coded English string: 9 components have one, and this app renders 4 of them (spinner, close button, tag close button, toast regions). All are Bulgarian now, app-wide: every toast through `LocalizedToast` (a provider default), the six toast regions, 32 loading buttons, 8 spinners, and the remaining close buttons. A blocking lint rule ("Library English") and a check that renders the real providers (`src/i18n/__tests__/bg-library-english.test.tsx`) keep it that way. Two corrections to the counts above: 6 of the 47 `isLoading` props are on our own components, not Chakra buttons, and the "12 close buttons" missed 2 whose tags span several lines (the lint rule found them).
- **1e and the client half of 2 CLOSED (2026-12-10, the error-codes PR).** Screens show a translated message chosen by the server's code; the 371 server strings stay English, for logs. The 12 sites counted in 1e were only the direct reads. The lint rule, run on `main`, found 65 places in 27 files (one a console log, one shown only in development): the same 12 and their `catch` blocks, 5 household screens, the sign-out error, the settings load error, the push errors, the profile-picture checks, and the validation messages. The 33 API validation messages stay English; a person sees them only as a code.
- **Class 5 CLOSED (2026-12-11, PR 4).** The 8 metadata strings come from the message files; there is one PWA manifest per language (`/manifest/en`, `/manifest/bg`), because a browser requests it without cookies; the offline page carries both languages and picks one itself; the app has its own 404 page and two error pages. Pages other than the dashboard, the household and the insights still show only the app's name as their title, as before.
