/**
 * Categories page — Story 16-3 caption logic (code-review coverage).
 *
 * Locks in the review patches on `src/app/categories/page.tsx`:
 *  - the per-category "spent this month" caption renders ONLY when spend is
 *    actually known (endpoint omits zero-spend categories) — never zero-fills
 *    "€0.00" for absent/loading/errored spend (degradation policy);
 *  - the caption is suppressed on categories owned by another household member
 *    (`isOwn === false`), whose spend figure would be the CURRENT user's ~0;
 *  - a budgeted expense card shows its budget line (spend-vs-budget, a link to
 *    /budgets since 17-5) instead of the plain caption — no double display;
 *  - the editor is gone from the cards (D1): your own expense card without a
 *    budget links to /budgets?set=<id>, and no card sets or edits one itself.
 *
 * The real SWR fetcher runs against a mocked `fetch` (branch by URL).
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig } from 'swr';
import type { Category } from '@/types/category.types';
import CategoriesPage from '@/app/categories/page';
import { asStoredName } from '@/lib/categories/categoryName';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  // The app language, as the formatters require it (Phase B).
  useLocale: () => 'en',
}));
jest.mock('@/components/layout/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/components/categories/CategoryModal', () => ({
  // Render a marker only when opened, so the ?new=1 deep-link test can assert it.
  CategoryModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div>category-modal-open</div> : null,
}));

let mockQuery = '';
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockQuery),
}));

let mockHousehold: { household: unknown };
jest.mock('@/lib/hooks/useHousehold', () => ({ useHousehold: () => mockHousehold }));

let mockBudgets: { data: { budgets: unknown[] } | undefined; mutate: jest.Mock };
jest.mock('@/lib/hooks/useBudgets', () => ({ useBudgets: () => mockBudgets }));

jest.mock('@/lib/hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: { currency_format: 'EUR' } }),
}));

let mockCategories: Category[];
let mockSpendRows: Array<{ category_id: string; total: number }>;
/** What else the spending answer carries (currencies step 6). */
let mockSpendExtra: { baseCurrency?: string; pendingCount?: number };

const cat = (over: Partial<Category>): Category => ({
  id: 'c',
  user_id: 'u1',
  name: asStoredName('Cat'),
  color: '#0B5E4A',
  type: 'expense',
  is_predefined: false,
  household_id: null,
  isOwn: true,
  created_at: '2026-01-01T00:00:00Z',
  ...over,
});

// Chakra's Menu scrolls its list back to the top when it closes; jsdom has no scrollTo.
beforeAll(() => {
  Element.prototype.scrollTo = jest.fn();
});

beforeEach(() => {
  mockQuery = '';
  mockHousehold = { household: null };
  mockBudgets = { data: { budgets: [] }, mutate: jest.fn() };
  mockCategories = [];
  mockSpendRows = [];
  mockSpendExtra = {};
  global.fetch = jest.fn((url: string) => {
    const body = url.includes('/api/dashboard/spending-by-category')
      ? { categories: mockSpendRows, ...mockSpendExtra }
      : { data: mockCategories };
    return Promise.resolve({ ok: true, json: async () => body });
  }) as jest.Mock;
});

const renderPage = () =>
  render(
    <ChakraProvider>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <CategoriesPage />
      </SWRConfig>
    </ChakraProvider>
  );

describe('Categories page — Story 16-3 spend caption', () => {
  it('shows the current-month spend caption for an expense category with recorded spend', async () => {
    mockCategories = [cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense' })];
    mockSpendRows = [{ category_id: 'c1', total: 42.5 }];

    renderPage();

    expect((await screen.findAllByText('€42.50')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('spentThisMonth').length).toBeGreaterThan(0);
  });

  it('shows it in the currency the SERVER says it is in, not the setting', async () => {
    mockCategories = [cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense' })];
    mockSpendRows = [{ category_id: 'c1', total: 42.5 }];
    mockSpendExtra = { baseCurrency: 'USD', pendingCount: 0 };
    renderPage();
    expect((await screen.findAllByText('$42.50')).length).toBeGreaterThan(0);
    expect(screen.queryByText('€42.50')).not.toBeInTheDocument();
    expect(screen.queryByTestId('spent-pending-note')).not.toBeInTheDocument();
  });

  it('MUST-FIND: says how many amounts are not converted yet (T10)', async () => {
    mockCategories = [cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense' })];
    mockSpendExtra = { baseCurrency: 'EUR', pendingCount: 2 };
    renderPage();
    expect(await screen.findByTestId('spent-pending-note')).toBeInTheDocument();
  });

  it('does NOT zero-fill "€0.00" for an expense category absent from the spend data', async () => {
    // Groceries has spend (proves the spend fetch resolved); Rent has none.
    mockCategories = [
      cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense' }),
      cat({ id: 'c2', name: asStoredName('Rent'), type: 'expense' }),
    ];
    mockSpendRows = [{ category_id: 'c1', total: 42.5 }];

    renderPage();

    // Wait until spend has resolved and Groceries' real caption is on screen…
    await screen.findAllByText('€42.50');
    // …then Rent (unknowable spend) must show no zero-filled figure.
    expect(screen.queryAllByText('€0.00')).toHaveLength(0);
  });

  it("suppresses the caption on another household member's shared expense category (isOwn === false)", async () => {
    mockHousehold = { household: { id: 'h1' } };
    mockCategories = [
      cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense', isOwn: true }),
      cat({
        id: 'c4',
        name: asStoredName('SharedRent'),
        type: 'expense',
        isOwn: false,
        household_id: 'h1',
      }),
    ];
    // Spend endpoint only ever returns the current user's own transactions, but
    // guard against a stray row for the shared category regardless.
    mockSpendRows = [
      { category_id: 'c1', total: 42.5 },
      { category_id: 'c4', total: 99.99 },
    ];

    renderPage();

    await screen.findAllByText('€42.50'); // spend resolved
    expect(screen.queryAllByText('€99.99')).toHaveLength(0);
  });

  it('shows the budget line (not the plain caption) for a budgeted expense category, as a link to /budgets', async () => {
    mockCategories = [cat({ id: 'c5', name: asStoredName('Dining'), type: 'expense' })];
    mockBudgets = {
      data: {
        budgets: [
          {
            id: 'b5',
            category_id: 'c5',
            category_name: 'Dining',
            category_color: '#C4593A',
            limit_amount: 100,
            spent: 120,
            remaining: -20,
            pct_used: 120,
            status: 'over',
          },
        ],
      },
      mutate: jest.fn(),
    };
    mockSpendRows = [{ category_id: 'c5', total: 120 }];

    renderPage();

    await screen.findAllByText('Dining');
    // Budgeted card renders its spend-of-limit + over-by lines, inside a link to /budgets…
    const spent = screen.getAllByText('spentOfLimit');
    expect(spent.length).toBeGreaterThan(0);
    expect(screen.getAllByText('overBy').length).toBeGreaterThan(0);
    expect(spent[0]!.closest('a')).toHaveAttribute('href', '/budgets');
    // …the plain "spent this month" caption is suppressed (no double display)…
    expect(screen.queryAllByText('spentThisMonth')).toHaveLength(0);
    // …and the card no longer edits the budget itself (D1: that is /budgets).
    expect(screen.queryAllByText('edit')).toHaveLength(0);
  });

  it('D1: your own expense card without a budget links to setting one on /budgets', async () => {
    mockCategories = [
      cat({ id: 'c6', name: asStoredName('Travel'), type: 'expense' }),
      cat({ id: 'c7', name: asStoredName('Salary'), type: 'income' }),
      cat({ id: 'c8', name: asStoredName('Theirs'), type: 'expense', isOwn: false }),
    ];
    mockBudgets = { data: { budgets: [] }, mutate: jest.fn() };

    renderPage();

    await screen.findAllByText('Travel');
    const links = screen.getAllByText('setBudget').map((el) => el.closest('a'));
    // Each link is named with its category (WCAG 2.4.4), in „…“.
    expect(links[0]).toHaveTextContent('setBudget „Travel“');
    // One per mounted list (three tab panels), all for Travel; none for income or a shared one.
    expect(new Set(links.map((a) => a?.getAttribute('href')))).toEqual(
      new Set(['/budgets?set=c6'])
    );
  });

  it('shows no budget line until the budgets are known (no "set" over an unseen budget)', async () => {
    mockCategories = [cat({ id: 'c6', name: asStoredName('Travel'), type: 'expense' })];
    mockBudgets = { data: undefined, mutate: jest.fn() };

    renderPage();

    await screen.findAllByText('Travel');
    expect(screen.queryAllByText('setBudget')).toHaveLength(0);
  });
});

describe('Categories page — "?new=1" deep link', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('opens the create modal on arrival and strips the ?new=1 param', async () => {
    mockCategories = [cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense' })];
    window.history.replaceState(null, '', '/categories?new=1');

    renderPage();

    // The create modal opens from the deep-link…
    expect(await screen.findByText('category-modal-open')).toBeInTheDocument();
    // …and the param is stripped so a refresh won't reopen it.
    expect(window.location.search).toBe('');
  });

  it('on a phone, back to the topic it manages; and the add button is on the page (17-12)', async () => {
    mockCategories = [cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense' })];
    renderPage();
    await screen.findAllByText('Groceries');
    expect(screen.getByRole('link', { name: 'categories' })).toHaveAttribute(
      'href',
      '/insights/categories'
    );
    expect(screen.getByRole('button', { name: 'addCategory' })).toBeInTheDocument();
  });

  it('opened from Настройки, the back link says so and goes there; any other `from` does not count (Niki, 2027-01-02)', async () => {
    mockCategories = [cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense' })];
    mockQuery = 'from=settings';
    const { unmount } = renderPage();
    expect(await screen.findByRole('link', { name: 'settings' })).toHaveAttribute(
      'href',
      '/settings'
    );
    expect(document.querySelector('a[href="/insights/categories"]')).toBeNull();
    unmount();
    mockQuery = 'from=//elsewhere';
    renderPage();
    expect(await screen.findByRole('link', { name: 'categories' })).toHaveAttribute(
      'href',
      '/insights/categories'
    );
  });

  it('strips only `new`: `from` stays, for the back link', async () => {
    window.history.replaceState(null, '', '/categories?new=1&from=settings');
    renderPage();
    expect(await screen.findByText('category-modal-open')).toBeInTheDocument();
    expect(window.location.search).toBe('?from=settings');
  });

  it('does NOT open the create modal on a normal visit', async () => {
    mockCategories = [cat({ id: 'c1', name: asStoredName('Groceries'), type: 'expense' })];
    window.history.replaceState(null, '', '/categories');

    renderPage();

    await screen.findAllByText('Groceries');
    expect(screen.queryByText('category-modal-open')).not.toBeInTheDocument();
  });
});

describe('Categories page — the menu of a card (17-10)', () => {
  const menuOf = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `menu „${name}“` }));
    return (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
  };

  it('in a household: your own category can be edited, shared and deleted', async () => {
    mockHousehold = { household: { id: 'h1' } };
    mockCategories = [cat({ name: asStoredName('Coffee') })];
    renderPage();
    expect(await menuOf('Coffee')).toEqual(['edit', 'shareWithHousehold', 'delete']);
  });

  it('a shared one offers to stop, says it is shared, and sends that', async () => {
    mockHousehold = { household: { id: 'h1' } };
    mockCategories = [cat({ name: asStoredName('Coffee'), household_id: 'h1' })];
    renderPage();
    expect(await screen.findByText('expense · sharedLabel')).toBeInTheDocument();
    expect(await menuOf('Coffee')).toEqual(['edit', 'stopSharing', 'delete']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'stopSharing' }));
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/categories/c/share',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ shared: false }) })
      )
    );
  });

  it('a ready category can only be shared; without a household it has no menu', async () => {
    mockHousehold = { household: { id: 'h1' } };
    mockCategories = [cat({ name: asStoredName('Dining'), is_predefined: true })];
    const { unmount } = renderPage();
    expect(await menuOf('Dining')).toEqual(['shareWithHousehold']);
    unmount();
    mockHousehold = { household: null };
    renderPage();
    await screen.findByText('Dining');
    expect(screen.queryByRole('button', { name: /^menu / })).not.toBeInTheDocument();
  });

  it("another member's category: no sharing of it", async () => {
    mockHousehold = { household: { id: 'h1' } };
    mockCategories = [
      cat({ name: asStoredName('Theirs'), is_predefined: true, isOwn: false, household_id: 'h1' }),
    ];
    renderPage();
    await screen.findByText('Theirs');
    expect(screen.queryByRole('button', { name: /^menu / })).not.toBeInTheDocument();
  });
});

describe('Categories page — delete with reassignment (in-use category)', () => {
  it('prompts to reassign transactions on 409, then deletes with the chosen target', async () => {
    // A custom (deletable) expense category + a predefined expense category to move into.
    mockCategories = [
      cat({ id: 'c1', name: asStoredName('Coffee'), type: 'expense', is_predefined: false }),
      cat({ id: 'c2', name: asStoredName('Dining'), type: 'expense', is_predefined: true }),
    ];

    const deleteCalls: Array<{ reassignTo?: string }> = [];
    global.fetch = jest.fn((url: string, options?: RequestInit) => {
      if (options?.method === 'DELETE') {
        const body = JSON.parse((options.body as string) || '{}');
        deleteCalls.push(body);
        if (body.reassignTo) {
          return Promise.resolve({ ok: true, status: 200, json: async () => ({ success: true }) });
        }
        // First attempt: the category is in use → ask for a target.
        return Promise.resolve({
          ok: false,
          status: 409,
          json: async () => ({
            error: 'Category has transactions',
            requiresReassign: true,
            transactionCount: 3,
          }),
        });
      }
      const b = url.includes('/api/dashboard/spending-by-category')
        ? { categories: mockSpendRows }
        : { data: mockCategories };
      return Promise.resolve({ ok: true, json: async () => b });
    }) as jest.Mock;

    renderPage();
    await screen.findAllByText('Coffee');

    // Open the delete confirm for Coffee, from its menu. Dining, a ready category, has no menu.
    expect(screen.getAllByRole('button', { name: /^menu / })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'menu „Coffee“' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'delete' }));
    // First confirm attempt.
    fireEvent.click(await screen.findByRole('button', { name: 'deleteAnyway' }));

    // 409 → the dialog switches to reassign mode with a same-type picker.
    expect(await screen.findByText('reassignPrompt')).toBeInTheDocument();
    const select = screen.getByRole('combobox');
    // Only same-type OTHER categories are offered (Dining), never Coffee itself.
    expect(screen.getByRole('option', { name: 'Dining' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Coffee' })).not.toBeInTheDocument();

    // Choose the target and move+delete.
    fireEvent.change(select, { target: { value: 'c2' } });
    fireEvent.click(screen.getByRole('button', { name: 'moveAndDelete' }));

    // Two-phase delete: first with no target (→409), then with the chosen target.
    await waitFor(() => expect(deleteCalls).toEqual([{}, { reassignTo: 'c2' }]));
    // On success the dialog closes (the reassign prompt is gone).
    await waitFor(() => expect(screen.queryByText('reassignPrompt')).not.toBeInTheDocument());
  });
});
