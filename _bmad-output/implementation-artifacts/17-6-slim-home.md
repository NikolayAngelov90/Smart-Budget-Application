# Story 17-6: The slim home

Status: draft PR (screenshots for Niki before the polish; the four-layer review comes next)

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (section 3, Табло; section
4, the attention slot; section 7; D3). Niki 2026-12-25: "17-6, as a draft PR early: before/after
screenshots, phone and desktop, a light account and one with a lot of data; load numbers against
the production baseline and against today's main, first and repeat visit; the add-a-transaction
shortcut fixed, its deepLinks exception removed; nothing lost: the route-map contract ends with
each block on exactly one route."

Built on 17-5 (#207), whose /budgets the Бюджети tile opens; rebased onto main once #207 merges.

## Scope

- [x] At most five blocks: the hero (the streak in its top row), ONE attention slot, four tiles,
      the last 3 transactions → „Всички“.
- [x] `/api/attention`: the slot's item decided on the server in the fixed order (notices > first
      transaction > welcome back > comeback), replacing four calls (notices, feature-disclosure,
      reengagement, comeback). Step 5 (a budget over or near its limit) comes from the budgets the
      home page loads for its tile; step 6 (a feature introduction) rides the same answer. The
      routes' cores moved to `src/lib/attention/sources.ts`, so the four routes (still used by their
      pages) answer exactly as before.
- [x] Each item is its existing card. The slot writes the server's answer into the card's own SWR
      key before mounting it, so showing a card costs no second request.
- [x] Four tiles: Категории and Прогноза (the Анализи hub's own values), Бюджети („1 над бюджета“
      / „Всички в рамките на бюджета“ + the score; „Задай бюджет“ with no budget), Анализи (new in the
      last 7 days).
- [x] The installed app's "add a transaction" shortcut opens the form; the deepLinks exception is
      gone.
- [x] The transaction form loads the allowance only when opened (spec: "Data on load").
- [x] Everything that left is on its page: the charts and "Поглед напред" (Анализи, 17-4), the
      score, the budgets and the comeback challenge (/budgets, 17-5). The AI coach card is deleted:
      the Анализи hub's "Последни анализи" replaced it (17-4).
- [x] The route-map contract: every block on one route, except the slot's items that also have a
      permanent home (spec section 4): notices also in Settings → Акаунт, the comeback challenge also
      on /budgets.

## Load (local production build, the method of the production baseline)

`scripts/local-only/home-look.mjs`: 5 first visits per profile (fresh context, cookies copied, empty
cache and localStorage, no service worker), each followed by a repeat visit in the same context.
Local main reproduces the production baseline's API counts exactly (17 phone, 18 desktop,
15 routes), so the method compares like with like. Numbers: see "Evidence" below.

## Decisions for Niki

- **D-a The score on the Бюджети tile.** The approved sentence „Бюджетен резултат: 55 от 100, ниво
  Стабилен“ is cut off on a tile. Draft: „Резултат: {score}“ / "Score: {score}".
- **D-b "New" on the Анализи tile** = not dismissed and created in the last 7 days (the app has no
  "read" state). With none, it says „0 нови“. Draft for none: „Няма нови“ / "Nothing new".
- **D-c The Категории tile opens /insights/categories** (the spending breakdown its value comes
  from), not the category list (/categories, still one tap away in "Още" and the sidebar).
- **Information:** the comeback challenge is still created on a home visit when a return qualifies,
  even when a notice outranks it that day (as before), so nothing is lost by waiting.
- **Information:** the notices' permanent home in Settings → Акаунт shows the same card (its own
  heading). The approved „Известия за акаунта“ list title is not used yet; say if you want it as a
  heading above the card.

## Evidence (draft)

Load, medians of 5 (range for "ready"), local production builds, Bulgarian. "API" = calls to
/api/..., "routes" = distinct API routes. Production baseline (2026-12-23, QA account): phone 17 API
calls / 15 routes, desktop 18 / 15.

| Account | Profile | Visit  | Requests main → 17-6 | API main → 17-6 | Routes main → 17-6 | Ready ms main → 17-6            |
| ------- | ------- | ------ | -------------------- | --------------- | ------------------ | ------------------------------- |
| light   | phone   | first  | 65 → 61              | 17 → 12         | 15 → 10            | 687 (653–1264) → 708 (674–1379) |
| light   | phone   | repeat | 65 → 61              | 17 → 12         | 15 → 10            | 302 (296–335) → 292 (255–406)   |
| light   | desktop | first  | 70 → 65              | 18 → 12         | 15 → 10            | 675 (661–680) → 695 (624–731)   |
| light   | desktop | repeat | 70 → 65              | 18 → 12         | 15 → 10            | 339 (312–369) → 272 (250–304)   |
| heavy   | phone   | first  | 66 → 61              | 17 → 12         | 15 → 10            | 711 (704–1084) → 755 (694–1223) |
| heavy   | phone   | repeat | 66 → 61              | 17 → 12         | 15 → 10            | 336 (308–350) → 302 (243–326)   |
| heavy   | desktop | first  | 70 → 65              | 18 → 12         | 15 → 10            | 712 (694–743) → 722 (684–745)   |
| heavy   | desktop | repeat | 70 → 65              | 18 → 12         | 15 → 10            | 343 (335–348) → 307 (266–326)   |

- The spec's targets hold: at most 10 distinct routes on load (10), and no more requests than the
  production baseline (12 API calls against 17 and 18).
- **"Ready" on a first visit did not improve** (within the noise, the heavy phone 44 ms slower):
  the page waits for its slowest answer, and `/api/attention` reads five sources (in parallel) where
  the old page made four requests. A repeat visit is 10–65 ms faster. Fewer requests, not a faster
  first paint; said plainly.
- The 12 calls are 10 routes plus `/api/user/profile` three times, as on main (the header and the
  hero each fetch the profile directly, bypassing the cache by an older design): a follow-up for the
  board, not changed here.
- Screens (`AI-First-Development\epic-17\17-6-screens\`): before/after, light and heavy, phone and
  desktop, whole page. Phone height: the heavy account 3.3 screens on main (with "Поглед напред"
  collapsed) → the light account 1.2 screens on the slim home.
