# Testing Guidelines

> ## READ THIS FIRST: knowledge here travels only when something mechanical carries it
>
> A shared helper, a lint rule, a CI step, a factory that throws on an absence
> question. **Comments, docs and guideline entries — this document included —
> have a measured travel rate of approximately zero**, over thirteen observed
> instances, several of them written by the person who then failed to apply
> them.
>
> The thirteenth is the clearest. `.github/workflows/test-order.yml:128` reads
>
> ```yaml
> run: set -o pipefail && npm run test:order 2>&1 | tee jest-run.log
> ```
>
> — written this month, precisely so that piping jest's output does not replace
> jest's exit status with `tee`'s. Weeks later a local verification command read
> every gate's exit code through `| tail`, turned a failing `tsc` and a failing
> Prettier into passes, and pushed a red tree. Same defect, same remedy already
> written, forty lines away, in a file edited by the same people the same month.
> The line did not travel, because a line in a workflow carries nothing to a
> shell somewhere else.
>
> **So every class closed here gets asked one question: WHAT MECHANISM CARRIES
> THIS?** If the honest answer is "a guidelines entry", the class is not closed.
> Write the entry anyway — but as the footnote, never the remedy.
>
> That applies to everything below. Read the rest of this file as the record of
> what was learned, not as protection against learning it again.

This document outlines testing standards, patterns, and best practices for the Smart Budget Application.

## Table of Contents

- [Testing Philosophy](#testing-philosophy)
- [Test Types](#test-types)
- [Test File Organization](#test-file-organization)
- [Testing Tools and Setup](#testing-tools-and-setup)
- [Mocking Strategies](#mocking-strategies)
- [Local means local](#local-means-local)
- [Browser Tests (Playwright)](#browser-tests-playwright)
- [Writing Good Tests](#writing-good-tests)
- [Coverage Expectations](#coverage-expectations)
- [Running Tests](#running-tests)
- [Common Testing Patterns](#common-testing-patterns)

## Testing Philosophy

Our testing approach prioritizes:

1. **Behavior over Implementation**: Test what the code does, not how it does it
2. **User-Centric Testing**: Test from the user's perspective using semantic queries
3. **Maintainability**: Write tests that are resilient to refactoring
4. **Fast Feedback**: Keep tests fast to encourage frequent execution
5. **Confidence**: Focus on critical paths and edge cases that matter

## Test Types

### Unit Tests

Test individual functions, utilities, and business logic in isolation.

**When to Write:**
- Pure functions and utilities
- Business logic (calculations, validations, transformations)
- Service layer functions
- Helper functions

**Example:**
```typescript
// __tests__/lib/utils/formatters.test.ts
import { formatCurrency, formatDate } from '@/lib/utils/formatters';

describe('formatCurrency', () => {
  it('formats positive amounts with currency symbol', () => {
    expect(formatCurrency(1234.56)).toBe('$1,234.56');
  });

  it('formats negative amounts with minus sign', () => {
    expect(formatCurrency(-1234.56)).toBe('-$1,234.56');
  });

  it('rounds to 2 decimal places', () => {
    expect(formatCurrency(10.999)).toBe('$11.00');
  });
});
```

### Component Tests

Test React components in isolation with mocked dependencies.

**When to Write:**
- UI components
- Forms and validation
- User interactions
- Conditional rendering
- Accessibility features

**Example:**
```typescript
// __tests__/components/CategoryBadge.test.tsx
import { render, screen } from '@testing-library/react';
import { CategoryBadge } from '@/components/CategoryBadge';

describe('CategoryBadge', () => {
  const mockCategory = {
    id: '1',
    name: 'Groceries',
    color: '#FF6B6B',
    icon: 'shopping_cart',
  };

  it('renders category name', () => {
    render(<CategoryBadge category={mockCategory} variant="badge" />);
    expect(screen.getByText('Groceries')).toBeInTheDocument();
  });

  it('applies category color to badge background', () => {
    render(<CategoryBadge category={mockCategory} variant="badge" />);
    const badge = screen.getByText('Groceries').closest('span');
    expect(badge).toHaveStyle({ backgroundColor: '#FF6B6B' });
  });

  it('renders icon when provided', () => {
    render(<CategoryBadge category={mockCategory} variant="badge" />);
    expect(screen.getByText('shopping_cart')).toBeInTheDocument();
  });
});
```

### Integration Tests

Test interactions between multiple components or API routes.

**When to Write:**
- API route handlers
- Multi-component workflows
- Data fetching and mutations
- Authentication flows

**Example:**
```typescript
// __tests__/app/api/transactions/route.test.ts
import { POST } from '@/app/api/transactions/route';
import { createMocks } from 'node-mocks-http';

describe('POST /api/transactions', () => {
  it('creates a new transaction successfully', async () => {
    const { req } = createMocks({
      method: 'POST',
      body: {
        amount: 50.00,
        description: 'Groceries',
        category_id: 'cat-123',
        transaction_type: 'expense',
      },
    });

    const response = await POST(req as any);
    const data = await response.json();

    expect(response.status).toBe(201);
    expect(data.data).toHaveProperty('id');
    expect(data.message).toBe('Transaction created successfully');
  });

  it('returns 400 for invalid amount', async () => {
    const { req } = createMocks({
      method: 'POST',
      body: {
        amount: -10, // Invalid: negative amount
        description: 'Test',
        category_id: 'cat-123',
      },
    });

    const response = await POST(req as any);
    expect(response.status).toBe(400);
  });
});
```

## Test File Organization

Tests mirror the source directory structure under `__tests__/`:

```
__tests__/
├── app/
│   ├── api/
│   │   ├── transactions/
│   │   │   └── route.test.ts
│   │   └── categories/
│   │       └── route.test.ts
│   └── (pages)/
│       └── dashboard/
│           └── page.test.tsx
├── components/
│   ├── CategoryBadge.test.tsx
│   ├── StatCard.test.tsx
│   └── transactions/
│       └── FilterBreadcrumbs.test.tsx
└── lib/
    ├── services/
    │   └── insightsService.test.ts
    └── utils/
        └── formatters.test.ts
```

**Naming Convention:**
- Test files: `[filename].test.ts` or `[filename].test.tsx`
- Test setup: `setupTests.ts`
- Test utilities: `testUtils.tsx`, `mockData.ts`

## Testing Tools and Setup

### Core Testing Libraries

- **Jest**: Test runner and assertion library
- **React Testing Library**: Component testing utilities
- **@testing-library/jest-dom**: Custom matchers for DOM assertions
- **@testing-library/user-event**: Simulates user interactions

### Setup Files

**jest.config.ts:**
```typescript
const config = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/**/*.stories.tsx',
  ],
};
```

**jest.setup.ts:**
```typescript
import '@testing-library/jest-dom';

// Mock Next.js router
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/test-path',
}));

// Mock Supabase client
jest.mock('@/lib/supabase/client', () => ({
  createClient: jest.fn(),
}));
```

## Mocking Strategies

### Mocking Supabase Client

```typescript
import { createClient } from '@/lib/supabase/client';

// Mock the module
jest.mock('@/lib/supabase/client');

describe('My Test', () => {
  const mockSupabase = {
    from: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    delete: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    single: jest.fn(),
    auth: {
      getUser: jest.fn(),
    },
  };

  beforeEach(() => {
    (createClient as jest.Mock).mockReturnValue(mockSupabase);
  });

  it('fetches transactions from Supabase', async () => {
    mockSupabase.single.mockResolvedValue({
      data: { id: '1', amount: 50 },
      error: null,
    });

    // Your test code here
  });
});
```

### Mocking SWR Data Fetching

```typescript
import useSWR from 'swr';

jest.mock('swr');

describe('Component with SWR', () => {
  it('displays loading state', () => {
    (useSWR as jest.Mock).mockReturnValue({
      data: undefined,
      error: undefined,
      isLoading: true,
    });

    render(<MyComponent />);
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
  });

  it('displays data when loaded', () => {
    (useSWR as jest.Mock).mockReturnValue({
      data: { transactions: [{ id: '1', amount: 50 }] },
      error: undefined,
      isLoading: false,
    });

    render(<MyComponent />);
    expect(screen.getByText('$50.00')).toBeInTheDocument();
  });
});
```

### Mocking Next.js Router

```typescript
import { useRouter } from 'next/navigation';

jest.mock('next/navigation');

describe('Navigation Test', () => {
  const mockPush = jest.fn();

  beforeEach(() => {
    (useRouter as jest.Mock).mockReturnValue({
      push: mockPush,
      replace: jest.fn(),
      back: jest.fn(),
    });
  });

  it('navigates to dashboard on button click', () => {
    render(<MyComponent />);
    fireEvent.click(screen.getByRole('button', { name: /dashboard/i }));
    expect(mockPush).toHaveBeenCalledWith('/dashboard');
  });
});
```

### Mocking Chakra UI Toast

```typescript
import { useToast } from '@chakra-ui/react';

jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: jest.fn(),
}));

describe('Toast Test', () => {
  const mockToast = jest.fn();

  beforeEach(() => {
    (useToast as jest.Mock).mockReturnValue(mockToast);
  });

  it('shows success toast on save', async () => {
    render(<MyForm />);
    fireEvent.click(screen.getByRole('button', { name: /save/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({
        title: 'Success',
        status: 'success',
        duration: 3000,
      });
    });
  });
});
```

## Local means local

On 2026-12-11 a script that was meant to look at a local app signed in on
**production**. Only one request got out, and it was refused, but nothing in the
tooling would have stopped the next one.

**Where the production address came from.** `.env.local` holds the live project's
Supabase address, its secret key and its Redis. Next.js reads that file by itself:

| Command | Reads `.env.local`? |
|---|---|
| `next dev` (`npm run dev`) | yes, unless a variable is already set in the environment |
| `next build` | yes, and it **writes the address into the built code** |
| `next start` | yes, but the address in the code is the one from the build. Setting another one in the environment changes nothing, and that is what happened. |
| `npm test` | no: Next skips the file in test mode, and `jest.setup.js` sets a made-up address |
| `npm run test:rls` | no: its own variables, checked by `scripts/rls-preflight.mjs` |

**What enforces it now** (`scripts/local-only/guard.mjs`):

- `GET /api/health/backend` says which backend a running app was **built** for. The
  scripts below ask it first and refuse anything whose parsed host is not exactly
  `127.0.0.1`, `localhost` or `[::1]`.
- The local stack runs production's service versions (`supabase/service-versions.json`;
  `node scripts/ci/service-versions.mjs write`, then restart the stack). See
  `docs/schema-drift-check.md`.
- `npm run dev:local` starts the app on the local stack. It empties every variable of
  `.env.local` by name, and refuses a port that is already in use.
- `npm run look -- steps.mjs` opens a browser that reaches nothing but this machine:
  requests, WebSockets and service workers. Every run first tries to get out, and stops
  if it can.
- `npm run smoke` is for the live site. Pointed at a local address, it asks first.
  `scripts/performance-benchmark.js` writes insights for every user, so it only runs
  against a local app. `npm run benchmark` uses the blocked browser.
- `scripts/__tests__/local-only-guard.test.ts` runs the real scripts against an app that
  says "production", and fails if a script that drives a browser does not use the guard.

## Browser Tests (Playwright)

Jest and jsdom cannot catch a page that fails to render. A build compiles; it
does not render, and jsdom has no server and no layout engine. `/dashboard`
returned **HTTP 500 on every authenticated render** while lint, type-check, jest
and the build were all green (hp-13). Browser tests are the only instrument for
that class.

`scripts/smoke-routes.ts` is the working example — authenticated, read-only,
run against the deployed app by the `Tests` workflow. Read it before writing
another one.

### Four traps, all of which cost real time here

**1. `fill()` before hydration silently does nothing.**

The login submit button is `isDisabled={!email || !password}`, bound to React
state. Playwright's `fill()` sets the DOM value and dispatches input events —
but if React has not hydrated yet, nothing is listening, state never updates,
and the button stays disabled **forever**. `click()` then waits out its whole
timeout on an element that will never become actionable.

This **passed locally and hung against production**: fast local hydration hid it.
Anything bound to React state has this problem, not just this button.

```ts
await field.fill(value);
// Then WAIT for the state-derived effect, and re-fill if hydration lost the race.
await page.waitForFunction(() => {
  const b = document.querySelector('form button[type="submit"]');
  return b instanceof HTMLButtonElement && !b.disabled;
}, undefined, { timeout: 10_000 });
```

**2. Error-page markers can ship in every healthy page.**

`"This page could not be found"` is bundled into **every** page by Next, so using
it as a failure marker failed all seven routes on a perfectly healthy build. That
is the mirror image of a vacuous guard — a check that can never *pass*. It is the
worse kind, because a permanently red check gets deleted, and the discipline goes
with it.

**Verify every marker against a known-good 200 page before trusting it.** A 404
belongs to the status assertion anyway.

**3. A 200 does not mean you are where you asked to be.**

If the session silently fails, every route redirects to `/login`, which returns
200. The run goes green having tested nothing. Assert the landed pathname, not
just the status.

**4. Unauthenticated checks miss authenticated bugs.**

Unauthenticated `/dashboard` returns 307; the 500 only appeared once signed in. A
smoke test asserting "200 or 3xx" would have stayed green for that bug's entire
life.

### Constraints on the QA account

It has a second driver — a local Playwright session someone else may be running
at the same time.

- **Read-only.** Navigate and assert; never create, edit or delete. Two agents
  writing to one account is a race. Navigation is safe: insight generation is the
  destructive path and is reachable only from `/api/insights/generate` and from
  `checkAndTriggerForTransactionCount`, called inside **POST** at
  `src/app/api/transactions/route.ts`.
- **Structural invariants only.** Assertions must hold on an empty account and a
  full one. "Renders 200 with no error boundary" survives someone deleting
  everything; "shows the transactions list" does not.
- **No sign-out or session revocation on teardown** — it would kick a concurrent
  local session out mid-run. Closing the browser is the whole teardown.
- **429 is not a failure.** Only `/api/insights/generate` is rate limited here,
  and Supabase rate-limits its own auth endpoints. "Too many requests right now"
  is not "the app is broken", and failing on it manufactures the false red that
  gets the check disabled.
- **Credentials come from `${{ secrets.* }}`**, never inline, and never printed.
  Truncate Playwright errors before logging them: a `fill()` failure can carry
  its argument, which is the password.

## Writing Good Tests

### Use Semantic Queries

Prefer queries that reflect how users interact with your app:

**Good:**
```typescript
screen.getByRole('button', { name: /submit/i });
screen.getByLabelText(/email address/i);
screen.getByText(/welcome back/i);
screen.getByPlaceholderText(/search transactions/i);
```

**Avoid:**
```typescript
screen.getByTestId('submit-btn'); // Use only as last resort
container.querySelector('.submit-button'); // Too implementation-specific
```

### Test Behavior, Not Implementation

**Good:**
```typescript
it('allows user to add a transaction', async () => {
  render(<TransactionForm />);

  // User actions
  await userEvent.type(screen.getByLabelText(/amount/i), '50.00');
  await userEvent.type(screen.getByLabelText(/description/i), 'Groceries');
  await userEvent.click(screen.getByRole('button', { name: /save/i }));

  // Verify outcome
  expect(screen.getByText(/transaction saved/i)).toBeInTheDocument();
});
```

**Avoid:**
```typescript
it('calls handleSubmit when form is submitted', () => {
  const handleSubmit = jest.fn();
  render(<TransactionForm onSubmit={handleSubmit} />);

  fireEvent.submit(screen.getByRole('form'));

  expect(handleSubmit).toHaveBeenCalled(); // Tests implementation detail
});
```

### Test Edge Cases and Error States

```typescript
describe('TransactionList', () => {
  it('displays empty state when no transactions', () => {
    render(<TransactionList transactions={[]} />);
    expect(screen.getByText(/no transactions yet/i)).toBeInTheDocument();
  });

  it('displays error message on fetch failure', () => {
    (useSWR as jest.Mock).mockReturnValue({
      data: undefined,
      error: new Error('Network error'),
      isLoading: false,
    });

    render(<TransactionList />);
    expect(screen.getByText(/failed to load/i)).toBeInTheDocument();
  });

  it('handles large transaction amounts correctly', () => {
    const transaction = { amount: 999999.99, description: 'Big expense' };
    render(<TransactionItem transaction={transaction} />);
    expect(screen.getByText('$999,999.99')).toBeInTheDocument();
  });
});
```

### Write Descriptive Test Names

**Good:**
```typescript
it('displays validation error when amount is negative');
it('disables submit button while form is submitting');
it('filters transactions by selected category');
```

**Avoid:**
```typescript
it('works correctly');
it('test form validation');
it('should work');
```

### Use Arrange-Act-Assert Pattern

```typescript
it('updates transaction when edit form is submitted', async () => {
  // Arrange
  const transaction = { id: '1', amount: 50, description: 'Original' };
  const onUpdate = jest.fn();
  render(<EditTransactionForm transaction={transaction} onUpdate={onUpdate} />);

  // Act
  await userEvent.clear(screen.getByLabelText(/description/i));
  await userEvent.type(screen.getByLabelText(/description/i), 'Updated');
  await userEvent.click(screen.getByRole('button', { name: /save/i }));

  // Assert
  expect(onUpdate).toHaveBeenCalledWith({
    ...transaction,
    description: 'Updated',
  });
});
```

### Clean Up After Tests

```typescript
describe('Component with subscriptions', () => {
  let unsubscribe: jest.Mock;

  beforeEach(() => {
    unsubscribe = jest.fn();
    mockSupabase.channel.mockReturnValue({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn().mockReturnValue({ unsubscribe }),
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = render(<MyComponent />);
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
```

## Coverage Expectations

### Coverage Targets

- **New Code**: Aim for **90% coverage** on new files and features
- **Critical Paths**: 100% coverage for authentication, payment, data mutations
- **Baseline**: Maintain at least **30-40% overall coverage** across the codebase
- **Legacy Code**: Improve coverage incrementally when modifying existing files

### What to Prioritize

**High Priority:**
- Business logic and calculations
- API routes and data mutations
- Authentication and authorization
- Form validation
- Error handling
- Critical user flows

**Lower Priority:**
- UI styling and layout
- Simple presentational components
- Third-party library wrappers
- Configuration files

### Coverage Reports

View coverage reports after running tests:

```bash
npm run test:coverage
```

Reports are generated in `coverage/`:
- `coverage/lcov-report/index.html` - Interactive HTML report
- `coverage/lcov.info` - LCOV format for CI/CD integration

## Running Tests

### Commands

```bash
# Run all tests
npm test

# Run tests in watch mode (re-runs on file changes)
npm run test:watch

# Run tests with coverage report
npm run test:coverage

# Run specific test file
npm test -- CategoryBadge.test.tsx

# Run tests matching a pattern
npm test -- --testNamePattern="validates form"

# Run tests for changed files only
npm test -- --onlyChanged
```

### Debugging Tests

**Run tests with Node debugger:**
```bash
node --inspect-brk node_modules/.bin/jest --runInBand
```

**Add debugging output:**
```typescript
import { screen, debug } from '@testing-library/react';

it('my test', () => {
  render(<MyComponent />);

  // Print entire DOM tree
  debug();

  // Print specific element
  debug(screen.getByRole('button'));
});
```

### CI/CD Integration

Tests run automatically on:
- Every commit (via GitHub Actions)
- Pull request creation
- Pre-deployment checks

**GitHub Actions Workflow:**
```yaml
- name: Run Tests
  run: npm test -- --coverage --ci

- name: Upload Coverage to Codecov
  uses: codecov/codecov-action@v3
```

## Common Testing Patterns

### Testing Forms

```typescript
it('validates required fields on submit', async () => {
  render(<TransactionForm />);

  // Submit empty form
  await userEvent.click(screen.getByRole('button', { name: /submit/i }));

  // Check for validation errors
  expect(screen.getByText(/amount is required/i)).toBeInTheDocument();
  expect(screen.getByText(/description is required/i)).toBeInTheDocument();
});
```

### Testing Async Operations

```typescript
it('loads and displays transactions', async () => {
  render(<TransactionList />);

  // Wait for loading to finish
  await waitFor(() => {
    expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
  });

  // Verify data is displayed
  expect(screen.getByText('Groceries')).toBeInTheDocument();
});
```

### Testing Accessibility

```typescript
it('has accessible form labels', () => {
  render(<TransactionForm />);

  expect(screen.getByLabelText(/amount/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/description/i)).toBeInTheDocument();
});

it('has proper ARIA attributes', () => {
  render(<ErrorAlert message="Error occurred" />);

  const alert = screen.getByRole('alert');
  expect(alert).toHaveAttribute('aria-live', 'polite');
});
```

### Testing Conditional Rendering

```typescript
it('shows edit button only for transaction owner', () => {
  const ownTransaction = { id: '1', user_id: 'current-user' };
  render(<TransactionItem transaction={ownTransaction} currentUserId="current-user" />);

  expect(screen.getByRole('button', { name: /edit/i })).toBeInTheDocument();
});

it('hides edit button for other users transactions', () => {
  const otherTransaction = { id: '1', user_id: 'other-user' };
  render(<TransactionItem transaction={otherTransaction} currentUserId="current-user" />);

  expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
});
```

---

## Where the tests are, and how to count them

**For any question of the form "how many test files do X", the domain is
`jest --listTests`, not a glob with a path in it.** When the tool has its own
notion of the domain, that notion is authoritative and ours is a guess that
happens to be checkable.

**A scoped search that returns RESULTS gives no signal that its scope was
wrong.** An empty result prompts you to widen; a non-empty one suppresses the
instinct. That is the vacuity problem in the *search* direction rather than the
assertion direction, and it is how the figures below were wrong for a week.

**BEFORE ATTRIBUTING A FAILURE TO A GATE, CHECK THE GATE'S SCOPE. A gate cannot
fail on a file it never reads.** On 2026-11-16 a docs-only pull request went red,
and the confident first diagnosis was Prettier — `test.yml` itself documents that
Prettier is non-idempotent here, and the PR added 68 lines of markdown. Wrong:
`format:check` globs `src/**/*.{js,jsx,ts,tsx,json,css,md}`, so `docs/` is outside
it entirely. That is the third time a `src`-scoped glob has produced a confident
wrong conclusion in this repo, after the 148-vs-155 count and the four jest roots
below.

And read the failing STEP, not the job: the job is called `Run Tests` and runs
five gates, only one of which runs tests. The step that failed was `Install
Playwright browsers`.

**A NON-BLOCKING JOB'S GREEN IS NOT EVIDENCE.** `continue-on-error` at JOB level
makes the job's conclusion `success` whatever its steps did, so the green tick is
a `want` that cannot fail — structurally uninformative, exactly as reading the
`Run Tests` job name as a statement about tests is.

What actually proved the runner pin landed (#100) was the content of the comment
the `Performance benchmarks (non-blocking)` job posted: real millisecond figures
rather than "benchmarks did NOT run". Playwright installed, so the image was not
26.04, so the pin was in effect. That comment exists only because the job was
built to report its FAILURE as a presence — and the same presence turned out to
be the only usable evidence of SUCCESS too. Read a non-blocking job's output, or
you have read nothing.

**AN UNDECLARED INPUT IS STILL AN INPUT, and the ones that bite are the ones not
spelled like versions.** That step failed because `runs-on: ubuntu-latest` had
moved to Ubuntu 26.04, which Playwright 1.57 does not support. Every genuine
dependency in this repo is pinned — the lockfile, the Postgres version, Prettier
through `npm ci`, Playwright itself — because each of them LOOKS like a version.
`runs-on` is a label, so nobody read it as a dependency, and six workflows were on
it.

The argument for pinning was already in the file that broke, three steps above the
failure, in `test.yml`'s formatting step: *"an unpinned formatter gate fails for
reasons nobody can reproduce locally, and then gets disabled."* Written by us,
about Prettier, in the same job. Knowledge that did not travel, because the thing
it should have travelled to did not look like the thing it was written about.

### The measurement, 2026-10-05

`jest --listTests` collects **263** files from **four** top-level roots:

| root | files |
| --- | --- |
| `src/**/__tests__/` | 242 |
| `__tests__/` (repo root) | 15 |
| `scripts/**/__tests__/` | 5 |
| `docs/sprint-artifacts/__tests__/` | 1 |

An earlier note in this file said "two places". It was itself short, by the same
mechanism it was describing.

Corrected counts over jest's domain, where `src/`-scoped greps had reported
`158 / 0 / 148`:

| | over jest's 263 |
| --- | --- |
| files calling `clearAllMocks` | **166** |
| files calling `resetAllMocks` | **0** |
| `clearAllMocks` **and** setting a mock implementation | **155** |

155, not 148. It does not change the decision — 155 and 148 rank identically —
but it was wrong in a known direction and only a file-location correction
surfaced it.

### A `.test.tsx` that has never run

`src/lib/test-utils/__examples__/ExampleComponent.test.tsx` is **not collected**.
`testMatch` is `**/__tests__/**/*.test.ts(x)`, and `__examples__` is not
`__tests__`:

```
$ npx jest ExampleComponent
Pattern: ExampleComponent - 0 matches
```

It contains **2 `describe` blocks, 9 `it` blocks and 18 `expect()` calls**, none
of which has ever executed. Its header presents it as documentation of the test
utilities, so the exclusion may well be deliberate — but a file that looks like a
test, is named like a test and contains eighteen assertions is one somebody will
eventually add a real assertion to without noticing it does not run. Either move
it into a `__tests__/` directory or drop the `.test` from its name; both make its
status legible, and the current state does not.

### The sweep's DOMAIN is complete; its SENSITIVITY is not

The `--randomize` order-dependence sweep used `jest` itself, so its domain was
always the full 263 — unlike the hand-rolled greps, it was never path-scoped.

**But a complete domain is not a complete population.** The sweep detects a
load-sensitive race only on the runs where the race is actually lost, and running
the whole suite makes losing *less* likely: under contention each test takes
roughly two to three times as long (614ms vs 276ms, measured on the same test),
which is time the race needs to settle.

The evidence is one test measured twice, with **its own code unchanged between
the two measurements** (`git log` over the file and its component: nothing; the
only source change in the window was a different file):

| instrument | `TransactionEntryModal composer › renders one-tap category chips` |
| --- | --- |
| full-suite sweep, 15 seeds, 2026-10-04 | present at **3** of 15 |
| full-suite sweep, 15 seeds, 2026-10-05 | present at **0** of 15 |
| that file alone, `--randomize --seed=4` | **5 to 9 of 10** |

The full-suite instrument's own detection of this test moved from 3/15 to 0/15
for reasons outside the code. So the figure to quote is not "0 against 9" but
"3-of-15-or-0-of-15, depending on the day, against 6-to-9-of-10" — and the
conclusion is the same but stronger: **the seven suites are a LOWER BOUND on the
population, not the population.**

**TWO EXPLANATIONS FOR THE DISAGREEMENT WERE OFFERED AND BOTH ARE REFUTED.** The
observation is reproducible; the mechanism is not known.

| hypothesis | test | result |
| --- | --- | --- |
| contention — the full suite is slower, so the race settles | full suite with `--maxWorkers=1`, seed 4 | finds the **identical** 22 tests as the parallel run, 0 difference in either direction; the composer file **PASSES**. 51s serial vs ~40s parallel, so contention was modest anyway |
| a single-file run executes **in-band** rather than in a worker, a different environment | composer alone, default vs `--maxWorkers=2`, 10 runs each | 7/10 vs 6/10 — inside the ±1-in-8 resolution |

So: isolated runs of that file fail 6–9 times in 10, and every full-suite
configuration tried — parallel across 15 seeds, serial at one — passes it. The
`Tests` workflow is 25 for 25 green. What the disagreement is *caused* by is
open, and saying so is better than offering a third untested mechanism.

An earlier version of this section said they were the whole population. They are
the whole of what this instrument found.

## Does the NAME claim more than the assertions establish?

Nothing in any toolchain checks a test's name against what it tests, and the name
is what anyone greps when asking "is this covered?". So a name that overreaches
lies in the direction of reassurance, to a reader who has no way to notice.

`useAppearance.test.tsx` had six tests called **"falls back to system for
garbage: X"**. The assertions were true. The code was right — `readAppearance()`
falls back to the *session* preference and only then to `'system'`, which is
deliberate and documented at its declaration, so a user with blocked storage
still sees their click take effect. What was false was **the names**: they
claimed an unconditional fallback while establishing "falls back to system
*given this particular setup*", and the setup was supplied by declaration order.

They now read "...(no session choice)", and the condition they do not cover —
invalid storage **with** a session choice — is asserted separately.

So, while naming a test: **does the name claim more than the assertions
establish?** It is the same shape as every other defect in this session — a claim
true at one scope, read as true at a broader one — arriving in the one place no
tool looks.

## TRAP: `jest.resetModules()` will not fix a module singleton under static imports

It is the obvious reach when a module-level `let` leaks between tests, and the
reason it fails is not obvious. `resetModules()` clears the registry so the *next*
`require` builds a fresh module — but static `import` bindings already evaluated
at the top of the test file keep pointing at the **old** instance. Re-import the
functions dynamically and you now hold two copies: the hook rendered by your
component comes from the stale module, the functions you assert on come from the
fresh one, and they do not share the singleton you were trying to reset.

What works instead: **put the tests that must not see the singleton in their own
file.** Jest gives each test *file* its own registry, so the state starts clean
and nothing in that file sets it. That is why `useAppearance.pure.test.tsx`
exists.

## A test can be TRUE and UNUSABLE, and the suite reports only the first

Two axes, and CI measures one of them:

| axis | question | who notices |
| --- | --- | --- |
| **what the result means** | does this pass establish the property it names? | CI, if the test ever goes red |
| **what the test is usable for** | can this test be run on its own? | nobody, until someone tries |

`jest -t "<one test>"` is what you run while working on that test. CI never does
it, so CI is **structurally blind** to the second axis: a test can be correct,
assert exactly what it claims, pass in the suite forever, and be impossible to
run by itself.

Found in `BalanceFlowHero.period.test.tsx`: five of its ten tests failed when run
individually, with a hard `TypeError`, while the file passed 10/10 as a whole.
They were true and unusable. See that file's header for the mechanism.

### The running count, gathered free

Checking this costs nothing on a file already open, so every order-dependence
diagnosis records it. One file is an anecdote; six would say whether the class is
endemic or a singleton.

**HOW THIS IS MEASURED, because the first version of it was broken twice over.**
`jest -t <name>` takes a **regex**, and a test called
`always mounts MilestoneOverlay (closed) so aria-live ...` has parentheses in it,
so the raw name as a pattern **matched nothing**. A run that matches nothing exits
0 and prints no pass/fail count, so a grep for "failed" found none and the file
was recorded as fully passing. GoalCard was reported as 15 of 15 when it was 14
of 15 — **the vacuity class, inside the measurement of order dependence.**

The measurement now escapes the name and **requires evidence that exactly one
test executed**; a run that cannot be shown to have run the test is reported as
NOT MEASURED, never as a pass. The table below was taken with that version, and
with zero NOT MEASURED results.

| file | unusable alone, before its fix | mechanism | new or repeat? |
| --- | --- | --- | --- |
| `BalanceFlowHero.period.test.tsx` | **5 of 10** | user-event / zag prototype collision | new |
| `useAppearance` (both files) | 0 of 10 | module singleton | new |
| `exchangeRateService.test.ts` | 0 of 21 | unconsumed `...Once` queue **+** persistent implementation | new |
| `OfflineBanner.test.tsx` | **3 of 6** | render before mock, rescued by a leak | new |
| `insightService.generationMarker.test.ts` | 0 of 8 | unconsumed `...Once` queue | **REPEAT** of exchangeRateService |
| `GoalCard.test.tsx` | **1 of 15** | `next/dynamic` component queried synchronously | new |
| `generate-insights.test.ts` (cron) | **7 of 7 — and that is the finding** | persistent implementation after `clearAllMocks`, over a test that establishes nothing | **REPEAT** of exchangeRateService |

Two of the earlier figures — exchangeRateService and generationMarker — were
originally reached *vacuously*, because their names contain `(same currency)` and
`(42703)`. Re-measured properly they give the same answer by a sound route.

### The stopping rule is the repetition rate

Diagnosing one file at a time was right **because the causes were distinct** — six
causes, and no remedy transferable to another file. That argument expires the
moment causes start repeating:

- while each file yields a **new** mechanism, keep diagnosing individually; the
  diagnosis is where the value is;
- once mechanisms **repeat**, the value per diagnosis falls and a batch fix
  becomes right for the repeating class.

**Two repeats in seven files, and both trace to the same file.**
`exchangeRateService` had *two* mechanisms — an unconsumed `...Once` queue and a
persistent implementation — and each has since recurred once:

| class | occurrences | greppable? |
| --- | --- | --- |
| unconsumed `...Once` queue | exchangeRateService, `insightService.generationMarker` | **yes** — a `mockResolvedValueOnce` / `mockRejectedValueOnce` in a test that short-circuits before consuming it |
| persistent implementation after `clearAllMocks` | exchangeRateService, `generate-insights` cron | **partly** — `mockResolvedValue`/`mockImplementation` inside an `it(` in a file whose `beforeEach` calls only `clearAllMocks`, with no restoration |

A third instance of either makes it a search-and-sweep rather than a
seed-and-diagnose. Neither has reached three.

**The seven are done.** What they do *not* establish is that they are the whole
population — see "The size of this item is NOT KNOWN" in
`_bmad-output/implementation-artifacts/deferred-work.md`. The next measurement is
the per-file `--randomize` sample, and the cron file below is the direct argument
for running it.

### The determinant: three inputs, four outcomes — and this section has been wrong three times

**A model corrected three times by its own data is worth more than one that was
right first time and untested**, so the wrong versions are kept here rather than
quietly replaced.

1. *"Only the prototype collision produces the unusable-alone symptom; a leaked
   mock does not prevent running a test by itself."* `OfflineBanner` disproved it
   within a day.
2. The correction implied a leaked mock **does** produce it — but
   `exchangeRateService` (21 of 21 alone) and `OfflineBanner` (3 of 6) share the
   **same** mechanism and have opposite profiles. So the mechanism is not the
   determinant either, and whether the test establishes its own precondition is.
3. That gave a two-input table, and `generate-insights` is the case it cannot
   classify: it established nothing, the default satisfied it, and by the table
   that was the benign `useAppearance` row — yet it failed on three of eight
   randomized seeds. A third input was missing.

#### The statement

> **A test is order-dependent exactly when something outside it can change what
> it relies on.**

The *symptom* then follows from two further facts — whether the default satisfies
it, and whether a neighbour overwrites the default. Three inputs, four outcomes,
and it covers every case measured:

| establishes what it relies on? | default satisfies it? | neighbour overwrites the default? | outcome |
| --- | --- | --- | --- |
| **yes** | — | **yes** | **poisoned** — passes alone, fails in some orders |
| **yes** | — | no | **immune** — the goal |
| no | **no** | — | **unusable alone** — passes only when a neighbour happens to supply it |
| no | **yes** | no | **benign for now** — passes alone and in every order, a false green *waiting* for a neighbour |
| no | **yes** | **yes** | **false green** — passes alone, fails in some orders |

The fourth row is not a fifth outcome: it is the third row's precondition with
nobody yet exercising it. Written as four outcomes because that is what a reader
has to act on — and the "benign for now" row is the one to treat as debt rather
than as fine.

All seven diagnosed suites fall out of it:

| suite | establishes it? | default satisfies it? | neighbour overwrites? | symptom |
| --- | --- | --- | --- | --- |
| `OfflineBanner` | no — renders before mocking | no — bare `jest.fn()` returns `undefined` | — | **3 of 6 alone** |
| `BalanceFlowHero` | no — renders after `userEvent.setup()` patched `focus` | no — zag then cannot patch | — | **5 of 10 alone** |
| `GoalCard` | no — queries a `next/dynamic` child synchronously | no — needs a warm module cache | — | **1 of 15 alone** |
| `useAppearance` (pure) | no — cannot reach the singleton | **yes** — it starts `null` | **no** | 9 of 9 alone, benign for now |
| `generate-insights` (cron) | no — sets up no Supabase mock | **yes** — the global `createClient` default | **YES** | **7 of 7 alone, RED on 3 of 8 seeds** |
| `exchangeRateService` | yes | — | yes | 21 of 21 alone, poisoned |
| `insightService.generationMarker` | yes | — | yes | 8 of 8 alone, poisoned |

**Checkable while writing, which is the point:** does every act in this test
follow the setup that act depends on, *within this test*? If an act depends on
setup the test does not perform, it is relying on a default or on a neighbour —
and only one of those is stable. The three-input table is only for explaining a
failure after the fact; the one-line question is what prevents it.

#### WHY THE LAST ROW MATTERS — and a claim that was WRONG, withdrawn here

Two of the three instruments genuinely miss it:

- the file run **in declaration order** is green, because the victim is declared
  before the tests that overwrite the default;
- the **usable-alone** check is green, and *correctly* green — the test does pass
  by itself.

**The third claim was false and is withdrawn.** It said the full-suite
`--randomize` sweep could not see this row, "because whole-file ordering is
coarser than within-file ordering", and concluded that only per-file
`--randomize` finds it. Measured directly — the pre-fix cron file restored into
the working tree, full suite, same seeds that fail per-file:

| seed | full-suite result |
| --- | --- |
| 3 | **1 failed** — names `should process users if 1st of month` |
| 4 | **2 failed** — the cron test and the composer suite |
| 5 | **1 failed** — names the cron test |
| 9 | **1 failed** — names the cron test (a fourth confirmation, found later while verifying the composer fix on a branch that lacked the cron fix) |

`--randomize` shuffles tests *within* each file, so a full-suite run shuffles the
cron file too. The explanation was invented, and the conclusion drawn from it
does not hold: **per-file `--randomize` has no demonstrated unique catch.**

**What the cron file actually demonstrates is worse.** It *should* have appeared
in the earlier fifteen-seed sweep and did not. The extractor's
truncate-at-the-first-parenthesis bug, which is how `insightService`
`generationMarker` was hidden, does not explain this one — the cron test's name
and describe path contain no parentheses. And the sweep **left no artifact**:
there is no script in the repo, it was ad-hoc shell, so the "union of 6" figure
cannot be reproduced or audited and its absences cannot be explained.

So the honest reading is not "build a finer instrument". It is: **the instrument
already in use was never trustworthy as run, and the first thing to build is a
sweep that leaves a reproducible artifact** — the seed, the command, and the
per-test outcome, written to a file a later run can be diffed against. Any
population estimate before that is a number without a method.

#### A SIXTH CATEGORY: the mock created a pathology production does not have

The determinant above classifies a test by its preconditions and its neighbours.
`TransactionEntryModal.composer` belongs to none of its rows, and the difference
is not a detail — **the test was never unstable because of the code.**

`useTranslations: () => (key) => ...` returns a **fresh function on every
render**. The real hook does not: `use-intl` wraps the translator in `useMemo`
keyed on the Intl context
(`node_modules/use-intl/dist/esm/development/react.js`), so production's `t` is
referentially stable. The component's
`useCallback(..., [transactionType, toast, t])` and its effect keyed on that
callback are correct against the real hook and pathological against the mock.
Combined with a fetch mock returning a fresh `{ data, recent }` per call — a new
`recent` identity forcing another render — the two made a self-sustaining
re-fetch loop: 7 → 9 → 18 → 35 calls in a second, against 4 → 4 → 4 → 4 with one
stable object.

**The remedy is different from every other row.** You do not fix the test's
setup or its ordering. You make the **mock faithful to what it replaces.** The
check an author can actually run, in these words:

> **Does this mock reproduce production's REFERENTIAL behaviour — its
> memoisation, its caching, and its object identity across calls?**

A mock may return different *values* than production; that is what mocks are
for. It must not return different *identities*, because identity is what hook
dependency arrays, `React.memo`, `useMemo` and SWR key comparisons are built on.

**Unfaithful mocks are the NORM here, and latent by default.** 49 of the 50
files that mock `next-intl` return a fresh `t`, and 49 of them are harmless —
because harm needs the second factor. That is the same shape as the
metacharacter-in-a-test-name class: **the population is large, the harmful
subset is small, and only a conjunction makes it bite.** Which means counting
the population tells you almost nothing about the risk, and the only tractable
move is to find the conjunction.

**The conjunction proof is stronger than an ordinary mutation**, and worth
copying as a form. Reverting each factor alone came back 3/3 green; reverting
both came back red with `expected 9, received 21`. A single mutation confirms a
story. Two single-factor mutations plus the pair **rule out both single-factor
explanations**, which is what makes the claim a finding rather than a plausible
account.

#### Search by known shape beats sampling by seed, and this is the receipt

Having the mechanism, the second instance was found by **grep**: files with both
factors. The search returned exactly two, and the second —
`TransactionEntryModal.mobile.test.tsx` — had the guard added with its mocks
**untouched first**, so the instance was confirmed (`expected 8, received 21`)
rather than inferred from looking similar. No seeds, no sampling, deterministic.

That is the bet the chain sweep makes too, and the reason to prefer it: a search
over a known shape finishes and reports a count; a sample over unknown orders
reports a lower bound it cannot close.

#### A guard no mutation can redden should be made detectable or deleted

Fixing the cron file produced two candidate guards, and only one of them was
real. Deleting the `beforeEach` restoration of the default implementation came
back **green** — in declaration order and across eight seeds — because by then
every Supabase-touching test established its own client. So the restoration line
was protecting a test that does not exist yet.

That is a defensible thing to keep and an indefensible thing to keep *silently*:
an assertion nothing can falsify is indistinguishable from one that has stopped
working, which is the whole lesson of the mutation-testing rule above. So the
line got a test of its own — one that sets up nothing and asserts it is handed
the *shared* default client. With that test present, deleting the line reddens on
seven of eight seeds. The guard and the guard's guard are now both falsifiable.

**The general rule: if no mutation reddens it, it is not a guard yet. Either give
it a test that can fail or take it out — do not leave it in as reassurance.**

#### And it is stronger than "fails to protect": it makes a FALSE CLAIM

`--showSeed` sat in the pinned-seed script (#92) for about an hour. Jest prints
the `Seed:` line whenever a seed is in effect, so no mutation could redden the
flag, and removing it changed nothing.

The reason to remove it is not that it failed to protect anything. It is that
**keeping it would imply the check depends on it.** Someone later reads the flag
as load-bearing and preserves it through a refactor that should have dropped it,
or — worse — trusts the check because the flag is there. A component no mutation
can redden does not merely fail to guard; it misstates what the guard rests on,
and that misstatement outlives whoever could have corrected it.

So the disposal is not optional tidying. An unfalsifiable component is a claim,
and an unverified claim in a guard is the thing this document exists about.

#### A mutation result is a delta from a GREEN BASELINE

Stated in full in `docs/schema-drift-check.md` beside the mutation rule, because
it is part of that rule rather than a note next to it: *mutate, confirm red,
restore* is satisfied exactly by a harness that fails identically in every
state. The pinned-seed gate's first harness did, and reported four mutations as
confirmed while testing nothing. Run the baseline first; a red baseline is an
abort, not a result.

### The mechanisms, for reference

The prototype collision IS bounded and closed. Render-before-mock is not.

Three of its six tests rendered the component and *then* set
`jest.spyOn(...).mockReturnValue(...)`. The file's factory is
`useOnlineStatus: jest.fn()` — no implementation — so the first render
destructured `undefined` and threw. They passed only because `clearAllMocks()`
leaves implementations alive and an earlier test had set one. Run individually,
**all three failed**. A leaked mock produces the symptom perfectly well, whenever
a test renders before establishing its own mock.

So the two mechanisms found so far are:

| mechanism | bounded? |
| --- | --- |
| user-event / zag prototype collision | **yes, and closed.** It needs *both* `userEvent.setup()` (which patches `HTMLElement.prototype.focus` as a getter) *and* a component mounting `@zag-js/focus-visible`, reachable in this tree only via Chakra's `use-radio` and `use-checkbox`. Measured 2026-10-06: **4 of 264 files call `userEvent.setup()`**; the other three render no radio, checkbox or switch; all four clean over four seeds. **One file, fixed.** |
| render-before-mock, rescued by a leaked implementation | **no.** Any file whose mock factory supplies no implementation can do this, and nothing bounds that by a one-line search. |

**So the usable-alone count is not purely measuring mechanism, and the question
is not closed.** The instrument that finds this second kind is per-file
`--randomize`, which is also what found it — so the sweep worth sampling is that
one, not file-level or test-level isolation.

**This is also why a file-level isolation sweep would not have found it.**
BalanceFlowHero passes as a whole file; only `-t` on a single test fails. A
60-invocation file-level sample returned 0 findings, which was the right answer
to the wrong question.

## The malformed-chain class: swept by search, 2026-10-29

A chain mock that stops short of a method the production code calls makes that
call throw `TypeError: <chain> is not a function`. Five occurrences before this
sweep, which is past the threshold set for the `...Once` class at three, so it
was swept by **search over the known shape** rather than by further seeds.

### The counts, reported before anything was fixed

| | |
| --- | --- |
| files using `mockReturnThis` | 35 (263 occurrences) |
| of those, supabase-style chain mocks | 23 |
| chain-mock files with testable chains | 18 |
| tests in them | 259 |
| **confirmed** instances, measured | **1** |

The one confirmed instance came from the dynamic detector: capture every
`TypeError: ... is not a function` emitted during a **passing** full-suite run.
It is the instrument that found the cron case too, and it converts suspicion
into a list.

### MY STATIC NARROWING WAS WRONG, AND ITS OWN SINGLE INSTANCE REFUTED IT

I argued that a missing-method TypeError can only hide where a test asserts an
**error** outcome, because a TypeError is also an error — and narrowed 259 tests
to 61 on that basis. It was wrong in both directions.

**Wrong direction 1 — it missed the category the only instance is in.**
`goalService.test.ts` `buildAddContribMock` is **positional**: `fromCallCount`
1 → contributions insert, 2 → goals select, 3+ → goals update. The real
`addContribution` makes a *fourth* call,
`from('user_profiles').select('preferences').eq('id', userId).maybeSingle()`,
which falls through to the update chain and has no `maybeSingle`. The TypeError
is then absorbed by a deliberate non-fatal `catch` in the PRODUCTION code
(`goalService.ts`, "Savings expense logging failed (non-fatal)"), so it never
reaches any assertion — and the test that emits it is
`inserts contribution and returns goal with updated current_amount`, which
asserts **success**.

What that masks is a whole feature: the throw happens *before*
`logSavingsContribution`, so Story 13.9's savings-expense logging — what makes a
goal contribution show as money leaving the budget — **never executes in any
test**. Production swallowing it means a real breakage there is silent too, and
the suite is the only place it would surface.

**Wrong direction 2 — it was too broad inside the category it did name.** A
TypeError only satisfies an error assertion that does not inspect the error.
Measured: **zero** of the 18 chain-mock files use a bare `.toThrow()`, and
across the whole suite there are 12 bare ones against 33 with a message or
matcher. A test asserting `data.error` equals a specific string is not at risk.
A test asserting only a **status code** is, because a route's own `catch` turns
a TypeError into the same 500 — which is exactly the cron case.

### The corrected rule

> A missing-method TypeError hides wherever it **cannot reach the assertion**.
> That is a disjunction, not a single case:
>
> **(a)** the test asserts something a TypeError also satisfies — a status code
> or a generic flag, *not* a specific error message; or
> **(b)** the throw lands in a **swallowing `catch` in the production code**, so
> the test never sees it at all.

Both arms are measurable, and arm (b) is the larger one:

| | |
| --- | --- |
| `catch` blocks in `src` (excluding tests) | **256** |
| of those, rethrow | 10 |
| **swallow** — arm (b)'s surface | **246** |
| swallowing catches that LOG — the detector can see these | 157 |
| swallowing catches that are SILENT — **invisible to the detector** | **89, across 64 files** |

**THESE FIGURES WERE WRONG ONCE, AND THE WAY THEY WERE WRONG IS THE LESSON.** The
first census reported 198 catch blocks, 156 logging and **32 silent across 25
files**. Its pattern was `catch\s*\([^)]*\)\s*\{`, which REQUIRES a binding —
so every ES2019 bare `catch {` was invisible to it. There are 58. And a bare
`catch` cannot log the error it never bound, so the blind spot fell almost
entirely on the SILENT population: 57 of the 89 silent swallows are bare. The
corrected census was paired with a must-find control (a known bare `catch` in
`digestService` had to be counted) — the first was not, which is why nothing
flagged that a third of the catches were missing.

So the dynamic detector's coverage is **157 of 246** swallowing paths plus arm
(a)'s route-level catches. The 89 silent swallows are a genuine blind spot, and
"1 confirmed" is a lower bound for that reason, stated rather than implied.

### THE MIGRATION IS NOT A DETECTOR — and the criterion predicts only one of the two

**A prediction made before the migration, and it was wrong.** It said: a
hand-rolled chain swallowed methods by *throwing*, the shared Proxy does not
throw, so tests that passed because a `TypeError` short-circuited them will run
further and some will fail — *those failures are the findings.*

Measured on `goalService`, the one confirmed instance: **23 of 23 passed before
the migration and 23 of 23 after.** The Proxy did let execution continue, the
savings-logging path reached further than it ever had, it then failed for a
different reason, and production's deliberate non-fatal `catch` absorbed *that*
exactly as completely as it had absorbed the `TypeError`. The migration
converted one invisible failure into a different invisible failure.

**So migration-silence and detection-silence are different things**, and
conflating them is easy because the same `catch` causes both. The detector reads
the LOG, not the test outcome — and on that same 23/23-passing run it printed:

```
SWALLOWED-FAILURE  [GoalService] Savings expense logging failed (non-fatal): ...
```

With the detector riding along, **every arm is productive, by a different
mechanism**:

| population | size | how a masked failure surfaces |
| --- | --- | --- |
| no swallowing `catch` | **21 files** (stated as 16; see the correction below) | **the test fails**: visible in the result, so migration alone finds it |
| swallowing `catch` that LOGS | 157 catches | the test passes; **the detector flags the log** |
| swallowing `catch` that is SILENT | **89 catches, 64 files** | **invisible to both** — see the board item below |

That is a better justification for migrating the remaining files than the one it
replaces. "Remove the shape so the class cannot recur" is true and is a
*preventive* argument. "Each migrated file becomes a scan by the one instrument
that has ever found an instance" is a *detective* argument, and it is the reason
to finish rather than to stop at a tranche.

### WHEN A POWER CALCULATION LANDS NEAR THE POPULATION SIZE, ENUMERATE

The control arm — files whose production code has no swallowing `catch`, where a
mock gap has nowhere to hide — had 2 files and 0 failures. Asking what N makes
that zero meaningful: at a hypothesised 20% per-file rate, 6 clean files leave a
26% chance of seeing zero by luck and 14 leave 4%.

**And the whole population is 16.** At which point the statistics are beside the
point: finishing all 16 costs marginally more than the 14 the calculation
demanded and converts a probable answer into an exhaustive one. So the order is
the control arm first and completely, then the rest.

**CORRECTED TWICE (2026-11-18), and the second correction is the instructive
one.** First, the population was 15, not 16: `uploadService`'s `from:` is
`storage.from`, a different API with the same property name. Then it was
**21**. The census that defined the arms matched one shape only,
`from: jest.fn(`. It never saw three others that build the same hand-rolled
chain:

| shape | example | files the census missed |
| --- | --- | --- |
| variable, passed as `{ from }` | `const from = jest.fn((table) => …)` | 11 |
| assignment | `mockClient.from = jest.fn(…)` | 2 |
| arrow over a mock | `from: (t: string) => mockFrom(t)` | 3 |

Sixteen files in all. Six of them are control-arm by the very rule that defined
the arm (`budgetService`, `comebackService`, `featureStateService`,
`streakService`, `valuesService` and `wishlistService` have zero catches); the
other ten are swallowing-arm. So "15 of 15, exhaustive" was exhaustive only
over what the census could see. **Enumeration inherits every blind spot of the
census that defined the population.** The claim survives as **21 of 21**,
because the six were then migrated (68 tests before and after, 0 failures, the
detector clean). The first enumeration was not exhaustive, and the claim held
only after the fix. The swallowing arm still to migrate is 47 files, not 37.

**A JOIN CAN ONLY BE AS FINE AS ITS KEY.** The companion rule, found the next
time the two instruments were crossed. The lint rule's file list and the
runtime detector's findings were joined to check the claim "every file the
detector flags is in the rule's population". By FILE, it held. By CAUSE, it did
not. `insightService.test.ts` was flagged for a hand-rolled MODULE mock missing
`createServiceRoleClient`, a fifth shape no chain selector can see, and the file
happened to also contain a chain, so the file-level join matched it for the
wrong reason. Cross two instruments at the level of the cause they report, not
the container they share.

The miss was found only because the population was re-derived from the code
instead of taken from this document. **WHAT MECHANISM CARRIES THIS:** the lint
rule that closes this item. It becomes the census from then on, so its
selectors must name all four shapes, and it needs a must-find fixture for each,
because a selector that matches nothing is indistinguishable from a codebase
that has none.

Worth generalising: a power calculation is for sampling a population too large
to enumerate. When it returns an N close to the population, it has told you the
population is small — which is the answer, not an input to the next calculation.

### THE FIX ALREADY EXISTS AND HAS TWO ADOPTERS

`src/test-utils/supabaseChain.ts` is a Proxy where **any** method is chainable,
so a production call to an unmocked method can no longer throw. Its own header
records that it was "carried as an action item through Epics 14, 15 and 16" and
that Epic 16 "measured the cost: three separate test failures caused by
hand-rolled chain stubs".

It is used by **two** test files, out of 18 that hand-roll a chain.

That is the same shape as the comma-decimal fix: **the solution existed, its
reasoning was written down in the file, and it did not travel.** A utility with
2 of 20 adopters is a comment with a type signature. The class closes by
migration plus a lint rule banning hand-rolled `from: jest.fn()` chain stubs in
tests — enforcement, not another note.

### A KNOWN SHAPE, NOT AN INSTRUMENT: a mock that outlived its call site

`settingsService`'s two `updatePreferences` tests labelled their first queued
result *"Mock getUserProfile"*. `updatePreferences` is one line,
`return updateUserProfile(userId, { preferences })`, and does not call
`getUserProfile`. The first query it actually makes is DW-2's migration-041
fallback read, `select('preferences')`. The tests passed because the full profile
row they queued happens to carry a `preferences` field, so it served the real
query by coincidence.

Nothing failed, because nothing was wrong yet: the data fit. The label was the
defect. It described a call that does not happen to anyone reading the test, and
the next change to the fallback would have been reasoned about against a query
that was never made. (Found during the 2026-11 chain migration; labels corrected,
data left as it was.)

**It is recorded as a shape, and deliberately given no instrument.** It is not
greppable: a stale label and a correct one look the same to a search. Spotting it
took reading the production function next to the mock's queue. So when you
migrate or touch a queued mock, read the function under test and check that each
queued entry's label names a query that function really makes.

**WHAT MECHANISM CARRIES THIS: none, by decision.** This is the honest case of a
guidelines entry being all there is. It says so here, so that nobody mistakes it
for a guard.

## Measuring a flake: two rules bought at a high price

### Prefer a deterministic assertion over a sampled one wherever the cause can be asserted directly

**The rate varied more between measurement sessions than between the two code
versions.** That sentence is the epitaph for rate-chasing, and these are the
numbers behind it — the same suite, the same seed, four attempts to establish
one failure rate:

| measurement | result |
| --- | --- |
| pre-fix, foreground | 4 failures / 20 |
| post-fix, **background while other commands ran** | 7 / 20 |
| post-fix, foreground | 0 / 8 |
| interleaved A/B, same conditions | OLD 0 / 15, NEW 1 / 15 |

A rate that cannot be reproduced cannot tell you whether a fix worked. What
settled it in minutes was asserting the **cause** instead: a probe that counted
`fetch` calls, which became the permanent test `SETTLES: the categories fetch
stops firing`. It needs **no sampling at all** and reddens on either factor.

So: when the cause can be asserted directly, assert it. Reach for a rate only
when it cannot — and then interleave the arms, because the second row above is
an invalid comparison that this document already forbids (see
"A before/after comparison is only valid if both halves saw the same
conditions"), written anyway.

### A pre-commitment must specify the SAMPLE SIZE the effect requires, not only the threshold

This is a correction to a rule this document has been treating as complete.
Pre-committing to a verdict before running the measurement is necessary and is
**not sufficient**. The interleaved run above was launched with a rule fixed in
advance — `n >= o` means the fix did not help — and it returned **"THE FIX DID
NOT HELP"** from `OLD 0/15, NEW 1/15`. The rule was followed exactly and the
verdict was wrong, because at a 4-in-20 base rate fifteen runs per arm have
almost no power to distinguish the arms at all.

An underpowered measurement with a pre-committed threshold does not become
reliable; it becomes **a wrong answer that feels disciplined.** So a
pre-commitment states both:

- the **threshold** — what result means what, decided before looking; and
- the **sample size** — how many observations the expected effect needs before
  either verdict is admissible, with "not enough data" as a legitimate third
  outcome.

For a base rate `p` and a fix expected to reach zero, `n` runs of a clean arm
only argue for the fix when `(1-p)^n` is small. At `p = 0.2`, `n = 15` leaves a
3.5% chance of seeing zero failures by luck — borderline; `n = 8` leaves 17%,
which is no evidence. Write the `n` down with the threshold or do not quote the
verdict.

## Two rules for writing an async test

### What did I await, and is what I am asserting guaranteed by it?

Both order-dependence defects found so far had **different causes and the same
shape: awaited one signal, asserted on another.** Unlike either fix, the shape is
usable *before* the bug exists, so it belongs in the author's head rather than in
a post-mortem.

| what was awaited | what it actually tells you | what was asserted |
| --- | --- | --- |
| `expect(fetch).toHaveBeenCalled()` | the request went out | that `mutate` had **not** been called — i.e. that the *handler* had already decided not to |
| `findByRole(...)` resolved | the node existed **at that moment** | that the same node is still in the document now |

Neither second column follows from the first. In the first case the assertion was
true of a version that calls `mutate` one microtask later; in the second the node
was legitimately replaced by a re-render between the await and the assertion, and
the error says so exactly — *"element could not be found in the document"*, not
"could not find an element".

So while writing an async assertion, ask the three questions in order: **what did
I await, what am I asserting, and is the second guaranteed by the first?** If it
is not, await the thing you are actually asserting about — and prefer re-querying
inside `waitFor` over holding a node across an await, because `waitFor` retries
the lookup and a held reference cannot survive a remount.

### A before/after comparison is only valid if both halves saw the same conditions

And on a **load-sensitive** rate, "the same conditions" excludes *"I ran a full
test suite in between"*.

Measured on `TransactionEntryModal.composer.test.tsx`, under
`--randomize --seed=4`, with the file **byte-identical to HEAD** throughout:

| measurement | result |
| --- | --- |
| baseline, early in the session | 5 of 10 failing |
| baseline again, after several full-suite runs | **9 of 10 failing** |
| two interleaved arms, same code, same batch | 6 of 8 and 7 of 8 |

The first two are the same code and differ by nearly a factor of two. A
conclusion of the form "my fix made it worse", drawn by comparing a candidate
against the earlier baseline, was therefore **withdrawn for invalid design** —
not disproven, which is a different and weaker reason to drop a claim.

Interleaving the arms **is** valid: both see the same load. Its resolution is
about **±1 in 8**, from the identical-code pair above, and that is the precision
any claim about such a rate has to live inside. A fix that takes 7/8 to 0/8 is
believable; one that takes 7/8 to 5/8 is not distinguishable from noise.

## Test order dependence — measured 2026-10-03/04, fix pending

`jest --randomize` shuffles test order within a file. The suite passes in
declaration order and does not pass under shuffling, which means some tests pass
because of the order they are written in rather than because of what they assert.

**Measured over 15 seeds.** The cumulative union plateaus: 25 of 27 tests and 7
of 8 suites appeared by seed 4, and seeds 5-12 added nothing at all. So the
population is a handful of files, not an open-ended audit.

| suite                                                              | tests  |
| ------------------------------------------------------------------ | ------ |
| BalanceFlowHero period selector                                    | 10     |
| readAppearance / isAppearance / resolveAppearance                  | 6      |
| exchangeRateService                                                | 4      |
| OfflineBanner                                                      | 3      |
| TransactionEntryModal composer · generate-insights cron · GoalCard | 1 each |

`BalanceFlowHero.period.test.tsx` is the clearest case: **10/10 pass in
declaration order and 10/10 fail under shuffling**, with
`TypeError: Cannot set property focus of #<HTMLElement> which has only a getter`
— a one-time stub that only the first test to run can install.

### One of them was a timing flake, not an order dependency — FIXED 2026-10-05

A fixed seed was otherwise reproducible: seed 3 run five times on the same commit
gave byte-identical failure sets four times out of five. The one test that varied
was **`__tests__/components/insights/RefreshInsightsButton.test.tsx › does NOT
revalidate when the refresh request fails`** — `Expected 0, Received 1`.

**Two corrections to an earlier version of this section.** It named
`empty-state-affordance.test.tsx`, which merely *mocks* `RefreshInsightsButton`
and does not contain that test; the real suite lives in the root `__tests__/`
tree, which a `src/`-scoped search misses. And it claimed the test "passes 8/8
alone under shuffling and fails only in a full-suite run". Both measurements were
taken against the wrong file. Measured correctly: **12/12 in declaration order,
and roughly 1 run in 6 failing when that file is shuffled on its own.** It
reproduces in isolation, which is what made it diagnosable.

**The conclusion drawn from the wrong measurements happened to survive, and that
is the problem.** "Fix or quarantine this test before pinning a seed" was right,
and it was reached from three false premises — passes alone, fails only in a full
suite, `--runInBand` does not stabilise it — every one of them measured against a
file that merely mocks the component under test. Being right by luck is not being
right by method, and the next time the luck will not hold. The `src/`-scoped
search that produced the wrong file is the mechanical cause: this repository has
test trees in **two** places, `src/**/__tests__/` and a root `__tests__/`, and a
search of one silently answers for both.

**The mechanism.** `should disable button during API call` mocks `fetch` with a
promise that resolves `ok: true` after a **100ms `setTimeout`**, clicks, asserts
the button is disabled — and ends. The timer then fires inside the *next* test,
the handler sees `ok: true` and calls `mutate()`, and the next test's
`beforeEach` has already run `clearAllMocks()`. So a call belonging to one test
is attributed to the next one. It only bites when the shuffle places
`does NOT revalidate...` immediately after it. **A test must not outlive
itself.**

Two more defects in the same file, both of the same family:

- the negative assertion waited only for `expect(fetch).toHaveBeenCalled()`,
  which resolves while the response is still being handled — so it asserted
  "mutate has not been called *yet*", which is also true of a version that calls
  it a microtask later. It now waits for the failure path to settle (the error
  toast, then the button re-enabling);
- `beforeEach` used `mockClear()`, which clears recorded calls and **leaves the
  implementation**, so the 100ms delayed-resolve `mockImplementation` survived
  into every later test. Masked only because each test queues its own
  `mockResolvedValueOnce`. Now `mockReset()`. Same gotcha as #66's pushService
  leak.

**After the fix, a pinned seed IS a stable gate** — the precondition for the
remedy. Seed 3, five full-suite runs: `14 failed` every time, and **one distinct
failure-set hash** where there had been two. The fix was also mutation-tested:
making a failed response skip its `throw` so the handler reaches `mutate()`
reddens the test 4 runs out of 4, deterministically, where the old version caught
it 1 in 6.

**The suite union therefore reads 7, not 8** — the eighth entered in exactly one
of fifteen seeds and was this flake.

The composer flake that was tracked separately is in this population
(`renders one-tap category chips`, seeds 4, 8 and 14), so it is not a timing
problem and does not need its own investigation.

## Additional Resources

- [Jest Documentation](https://jestjs.io/docs/getting-started)
- [React Testing Library Documentation](https://testing-library.com/react)
- [Testing Best Practices](https://kentcdodds.com/blog/common-mistakes-with-react-testing-library)
- [Component Library](./component-library.md)
- [API Conventions](./api-conventions.md)
