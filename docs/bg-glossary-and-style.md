# Bulgarian glossary and style

Decided by Niki on 2026-11-27; later additions carry their own date. Every Bulgarian
text in the app follows this document. New texts follow it from the start; older ones
are brought into line in Phase C.

`src/i18n/__tests__/bg-glossary.test.ts` fails CI when a rejected form (section 3)
appears in `messages/bg.json`.

## 1. Terms: one Bulgarian form each

| English | Bulgarian | Notes |
|---|---|---|
| transaction | транзакция | |
| entry, to log | запис, записвам | |
| budget | бюджет | |
| category | категория | |
| goal | цел | |
| household | домакинство | |
| owner | собственик | „създател“ only for who created something |
| admin | администратор | |
| member | член | |
| **insight** | **анализ** | the page is „Анализи“. „Преглед“ stays where it means an overview or a view |
| **shared** | **общ** | „обща категория“, „общи цели“. The verb stays: „Сподели“, „споделяне“ |
| **wishlist item** | **желание** | the list is „списък с желания“ |
| **balance** | **салдо** | |
| savings | спестявания | |
| allowance | джобни | |
| dashboard | табло | |
| settings | настройки | |
| notification | известие | |
| push notifications | push известия | |
| income, expense | приход, разход | „доход“ only for a person's earnings |
| streak | серия | |
| achievement, badge | постижение, значка | |
| subscription | абонамент | |
| contribution | вноска | |
| value (life values) | ценност | |
| forecast | прогноза | |
| account | акаунт | |
| character (of a text) | знак | 2026-12-10 |
| digest | обзор | 2026-12-11. Седмичен обзор |
| at most | най-много | 2026-12-10. Not „максимум“ or „макс.“ |
| **conversion** (of an amount into another currency), to convert | **преизчисляване**, **преизчислявам** | 2026-12-17. „Преизчислена сума“ in the CSV. Not „превръщам“ or „конвертирам“ |

## 2. Style

1. **Address:** formal „вие“, always lower case („вашите“, „ви“).
2. **Gender:** never assume the reader's. Use the polite plural („Сигурни ли сте?“) or
   rephrase.
3. **Quotes:** „…“. The name of a category, a goal or a household is ALWAYS in quotes
   wherever a sentence names it: „Разходите за „Храна“ нараснаха“, „Поканени сте в
   „Вкъщи““ (2026-12-11). So are the names of wishes and values. Not in quotes: a name
   that stands alone, such as a label in a list or a chart. The test checks every
   placeholder of `messages/bg.json`; where a text takes a whole list of names, the code
   that writes the list adds the quotes.
4. **No English Title Case** in headings.
5. **Feature names inside a sentence** are lower case.
6. **Buttons:** the short imperative („Запази“, „Добави“, „Отказ“). Dialog titles are noun
   phrases („Изтриване на категория?“). States in progress are a noun and an ellipsis
   („Запазване...“). Texts to the reader stay formal („Опитайте отново“).
7. **Ellipsis:** three dots (`...`).
8. **Numbers, money and dates** (no symbols a reader may not know: „стандартни отклонения“,
   not σ) are formatted by code for `bg-BG`, never written by hand.
   - Numbers: a decimal comma. Digits are grouped, with a no-break space, only from five
     digits up: 1234,56 but 12 345,60 (2026-12-03). Pinned in
     `src/lib/utils/__tests__/currency.test.ts`.
   - Money: the symbol after the number (12,50 €). „лв.“ only where an amount really is
     in BGN.
   - Dates: 27.11.2026 г. or 27 ноември 2026 г.
9. **Fixed words:** „Smart Budget“ and „AI“ stay as they are. The typed confirmation for
   deleting an account is „ИЗТРИЙ“ in Bulgarian, compared after trimming and a
   `bg`-locale uppercase, so „изтрий“ is accepted. DELETE is accepted in Bulgarian too, so
   that a keyboard without Cyrillic cannot block a deletion; English accepts only DELETE
   (`src/components/settings/deleteConfirmWord.ts`, 2026-12-11).

## 3. Rejected forms, checked by the test

<!-- rejected-forms -->

| Rejected | Use instead | Why |
|---|---|---|
| „прегледи“ | „анализ“ | for an insight; it also means overview |
| „прозрение“ | „анализ“ | one form for an insight |
| „споделен“ | „общ“ | one form for shared |
| „артикул“ | „желание“ | it means an item in a shop |
| „баланс“ | „салдо“ | one form for balance |
| „символ“ | „знак“ | one form for a character |
| „максимум“ | „най-много“ | one form for a limit |
| „резюме“ | „обзор“ | one form for the digest |
| „дайджест“ | „обзор“ | one form for the digest |
| „…“ | „...“ | one form of ellipsis |
| „прави кавички“ | „„…““ | straight quotes; Bulgarian ones are „…“ |
| „σ“ | „стандартни отклонения“ | a symbol a reader may not know |
| „превръщ“ | „преизчислявам“ | one form for converting an amount |
| „конвертир“ | „преизчислявам“ | one form for converting an amount |

<!-- rejected-forms -->

The test keeps one list of message keys, never of words: **allowed**, where the form is
right because it means something else, with the reason („преглед“ for an overview or a
view). There is no list of texts to fix later: the last 55 were fixed on 2026-12-11.

## 4. What stays in English, and why

Recorded when Phase B was complete (2026-12-11). Anything not on this list that a
Bulgarian reader sees in English is a bug.

| What | Why |
|---|---|
| Supabase's footer in the sign-up and reset emails: "You're receiving this email because you signed up for an application powered by Supabase ⚡️" and "Opt out of these emails", and the Supabase sender | Supabase adds them on its default email service. Only custom SMTP removes them (on the board, waiting for a domain). Seen in the reset email of 2026-12-04 |
| One "Savings" category in production | A person typed it before our marker existed, so it is their own name (Phase D, Niki) |
| Names people type | Shown as typed |
| Emails to the 2 accounts with no stored email language | Both languages, Bulgarian first. Their app language is English, and existing accounts are not changed (Niki, 2026-12-11) |
| Google's sign-in page, the browser's install prompt and its own form hints | Not ours: they follow the browser's or the phone's language |
| Server messages, logs, and the English copies of old analysis texts in the database | Nobody reads them in the app: screens show codes and sentences from the message files |
| „Smart Budget“, „AI“ | Fixed words, rule 9 |
| ISO currency codes the app offers („EUR“, „USD“) | The currency's name everywhere money is shown and picked, the same in every language. Niki's approved T5–T7 put them into Bulgarian sentences (2026-12-17); the render checks allow exactly the codes `getEnabledCurrencies()` returns |

## 5. Adding a decision

Add the term here and, if a form is rejected, a row in section 3 and a rule in the test in
the same PR. The test fails if the two differ.
