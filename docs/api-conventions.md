# API Naming Conventions

**Last Updated:** 2025-12-09

Standardized API routing, naming patterns, request/response formats, and authentication requirements for the Smart Budget Application REST API.

## Table of Contents

1. [Naming Pattern](#naming-pattern)
2. [API Routes by Domain](#api-routes-by-domain)
   - [Auth Domain](#auth-domain)
   - [Transactions Domain](#transactions-domain)
   - [Categories Domain](#categories-domain)
   - [Dashboard Domain](#dashboard-domain)
   - [Insights Domain](#insights-domain)
   - [Cron Domain](#cron-domain-internal)
3. [Request/Response Format Standards](#requestresponse-format-standards)
4. [Query Parameter Conventions](#query-parameter-conventions)
5. [Status Code Guidelines](#status-code-guidelines)
6. [Authentication Requirements](#authentication-requirements)
7. [Error Handling](#error-handling)
8. [Scheduled Work (cron) - Observability](#scheduled-work-cron--observability)

---

## Naming Pattern

All API routes follow a consistent pattern for predictability and maintainability:

```
/api/[domain]/[resource]-[action]
```

### Pattern Components

- **domain:** High-level feature area
  - Examples: `auth`, `transactions`, `categories`, `dashboard`, `insights`
  - Groups related endpoints together
  - Maps to business domains

- **resource:** Entity or aggregation being operated on
  - Examples: `stats`, `spending-by-category`, `trends`, `month-over-month`
  - Singular for single items (`/transactions/[id]`)
  - Plural for collections (`/transactions`)

- **action:** Specific operation (optional)
  - Examples: `dismiss`, `undismiss`, `track`, `generate`
  - Used for non-CRUD operations
  - Always follows resource (e.g., `/insights/[id]/dismiss`)

### Pattern Examples

```
✅ Good Examples:
/api/dashboard/stats                     # Get dashboard statistics
/api/dashboard/spending-by-category      # Get category spending aggregation
/api/insights/[id]/dismiss               # Dismiss a specific insight

❌ Bad Examples (avoid):
/api/getDashboardStats                   # Verb in route (use HTTP method instead)
/api/dashboard/spendingByCategory        # camelCase (use kebab-case)
/api/insight/123/dismiss                 # Singular domain (use plural)
```

---

## API Routes by Domain

### Auth Domain

Authentication and onboarding routes.

#### POST `/api/auth/onboarding`

**Purpose:** Seed default categories and run onboarding tasks for new users.

**Request:**
```json
{
  "userId": "uuid-string"
}
```

**Response (201):**
```json
{
  "data": {
    "categoriesCreated": 11,
    "onboardingComplete": true
  },
  "message": "Onboarding completed successfully"
}
```

**Auth:** None (called from auth callback during user creation)

**Notes:** Idempotent (safe to call multiple times, only seeds once)

---

### Transactions Domain

CRUD operations for financial transactions.

#### GET `/api/transactions`

**Purpose:** List user's transactions with optional filtering.

**Query Parameters:**
- `category` (optional): Filter by category ID
- `startDate` (optional): ISO 8601 date (YYYY-MM-DD)
- `endDate` (optional): ISO 8601 date (YYYY-MM-DD)
- `type` (optional): `income` | `expense`
- `page` (optional): Page number (1-indexed, default: 1)
- `limit` (optional): Items per page (default: 50, max: 100)

**Response (200):**
```json
{
  "data": [
    {
      "id": "uuid",
      "user_id": "uuid",
      "amount": 42.50,
      "type": "expense",
      "category_id": "uuid",
      "date": "2024-11-15",
      "notes": "Lunch at cafe",
      "created_at": "2024-11-15T12:34:56Z",
      "category": {
        "id": "uuid",
        "name": "Dining",
        "color": "#FF6B35",
        "type": "expense"
      }
    }
  ],
  "count": 42,
  "limit": 50,
  "offset": 0
}
```

**Auth:** Required

---

#### POST `/api/transactions`

**Purpose:** Create a new transaction.

**Request:**
```json
{
  "amount": 42.50,
  "type": "expense",
  "category_id": "uuid",
  "date": "2024-11-15",
  "notes": "Optional description"
}
```

**Response (201):**
```json
{
  "data": {
    "id": "uuid",
    "amount": 42.50,
    "type": "expense",
    "category_id": "uuid",
    "date": "2024-11-15",
    "notes": "Optional description",
    "created_at": "2024-11-15T12:34:56Z"
  },
  "message": "Transaction created successfully"
}
```

**Auth:** Required

**Validation:**
- `amount`: Required, positive number
- `type`: Required, must be "income" or "expense"
- `category_id`: Required, must exist and belong to user
- `date`: Required, ISO 8601 date format
- `notes`: Optional, max 500 characters

---

#### GET `/api/transactions/[id]`

**Purpose:** Get a single transaction by ID.

**Response (200):**
```json
{
  "data": {
    "id": "uuid",
    "amount": 42.50,
    "type": "expense",
    "category_id": "uuid",
    "date": "2024-11-15",
    "notes": "Lunch at cafe",
    "created_at": "2024-11-15T12:34:56Z",
    "category": {
      "id": "uuid",
      "name": "Dining",
      "color": "#FF6B35",
      "type": "expense"
    }
  }
}
```

**Auth:** Required (must own transaction)

**Errors:**
- 404 if transaction doesn't exist or doesn't belong to user

---

#### PUT `/api/transactions/[id]`

**Purpose:** Update an existing transaction.

**Request:** (all fields optional, only include fields to update)
```json
{
  "amount": 45.00,
  "category_id": "new-uuid",
  "notes": "Updated description"
}
```

**Response (200):**
```json
{
  "data": {
    "id": "uuid",
    "amount": 45.00,
    "type": "expense",
    "category_id": "new-uuid",
    "date": "2024-11-15",
    "notes": "Updated description",
    "created_at": "2024-11-15T12:34:56Z"
  },
  "message": "Transaction updated successfully"
}
```

**Auth:** Required (must own transaction)

**Errors:**
- 404 if transaction doesn't exist or doesn't belong to user
- 400 if validation fails

---

#### DELETE `/api/transactions/[id]`

**Purpose:** Delete a transaction.

**Response (204):** Empty body

**Auth:** Required (must own transaction)

**Errors:**
- 404 if transaction doesn't exist or doesn't belong to user

---

### Categories Domain

CRUD operations for expense/income categories.

#### GET `/api/categories`

**Purpose:** List user's categories (default + custom).

**Query Parameters:**
- `recent` (optional): If "true", return only recently used categories (last 5)

**Response (200):**
```json
{
  "data": [
    {
      "id": "uuid",
      "user_id": "uuid",
      "name": "Dining",
      "color": "#FF6B35",
      "type": "expense",
      "is_custom": false,
      "created_at": "2024-11-01T10:00:00Z"
    }
  ],
  "count": 15
}
```

**Auth:** Required

---

#### POST `/api/categories`

**Purpose:** Create a custom category.

**Request:**
```json
{
  "name": "Pet Supplies",
  "color": "#9B59B6",
  "type": "expense"
}
```

**Response (201):**
```json
{
  "data": {
    "id": "uuid",
    "user_id": "uuid",
    "name": "Pet Supplies",
    "color": "#9B59B6",
    "type": "expense",
    "is_custom": true,
    "created_at": "2024-11-15T12:34:56Z"
  },
  "message": "Category created successfully"
}
```

**Auth:** Required

**Validation:**
- `name`: Required, unique per user, max 50 characters
- `color`: Required, hex format (#RRGGBB)
- `type`: Required, "income" or "expense"

**Errors:**
- 409 if category name already exists for user

---

#### PUT `/api/categories/[id]`

**Purpose:** Update a custom category.

**Request:** (all fields optional)
```json
{
  "name": "Pet Care",
  "color": "#8E44AD"
}
```

**Response (200):**
```json
{
  "data": {
    "id": "uuid",
    "name": "Pet Care",
    "color": "#8E44AD",
    "type": "expense",
    "is_custom": true,
    "updated_at": "2024-11-15T12:34:56Z"
  },
  "message": "Category updated successfully"
}
```

**Auth:** Required (must own category)

**Errors:**
- 403 if trying to edit predefined category (is_custom = false)
- 404 if category doesn't exist
- 409 if new name conflicts with existing category

---

#### DELETE `/api/categories/[id]`

**Purpose:** Delete a custom category (orphans associated transactions).

**Response (204):** Empty body

**Auth:** Required (must own category)

**Errors:**
- 403 if trying to delete predefined category
- 404 if category doesn't exist

**Notes:** Transactions using this category will have `category_id` set to null (orphaned).

---

### Dashboard Domain

Aggregated statistics and visualizations for dashboard.

#### GET `/api/dashboard/stats`

**Purpose:** Get dashboard summary statistics (balance, income, expenses, trends).

**Response (200):**
```json
{
  "data": {
    "balance": 2500.00,
    "income": {
      "current": 3000.00,
      "previous": 2800.00,
      "trend": 7.14
    },
    "expenses": {
      "current": 500.00,
      "previous": 600.00,
      "trend": -16.67
    }
  }
}
```

**Auth:** Required

---

#### GET `/api/dashboard/spending-by-category`

**Purpose:** Get expense breakdown by category for pie chart.

**Query Parameters:**
- `period` (optional): `week` | `month` | `quarter` | `year` (default: `month`).
  `quarter` is a ROLLING 3 months, not the calendar quarter. An unrecognised
  value falls back to `month` rather than erroring — a chart that renders the
  default window beats one that renders an error because a stale client sent a
  period this build no longer knows.
- `month` (optional): `YYYY-MM`. A drill-down at a named month; **wins over
  `period`**. A malformed value is ignored and `period` applies, for the same
  reason.
- `today` (optional): the client's local `YYYY-MM-DD`, clamped to ±1 day of the
  server date. The server runs UTC, so without this the window is wrong for
  anyone not on UTC for part of every day.

Amounts are converted to the user's preferred currency (stored entry-time rate
first, live rate as the fallback). A missing rate is an enrichment failure: warn
and leave that row unconverted, never fail the request.

**Response (200):**
```json
{
  "data": {
    "month": "2024-11",
    "period": "month",
    "start": "2024-11-01",
    "end": "2024-11-30",
    "total": 500.00,
    "categories": [
      {
        "category_id": "uuid",
        "category_name": "Dining",
        "category_color": "#FF6B35",
        "amount": 200.00,
        "percentage": 40.0,
        "transaction_count": 12
      }
    ]
  }
}
```

**Auth:** Required

---

#### GET `/api/dashboard/trends`

**Purpose:** Get income vs expenses trends over last N months for line chart.

**Query Parameters:**
- `months` (optional): Number of months (default: 6, max: 12)

**Response (200):**
```json
{
  "data": {
    "months": [
      {
        "month": "2024-06",
        "monthLabel": "Jun",
        "income": 3000.00,
        "expenses": 2200.00,
        "net": 800.00
      }
    ],
    "startDate": "2024-06-01",
    "endDate": "2024-11-30"
  }
}
```

**Auth:** Required

---

#### GET `/api/dashboard/month-over-month`

**Purpose:** Get significant spending changes (>20%) for current vs previous month.

**Query Parameters:**
- `month` (optional): YYYY-MM format (default: current month)

**Response (200):**
```json
{
  "data": {
    "changes": [
      {
        "categoryId": "uuid",
        "categoryName": "Dining",
        "categoryColor": "#FF6B35",
        "currentAmount": 300.00,
        "previousAmount": 200.00,
        "percentChange": 50.0,
        "absoluteChange": 100.00,
        "direction": "increase"
      }
    ],
    "currentMonth": "2024-11",
    "previousMonth": "2024-10"
  }
}
```

**Auth:** Required

**Notes:** Only includes categories with >20% change.

---

### Insights Domain

AI-generated financial insights and user interactions.

#### GET `/api/insights`

**Purpose:** List AI insights with filtering and pagination.

**Query Parameters:**
- `dismissed` (optional): "true" | "false" (filter by dismissed status)
- `priority` (optional): Filter by priority (1-10)
- `type` (optional): Filter by insight type
- `page` (optional): Page number (1-indexed)
- `limit` (optional): Items per page (default: 20)

**Response (200):**
```json
{
  "data": [
    {
      "id": "uuid",
      "user_id": "uuid",
      "title": "Dining spending increased 35%",
      "description": "You spent $270 on Dining this month, up 35% from last month ($200). Consider setting a budget.",
      "type": "spending_increase",
      "priority": 7,
      "is_dismissed": false,
      "metadata": {
        "category_id": "uuid",
        "category_name": "Dining",
        "percent_change": 35.0
      },
      "created_at": "2024-11-15T08:00:00Z",
      "view_count": 3,
      "first_viewed_at": "2024-11-15T09:00:00Z"
    }
  ],
  "count": 15,
  "page": 1,
  "limit": 20
}
```

**Auth:** Required

---

#### POST `/api/insights/generate`

**Purpose:** Manually trigger insight generation (also runs via cron).

**Response (201):**
```json
{
  "data": {
    "insightsGenerated": 5,
    "timestamp": "2024-11-15T12:34:56Z"
  },
  "message": "Insights generated successfully"
}
```

**Auth:** Required

---

#### POST `/api/insights/[id]/dismiss`

**Purpose:** Dismiss an insight (hide from dashboard).

**Response (200):**
```json
{
  "data": {
    "id": "uuid",
    "is_dismissed": true,
    "dismissed_at": "2024-11-15T12:34:56Z"
  },
  "message": "Insight dismissed"
}
```

**Auth:** Required (must own insight)

---

#### POST `/api/insights/[id]/undismiss`

**Purpose:** Undismiss an insight (restore to dashboard).

**Response (200):**
```json
{
  "data": {
    "id": "uuid",
    "is_dismissed": false,
    "dismissed_at": null
  },
  "message": "Insight restored"
}
```

**Auth:** Required (must own insight)

---

#### POST `/api/insights/[id]/track`

**Purpose:** Track user interaction with insight (click, view, expand).

**Request:**
```json
{
  "action": "view" | "click" | "expand"
}
```

**Response (200):**
```json
{
  "data": {
    "id": "uuid",
    "view_count": 4,
    "last_viewed_at": "2024-11-15T12:34:56Z"
  }
}
```

**Auth:** Required (must own insight)

---

#### GET `/api/insights/analytics`

**Purpose:** Get insight analytics (effectiveness metrics for admin/future epic).

**Response (200):**
```json
{
  "data": {
    "totalInsights": 100,
    "dismissedRate": 0.25,
    "avgViewsPerInsight": 3.5,
    "topInsightTypes": [
      { "type": "spending_increase", "count": 45 }
    ]
  }
}
```

**Auth:** Required

**Notes:** Not currently exposed in UI (reserved for future admin dashboard).

---

### Cron Domain (Internal)

Scheduled background jobs (Vercel Cron).

#### POST `/api/cron/generate-insights`

**Purpose:** Scheduled daily insight generation (triggered by Vercel Cron).

**Headers Required:**
```
Authorization: Bearer [CRON_SECRET]
```

**Response (200):**
```json
{
  "data": {
    "usersProcessed": 42,
    "insightsGenerated": 156,
    "timestamp": "2024-11-15T02:00:00Z"
  },
  "message": "Cron job completed"
}
```

**Auth:** Vercel Cron secret (not user auth)

**Notes:** Runs daily at 2 AM UTC. See [`.github/workflows/cron.yml`](../.github/workflows/cron.yml).

---

## Request/Response Format Standards

### Success Responses

**200 OK** (GET, PUT requests)
```json
{
  "data": { /* ... resource data ... */ },
  "message": "Optional success message"
}
```

**201 Created** (POST creating resource)
```json
{
  "data": { /* ... created resource ... */ },
  "message": "Resource created successfully"
}
```

**204 No Content** (DELETE requests)
- Empty body (no JSON)
- Indicates successful deletion

### Error Responses

All error responses follow this format:

```json
{
  "error": "Human-readable error message",
  "details": {
    /* Optional additional context */
  }
}
```

See [Status Code Guidelines](#status-code-guidelines) for specific error codes.

### A refused name: the `problem` code

Every route that writes a name a person chose follows the one shared rule in
`src/lib/validation/names.ts` (spec-cyrillic-names). These are categories, goals,
shared goals, the household name, wishlist items, values and the display name.
When the NAME is what failed, the 400 response carries a machine-readable code
next to the English message:

| `problem` | Meaning |
|---|---|
| `empty` | nothing left after trimming |
| `tooLong` | over the field's limit, counted in characters (code points) as Postgres counts them |
| `invalidCharacters` | a character outside letters of any script, combining marks, digits, the space and `& - ' . , ( ) / ! ? % : + € $ „ “`; or an invisible or control character |
| `needsLetter` | no letter or digit at all |

The code goes in the same place as the message. In the routes with an
`{ "error": "..." }` shape (`/api/categories`, `/api/categories/[id]`) it is a
top-level `problem`; in the routes with an `{ "error": { "message": ... } }`
shape it is `error.problem`. A client translates the code with the `names`
namespace of `messages/{en,bg}.json`; the English message is for API callers
and logs. When something other than the name failed, `problem` is absent and
the route's usual message is unchanged.

A route stores the name NORMALISED (NFC, every space separator as a plain space,
typographic apostrophes and dashes as `'` and `-`, trimmed, runs of spaces
collapsed). The database refuses the never-allowed half on all six columns
(`public.is_clean_name`, migration `20261127190000_clean_names.sql`), so a
write that skips the route still cannot store a control character, an
invisible character, untrimmed or doubled spaces, or a non-NFC name.

---

## Query Parameter Conventions

### Filtering

Use resource name as parameter:
```
?category=uuid           # Filter by category
?month=2024-11           # Filter by month (YYYY-MM)
?type=expense            # Filter by type
```

### Pagination

1-indexed pages (page 1 is first page):
```
?page=1&limit=20         # First 20 items
?page=2&limit=20         # Next 20 items (items 21-40)
```

Default: `page=1`, `limit=50`
Max limit: 100

### Date Ranges

ISO 8601 format:
```
?startDate=2024-11-01&endDate=2024-11-30
```

### Sorting (Not Yet Implemented)

Reserved for future:
```
?sort=date&order=desc    # Sort by date descending
?sort=amount&order=asc   # Sort by amount ascending
```

### Searching (Not Yet Implemented)

Reserved for future:
```
?q=coffee                # Search transactions for "coffee"
```

---

## Status Code Guidelines

### Success Codes

- **200 OK:** Request succeeded, returning data
  - GET requests (retrieve resource)
  - PUT requests (update resource)
  - POST actions (dismiss, track, undismiss)

- **201 Created:** Resource successfully created
  - POST requests creating new resources
  - Returns created resource with ID

- **204 No Content:** Request succeeded, no body returned
  - DELETE requests (successful deletion)

### Client Error Codes

- **400 Bad Request:** Validation failed
  ```json
  {
    "error": "Validation error",
    "details": {
      "amount": "Amount must be a positive number",
      "category_id": "Category does not exist"
    }
  }
  ```

- **401 Unauthorized:** Missing or invalid authentication
  ```json
  { "error": "Unauthorized" }
  ```

- **403 Forbidden:** Authenticated but not allowed
  ```json
  { "error": "Cannot delete predefined categories" }
  ```

- **404 Not Found:** Resource doesn't exist
  ```json
  { "error": "Transaction not found" }
  ```

- **409 Conflict:** Resource conflict (duplicate)
  ```json
  { "error": "Category name already exists" }
  ```

### Server Error Codes

- **500 Internal Server Error:** Unexpected error
  ```json
  {
    "error": "Internal server error",
    "details": "Contact support if this persists"
  }
  ```

**Note:** Never expose stack traces or sensitive error details in production.

---

## Authentication Requirements

### Protected Routes

**All API routes require authentication** except:
- `/api/auth/*` (authentication itself)

### Auth Implementation

Routes check authentication using:
```typescript
import { getUser } from '@/lib/auth/server';

const user = await getUser();
if (!user) {
  return NextResponse.json(
    { error: 'Unauthorized' },
    { status: 401 }
  );
}
```

### Auth Flow

1. User authenticates via Supabase (email/password or OAuth)
2. Supabase sets auth cookies
3. Server reads cookies via `getUser()`
4. User ID passed to business logic for authorization

### Authorization

- Resources (transactions, categories, insights) are **user-scoped**
- Database queries filter by `user_id`
- Row Level Security (RLS) in Supabase enforces access control
- Attempting to access another user's resource returns 404 (not 403, to avoid information disclosure)

---

## Error Handling

### Error codes: what a person reads (Phase B, 2026-12-10)

A route's error `message` is English, for logs and for whoever calls the API. **No
screen shows it.** The route also sends a stable `code`, and the screen shows that
code's message in the reader's language.

- **In a route:** `errorBody('GOAL_NOT_FOUND', 'Not found')`, or `flatErrorBody(...)`
  in the older routes whose `error` is a string. Codes and their messages are listed
  once, in `src/lib/errors/errorCodes.ts`.
- **On a screen:** `throw await apiErrorFrom(response)`, then show
  `errorText(error, fallback)` from `useErrorText()`. An unknown code, a response
  without one and the browser's own "Failed to fetch" all give the fallback.
- **Form validation:** build the zod schema with the form's translator (see
  `GoalForm`).

Lint blocks the old way ("Raw error text"), and `src/lib/errors/__tests__/` checks
that every code has its message in both languages and that the routes behind these
screens send one.

### Silent catches (no-silent-catch, 2026-12-16)

Every `catch`, and every `.catch(callback)`, in product code must rethrow,
return the error, tell the person (toast / setError / ...), or log it
(`logger.warn(tag, '[CODE] context', error)`; the error as an object, never
`error.message`). A catch that deliberately does none of these carries
`// swallow-ok: <a reason a reviewer can check against the code>` inside it; a
swallow-ok without a real reason fails too. `npm run lint` enforces this at 0
(rule: `scripts/ci/eslint-rules/no-silent-catch.js`, self-tested in every product
directory).

**Its 0 is not full coverage.** Code inside a string is outside its reach: the
inline appearance `<script>` in `src/app/layout.tsx` is handled by hand and
guarded by `src/app/__tests__/layout-inline-script-catches.test.ts`. Tests,
test-utils and `__mocks__` are out of scope. And the rule proves only that a
failure is not silent, not that the handling is right.

### Degradation Policy (query failures vs. missing data)

> Adopted at the epic-14 retrospective (2026-07-02) after the "fabricated numbers
> on failure" defect class recurred in the 14-3 AND 14-4 code reviews. New specs
> should cite this table instead of re-deriving the rules in review.

**The rule: never fabricate a number.** When an input is unavailable, a feature
may hide, say "unknown", or fail — but it must never render a value computed
from silently-zeroed inputs (e.g. `spent: 0` → "leaves your full budget",
`income 0 − expenses 0 − price` → a red fake balance, a query error rendered as
"you have no spending history").

| Situation | Correct behavior | Wrong behavior | Precedent |
|---|---|---|---|
| **Core input query ERRORS** (the feature is meaningless without it) | Return **500**; the client shows its error alert; SWR `keepPreviousData` keeps stale data rendering through transient failures | Returning 200 with an "empty" payload — it lies ("no history") and poisons the SWR cache | what-if history query (14-4 review) |
| **Optional enrichment query ERRORS** (feature works without it) | Degrade that enrichment to `null`/`[]` with a `logger.warn`; everything else renders | Failing the whole endpoint, or building the enrichment from partial inputs | wishlist budgets/goals/plan; forecast `category_budgets` (unapplied-migration safety) |
| **Enrichment input is partially unavailable** (e.g. spend query failed but limits loaded) | Suppress the derived field entirely (`null`) | Computing it with the missing part as 0 (`spent: 0` → confidently wrong) | wishlist `spendKnown` flag (14-3 review) |
| **Data is genuinely EMPTY** (new user, nothing recorded) | Honest empty state (`hasData: false` / empty list) with helpful copy | An error state, or a zeroed dashboard | what-if `hasData`; progressive-disclosure cards |
| **A value is unknowable for this row** (e.g. projection for a purchased wishlist item) | Type the field nullable and send `null`; UI omits the line | Sending a stale/hypothetical number the client must know to ignore | `month_balance_after: number \| null` (14-3 review) |
| **Client-side fetch/render** | Fetchers throw on `!res.ok`; error UI only when nothing is cached (stale-through-error) | Rendering an error payload as data; hiding cached data because a background revalidation failed | useBudgets/useWishlist/useWhatIf; BudgetHealthCard |

Checklist for new endpoints: label every input **core** or **enrichment**;
core error → 500, enrichment error → warn + null; partial enrichment → null,
never zero-filled; empty ≠ error; nullable types for unknowable fields.

### Client-Side Error Handling

```typescript
try {
  const response = await fetch('/api/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(transaction)
  });

  if (!response.ok) {
    throw await apiErrorFrom(response); // carries the code, see "Error codes" above
  }

  const { data } = await response.json();
  return data;
} catch (error) {
  console.error('Failed to create transaction:', error);
  toast({
    title: t('failedToSave'),
    description: errorText(error),
    status: 'error'
  });
}
```

### Server-Side Error Handling

**Reading a request body (2026-12-16).** Use `readJsonBody(request)` from
`src/lib/http/readJsonBody.ts`, never `request.json().catch(() => null)`. A body that
is not JSON gets `400` with the stable code `INVALID_JSON` (`invalidJsonResponse()`,
nested or `'flat'` shape to match the route). `{ optional: true }` accepts a request
with no body at all, but a body that is sent must still be JSON. Only a parse error
becomes `INVALID_JSON`; anything else is rethrown to the route's own `catch`.
`src/app/api/__tests__/invalid-json-body.test.ts` finds every handler that reads a
body, sends each one malformed JSON, and fails if any route goes back to
`.json().catch(`. In the browser, `readResponseJson(response)` from
`src/lib/http/readResponseJson.ts` is the one place where a response that is not
JSON becomes `null`.

```typescript
export async function POST(request: Request) {
  try {
    // Auth check
    const user = await getUser();
    if (!user) {
      return NextResponse.json(
        errorBody('UNAUTHORIZED', 'Unauthorized'),
        { status: 401 }
      );
    }

    // Parse request: a body that is not JSON is a 400 INVALID_JSON, never "nothing"
    const read = await readJsonBody(request);
    if (!read.ok) return invalidJsonResponse();
    const body = read.body;

    // Validate
    if (!body.amount || body.amount <= 0) {
      return NextResponse.json(
        errorBody('AMOUNT_NOT_POSITIVE', 'Amount must be a positive number'),
        { status: 400 }
      );
    }

    // Business logic
    const transaction = await createTransaction(user.id, body);

    return NextResponse.json(
      { data: transaction, message: 'Transaction created' },
      { status: 201 }
    );
  } catch (error) {
    console.error('Transaction creation failed:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
```

---

## Best Practices

### API Design

1. **Be Consistent:** Follow the naming pattern religiously
2. **Use Proper HTTP Methods:** GET (read), POST (create), PUT (update), DELETE (delete)
3. **Version Your API:** Add `/v1` prefix if breaking changes needed (future)
4. **Return Meaningful Errors:** Clients need context to fix issues
5. **Validate Early:** Check auth and validation before expensive operations

### Performance

1. **Pagination:** Always paginate list endpoints (default limit: 50)
2. **Caching:** Consider SWR/React Query client-side caching
3. **Database Indexes:** Ensure queries are indexed (user_id, created_at, etc.)
4. **Rate Limiting:** Implement rate limiting for public endpoints (Upstash Redis)

### Security

1. **Never Trust Client Input:** Always validate and sanitize
2. **Use Parameterized Queries:** Prevent SQL injection (Supabase handles this)
3. **RLS Enabled:** Supabase Row Level Security enforces access control
4. **No Secrets in Responses:** Never return passwords, API keys, etc.
5. **CORS Configured:** Only allow requests from your domain

---

---

## Scheduled Work (cron) — Observability

> Adopted 2026-09-23, after `generate-insights` and `subscription-detect` were
> BOTH found to have been dead in production for months without anyone noticing.
> New scheduled work should cite this section instead of re-deriving it.

**The rule: a job whose healthy state produces the same signal as its dead state
cannot be monitored.**

This is stronger than "the gate might be wrong". A conditional early return in
scheduled work does not merely risk a bug — it destroys the observability of the
job it guards. `generate-insights` was scheduled daily and returned
`{ skipped: true }` unless `getUTCDate() === 1`, so 29 days in 30 its healthy
output was "did nothing". When it stopped firing altogether, the logs, the
database and the response were **identical to healthy operation**. That is why it
went unnoticed for months, and it is why the absence of rows in
`detected_subscriptions` was ambiguous for a week rather than a finding on day
one.

Applies to any conditional early return in scheduled work, not just cron date
gates.

| Situation | Correct | Wrong | Precedent |
|---|---|---|---|
| The job is cheap and idempotent | Run it **every** scheduled tick, no gate. Its output is then evidence that it ran. | A period gate whose "skipped" path is indistinguishable from a dead job | `subscription-detect`, 2026-09-23 |
| The job is genuinely expensive or churns state | Gate it, but the gate must leave a **distinguishable trace** — a marker row, a timestamp, a counter — AND the spec must name **what reads that trace**, or state that nothing does and that this is the gap | Emitting a trace and stopping there. A trace nobody reads is a log, not observability | `generate-insights`: hp-8's marker did distinguish "ran" from "never ran", and nothing read it for months |
| The schedule is longer than daily | Use a **daily** expression and derive the period inside the route. Non-daily cron expressions have not been observed to fire on this plan (see `docs/cron-schedule.md`) | A weekly/monthly cron expression | `weekly-digest` computes an ISO-week key internally and works; `subscription-detect` used `0 2 * * 0` and never fired |

**Corollary — verify by effect, and check whether the check consumes its
evidence.** A scheduled job is verified by the rows it writes, never by a green
deploy. And before running such a check, confirm it is read-only: the natural way
to test `subscription-detect` was to call `detectSubscriptions`, which upserts
into the very table whose emptiness was the evidence. Some verifications consume
their own evidence, and those need a read-only path built first.

**Corollary — a shorter period is a shorter feedback loop.** Dropping
`subscription-detect` to daily did not only fix it; it changed the time to learn
whether the fix worked from "wait until Sunday" to "tomorrow". When choosing a
schedule, the diagnosis speed it buys is part of the decision, not a side effect.

### A TRACE NOBODY READS IS A LOG, NOT OBSERVABILITY

The middle row above is the one that will be satisfied cheaply and wrongly, so it
is worth being explicit about how.

`generate-insights` already had a distinguishable trace. hp-8's
`insights_last_generated_at` advances only on a real run, so "ran and skipped"
was always tellable from "never ran" — the information existed in the database
for months while the job was dead. Nobody read it. It took a user reporting an
empty page, and then a deliberate query, to surface what the marker had been
recording all along.

So emitting a marker does not discharge this convention. **Name the reader.** One
of:

- an alert or check that fails when the trace goes stale (nothing in this repo
  does this today);
- a scheduled review with a stated cadence and owner;
- or an explicit admission in the spec that nothing reads it, and that the job's
  death will therefore be found by a user rather than by us.

**THIS REPO IS CURRENTLY IN THE THIRD CATEGORY, FOR EVERY SCHEDULED JOB.** There
is no staleness alerting on `insights_last_generated_at`, on `weekly_digests`, or
on `detected_subscriptions`. Both cron failures this project has found were found
by hand, after a user noticed, weeks late. That is the honest state and it is
written here rather than left implied, because a convention that stops short of
naming a reader produces exactly the failure it was written about — with a trace,
and with the convention honoured.

Filed as follow-up work, not solved here. The gate audit (every gate asked "can
this fail, and has it") is the natural place for it.

---

**Questions?** Check [architecture documentation](architecture.md) or ask in team chat.
