# Story 17-4: The Анализи hub and its pages

Status: review (draft PR: four texts wait for Niki's approval)

Epic 17, one topic per page. Spec: `spec-epic-17-one-topic-per-page.md` (section 3, the Анализи
hub; the 17-4 row; section 7; D4). Niki: "move the components, don't rewrite them".

## Scope

- [x] `/insights` is the hub: the 3 newest insights (each to the feed), then eleven topics in
  four sections (Този месец, Във времето, Планове, Обзор), each with one live value or when it
  will appear (D4). On a phone HubRows, the value on its own line under the title; on desktop a
  grid of HubTiles. 1.4 screens on a phone (the spec's target: about 1.5).
- [x] `/insights/all`: the full feed (filters, search, hidden, pages, refresh), as /insights was;
  old `/insights?type=` and `?page=` links redirect there (next.config.ts).
- [x] Eleven topic pages, each the existing component moved into a SubPageShell (back to
  Анализи): categories, forecast, month-over-month, heatmap, trends, projections, seasonal,
  values (with the plan editor, moved from Settings), recovery, subscriptions (moved from the
  feed), digest. A topic with no data says when it will appear instead of an empty page.
- [x] Links: the weekly digest push opens /insights/digest; the feature introductions open
  their pages; the coach's "all insights" opens /insights/all.
- [x] `deepLinks.test.ts` (spec section 7): every link into the app, collected from the code.
- [x] The route-map contract and the audit's routes updated.

## Decisions taken in the build (for Niki to see)

- **The dashboard keeps its blocks until 17-6.** D3 makes 17-6 "the first story that changes
  what the home page loads", and every PR that touches home is re-measured against the
  production baseline. So the topic components are on their pages AND on the dashboard for
  now; the contract lists both routes, marked until 17-6.
- **The hub's live values follow the degradation policy:** a figure with amounts still waiting
  for conversion shows no value (never a partial sum); unknowable is not zero; subscriptions
  are totalled only when they share one currency.
- **Definitions** (the approved texts did not fix them): the trends change is the last 3 months'
  expenses against the 3 before; the heatmap's day is the weekday of this month's costliest day;
  the forecast and the yearly forecast are the sums of the per-category projections; the
  seasonal month is the upcoming month with the highest prediction.
- **The back link of a topic page reads "Анализи"** (its accessible name the same, so it matches
  what it shows); there is no approved "Обратно към Анализи" text.

## Texts that do not exist yet (Niki's approval needed; until then the title alone)

| Where | State | Draft English | Draft Bulgarian |
|---|---|---|---|
| hub: Ценности | a plan exists | "{value}: {percent} of expenses" | „{value}: {percent} от разходите“ |
| page and hub: План за възстановяване | no plan, nothing overspent | "Not needed: no category is over its usual" | „Не е нужен: няма категория над обичайното“ |
| page and hub: Абонаменти | none detected | "No recurring payments found yet" | „Още не са открити повтарящи се плащания“ |
| page and hub: Седмичен обзор | no digest yet | "The first digest comes on Monday" | „Първият обзор идва в понеделник“ |

Also: Settings → Персонализация's summary still says „Функции, ценности и постижения“; the values
editor moved here, and the achievements move in 17-5, so the summary needs a new text with 17-5.

## Found while building it

- **The installed app's "add a transaction" shortcut has never opened the form.** It links to
  `/dashboard?action=add-transaction`, and no code has ever read `action` (since story 8.5); the
  inventory said the opposite. Recorded in deepLinks.test.ts as a known exception with its
  reason; a small fix for Niki to schedule (it touches the home page, so with 17-6 or on its own).

## Evidence

- Screenshots: `AI-First-Development\epic-17\17-4-screens\` (the hub before/after, mobile and
  desktop; Personalization before/after; seven topic pages new).
- Local audit of the hub and seven topic pages: 0 axe findings; no phone target under 44.
