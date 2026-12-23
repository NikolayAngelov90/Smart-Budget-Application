# UI audit, December 2026 (Phase 0 of "one topic per page")

Read-only. Main at db4c898. The feature inventory, the contract that nothing may get lost,
is in `ui-audit-2026-12-inventory.md`.

## How it was measured

- **Where:** the LOCAL app (`npm run dev:local` + `npm run look -- scripts/local-only/ui-audit-look.mjs`;
  the script lands with story 17-2, whose axe gate reuses its seeding),
  not production. The QA account's password lives in CI secrets only, and the Playwright
  session for the live site was not signed in. So the screenshots show a seeded Bulgarian
  person, with data on every screen: a year of history, a household with a second member,
  budgets, goals, a wishlist, values, a digest, a subscription. Nothing was submitted on any
  page. The seeded people were deleted at the end.
- **Sizes:** 430×932 (touch, 3×) and 1440×900, full page, Bulgarian. 49 screenshots in
  `ui-audit-2026-12/screens/` (on disk, not in git). Playwright cannot emulate iPhone safe
  areas (`env(safe-area-inset-*)` is 0), so the Dynamic Island check needs a real device.
- **Per route:** page length, headings, interactive elements under 44×44, Tab order against
  reading order, and axe-core (WCAG 2.1 A and AA). Raw results: `ui-audit-2026-12/audit.json`.
- **Not measured yet:** time to interactive. A dev server compiles on demand and is not a
  production build, so its timings mean nothing. That needs the live site, signed in.

## Findings, ranked

### Arrangement (the epic's subject)

| # | Finding | Evidence |
|---|---|---|
| A1 | **The dashboard is 22 blocks and up to 6.8 screens on a phone.** 3.1 screens closed, 6.8 with „Покажи още“ open, and that is WITHOUT the five situational blocks (welcome back, notice, comeback, feature intro, first transaction), which all stack above the charts when present. On desktop 2.8 and 6.1 screens. | `mobile_dashboard*.jpg`, audit.json |
| A2 | **Up to five "attention" blocks can stack at once** at the top (welcome back, feature intro, notice, first-transaction prompt, comeback challenge), each with its own style. Nothing decides which one matters most. | the render order in dashboard/page.tsx |
| A3 | **The score ring floats alone** between the streak badge and the budgets, with no heading and no explanation until tapped: a 55 with "Стабилен" and nothing saying what it scores. | `mobile_dashboard.jpg` |
| A4 | **„Анализи“ is a weak tab.** The page is one feed plus the subscription list. Every analysis that has a page-worth of content (forecast, projections, seasonality, heatmap, values, recovery plan, digest, month vs month, trends) lives on the dashboard instead. | `mobile_insights.jpg` |
| A5 | **/goals stacks three topics** (goals, the wishlist with its add form always open, the what-if simulator with a slider per category): 3.4 screens. | `mobile_goals.jpg` |
| A6 | **/transactions spends a card and a date heading on EVERY transaction:** 25 per page take 3.8 screens; the primary action on the page is "Експорт CSV", not adding or finding. | `mobile_transactions.jpg` |
| A7 | **/categories repeats a „Сподели“ button on every card**, and each card is ~200 px tall for a name, a type and one number. The page title wraps and pushes **„Добави категория“ off the edge at 430 px** (the label is cut). | `mobile_categories.jpg` |
| A8 | **/household is close to right**: a hub with four rows. But two data cards sit above the rows, one of them often an empty state ("Все още няма анализи…"), so the links start below the fold on a phone. The summary card says "Вие сте член на това домакинство" next to an "АДМИНИСТРАТОР" badge. | `mobile_household.jpg` |
| A9 | **The values plan is edited in Settings → Персонализация and shown on the dashboard**; the recovery plan and the subscription list are shown in two unrelated places. Topic and its controls are split. | inventory |

### Accessibility (axe-core, WCAG 2.1 AA, plus measurements)

| # | Severity | Finding | Where |
|---|---|---|---|
| X1 | critical | 2 date inputs and 3 selects in the transactions filters have no accessible name (`label`, `select-name`) | /transactions (desktop) |
| X2 | serious | **Category badge text below 4.5:1 for 7 of the 12 preset colours**, and for the system colours of Здраве, Забавления, Свободна практика, Храна за вкъщи. The badge's own rule uses a simplified brightness formula with a 0.5 cut-off and aims for 3:1, which is the large-text level | /categories, everywhere CategoryBadge is used |
| X3 | serious | 23 progress bars with no accessible name (`aria-progressbar-name`) | dashboard, goals, household goals, budgets |
| X4 | serious | 71 elements with an ARIA attribute their role does not allow (`aria-prohibited-attr`): the category colour dots carry `aria-label` on a plain element | dashboard, transactions |
| X5 | serious | Popover triggers whose name does not contain their visible text (`label-content-name-mismatch`) | dashboard (score ring), insights |
| X6 | moderate | **Two H1s on every page**: the brand "Smart Budget" in the header is an H1. /categories has NO page H1 (its title is an H2). Analysis cards on the dashboard style their titles as text, so only one of seven is a heading | all |
| X7 | moderate | Touch targets under 44 px: icon buttons are 38×38 (goal edit/delete, password eye, reorder), text links 17–22 px tall („Управление на бюджети“, „Към категориите“, „Регистрирайте се“), the device-rename button 24×24. (The 1×1 entries in the raw data are visually hidden radio inputs inside segmented controls; their labels are the real targets and are large enough.) | goals, settings, auth, household sharing |
| X8 | minor | One upward Tab jump per long page (the header's account button is reached after the content) | dashboard, transactions, categories, goals, insights |

### The visual system (design-system audit)

The visual system is NOT the problem; the arrangement is.

| Check | Result |
|---|---|
| Semantic tokens | 47 defined; **0** raw palette colours (`gray.500` style) in components and pages |
| Hardcoded colours | 81 hex values in 6 files, nearly all legitimate data colours (category presets, milestone confetti, the global error page) |
| Status colours | `colorScheme="red|orange|green|gray"` used 41 times next to the semantic `income`/`brand`: alerts are not yet tokens |
| Type scale drift | page titles come in **5 sizes** (`lg`, `xl`, `2xl`, `{xl,2xl}`, the hero's own); card titles in at least 6 forms (`md`, `sm`, `1.25rem/1.5rem`, `1.1rem/1.25rem`, `1.125rem`, `fontSize="md"`) |
| Missing pieces | no **hub tile** (one live value + a link) and no shared **hub row**: settings and household each build "row to a sub-page" by hand; SubPageShell exists and is used by both |
| Overall | ~80/100: consistent tokens and spacing, drift in heading sizes and status colours, one contrast defect |

## The baseline: the dashboard on load

One cold navigation, the local app (production numbers to follow, see above):

| | Mobile | Desktop |
|---|---|---|
| Requests | 46 | 47 |
| API calls | 29 | 30 |
| Distinct API routes | 15 | 15 |

The 15 routes with „Покажи още“ closed: allowance, budgets, comeback, month-over-month,
spending-by-category, stats, trends, feature-disclosure, gamification/score, insights, notices,
reengagement, streaks, transactions, user/profile. Opening „Покажи още“ adds 7 more (values,
heatmap, annualized projections, budget forecast, recovery plan, seasonal, digest).

29 calls for 15 routes means about two calls per route. In a dev build React's Strict Mode runs
effects twice, so this may halve in production; that is one of the things to confirm there.
