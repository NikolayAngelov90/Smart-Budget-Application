/**
 * The attention slot (17-6; spec section 4): ONE item, in the fixed order, from ONE request.
 *
 * The item cards are stand-ins that read their REAL data hooks, so the test sees what matters
 * here: the card shows the server's answer (written into its key by the slot), and showing it
 * makes no second request to the card's own endpoint.
 */

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig, useSWRConfig } from 'swr';
import type { BudgetSummary } from '@/types/database.types';
import { asStoredName } from '@/lib/categories/categoryName';
import { AttentionSlot } from '@/components/dashboard/AttentionSlot';

jest.mock('next-intl', () => ({
  // The key, and the values it was given, so a test sees what reached the text.
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
  useLocale: () => 'en',
}));
jest.mock('@/lib/hooks/useGamification', () => ({
  useGamification: () => ({ enabled: true, isLoading: false }),
}));
jest.mock('@/components/dashboard/AccountNoticesCard', () => ({
  AccountNoticesCard: () => {
    const { useAccountNotices } = jest.requireActual('@/lib/hooks/useAccountNotices');
    const { notices } = useAccountNotices();
    return (
      <div data-testid="card">notices {notices.map((n: { id: string }) => n.id).join(',')}</div>
    );
  },
}));
jest.mock('@/components/ai/ReengagementSummary', () => ({
  ReengagementSummary: () => {
    const { useReengagement } = jest.requireActual('@/lib/hooks/useReengagement');
    const { summary } = useReengagement();
    return <div data-testid="card">welcome back {summary?.lapsed_days}</div>;
  },
}));
jest.mock('@/components/dashboard/ComebackChallengeCard', () => ({
  ComebackChallengeCard: () => {
    const { useComeback } = jest.requireActual('@/lib/hooks/useComeback');
    const { data } = useComeback();
    return <div data-testid="card">comeback {data?.challenge?.id}</div>;
  },
}));
jest.mock('@/components/dashboard/FeatureIntroCard', () => ({
  FeatureIntroCard: () => {
    const { useFeatureDisclosure } = jest.requireActual('@/lib/hooks/useFeatureDisclosure');
    const { pending } = useFeatureDisclosure();
    return <div data-testid="card">intro {pending.join(',')}</div>;
  },
}));
jest.mock('@/components/dashboard/FirstTransactionPrompt', () => ({
  FirstTransactionPrompt: ({ onAddTransaction }: { onAddTransaction: () => void }) => (
    <button data-testid="card" onClick={onAddTransaction}>
      first transaction
    </button>
  ),
}));

let mockBudgets: {
  data: { budgets: BudgetSummary[]; baseCurrency: string; pendingCount?: number } | undefined;
};
jest.mock('@/lib/hooks/useBudgets', () => ({ useBudgets: () => mockBudgets }));

const budget = (over: Partial<BudgetSummary>): BudgetSummary => ({
  id: 'b1',
  category_id: 'food',
  category_name: asStoredName('Food'),
  category_color: '#48BB78',
  limit_amount: 200,
  spent: 100,
  remaining: 100,
  pct_used: 50,
  status: 'ok',
  ...over,
});

let attention: unknown;
let attentionStatus = 200;
let calls: string[];
beforeEach(() => {
  calls = [];
  attentionStatus = 200;
  mockBudgets = { data: { budgets: [], baseCurrency: 'EUR' } };
  global.fetch = jest.fn(async (url: string) => {
    calls.push(url);
    if (url === '/api/attention') {
      return { ok: attentionStatus === 200, status: attentionStatus, json: async () => attention };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  }) as unknown as typeof fetch;
});

const future = new Date(Date.now() + 3 * 86_400_000).toISOString();

function renderSlot(onAdd = jest.fn()) {
  render(
    <ChakraProvider>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <AttentionSlot onAddTransaction={onAdd} />
      </SWRConfig>
    </ChakraProvider>
  );
  return onAdd;
}

/** The slot made one request, /api/attention, and no other to the cards' endpoints. */
async function expectOneRequest() {
  await new Promise((r) => setTimeout(r, 50));
  expect(calls).toEqual(['/api/attention']);
}

describe('AttentionSlot', () => {
  it('notices: the card shows the server answer, with no request of its own', async () => {
    const notice = (id: string, created_at: string) => ({
      id,
      kind: 'household_transferred',
      cause: 'account_deleted',
      household_id: 'h',
      params: {},
      created_at,
    });
    attention = {
      item: {
        kind: 'notices',
        notices: [notice('n1', '2026-12-01T10:00:00Z'), notice('n2', '2026-12-02T10:00:00Z')],
      },
    };
    renderSlot();
    expect(await screen.findByTestId('card')).toHaveTextContent('notices n1,n2');
    await expectOneRequest();
  });

  it('welcome back and the comeback challenge: the same', async () => {
    attention = { item: { kind: 'welcomeBack', reengagement: { summary: { lapsed_days: 30 } } } };
    renderSlot();
    expect(await screen.findByTestId('card')).toHaveTextContent('welcome back 30');
    await expectOneRequest();
  });

  it('the comeback challenge: the same', async () => {
    attention = {
      item: {
        kind: 'comeback',
        comeback: {
          challenge: { id: 'ch1', status: 'active', expires_at: future },
          loggedCount: 1,
        },
      },
    };
    renderSlot();
    expect(await screen.findByTestId('card')).toHaveTextContent('comeback ch1');
    await expectOneRequest();
  });

  it('the first transaction: the prompt opens the form', async () => {
    attention = { item: { kind: 'firstTransaction' } };
    const onAdd = renderSlot();
    (await screen.findByTestId('card')).click();
    expect(onAdd).toHaveBeenCalled();
  });

  it('5. a budget over or near its limit comes before a feature introduction', async () => {
    attention = { item: null, disclosure: { pending: ['heatmap'], unlocked: [] } };
    mockBudgets = {
      data: {
        budgets: [
          budget({ id: 'b1', status: 'over', spent: 240, remaining: -40, pct_used: 120 }),
          budget({ id: 'b2' }),
        ],
        baseCurrency: 'EUR',
      },
    };
    renderSlot();
    const card = await screen.findByRole('region', { name: 'healthTitle' });
    // The compact form: what is wrong, by how much, one link.
    expect(card).toHaveTextContent('attentionName(Food)');
    expect(card).toHaveTextContent(/spentOfLimit\(€240\.00\|€200\.00\)/);
    expect(card).toHaveTextContent(/overBy\(€40\.00\)/);
    expect(screen.queryByTestId('card')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'toBudgets' })).toHaveAttribute('href', '/budgets');
  });

  it('6. a feature introduction when no budget needs attention', async () => {
    attention = { item: null, disclosure: { pending: ['heatmap'], unlocked: [] } };
    mockBudgets = { data: { budgets: [budget({ status: 'ok' })], baseCurrency: 'EUR' } };
    renderSlot();
    expect(await screen.findByTestId('card')).toHaveTextContent('intro heatmap');
    await expectOneRequest();
  });

  it('nothing at all when nothing needs attention', async () => {
    attention = { item: null, disclosure: { pending: [], unlocked: [] } };
    const { container } = render(
      <ChakraProvider>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <div data-testid="slot">
            <AttentionSlot onAddTransaction={jest.fn()} />
          </div>
        </SWRConfig>
      </ChakraProvider>
    );
    await waitFor(() => expect(calls).toContain('/api/attention'));
    await new Promise((r) => setTimeout(r, 50));
    expect(container.querySelector('[data-testid="slot"]')).toBeEmptyDOMElement();
  });

  it('while the budgets are unknown, no feature introduction (it could be the wrong item)', async () => {
    attention = { item: null, disclosure: { pending: ['heatmap'], unlocked: [] } };
    mockBudgets = { data: undefined };
    renderSlot();
    await waitFor(() => expect(calls).toContain('/api/attention'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('card')).not.toBeInTheDocument();
  });

  it('a failed /api/attention shows nothing (it cannot know what matters most)', async () => {
    attentionStatus = 500;
    attention = {};
    renderSlot();
    await waitFor(() => expect(calls).toContain('/api/attention'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('card')).not.toBeInTheDocument();
  });

  it('a budget spent to its limit but NORMAL (a regular bill) does not take the slot', async () => {
    attention = { item: null, disclosure: { pending: ['heatmap'], unlocked: [] } };
    mockBudgets = {
      data: {
        budgets: [budget({ status: 'ok', spent: 200, remaining: 0, pct_used: 100 })],
        baseCurrency: 'EUR',
      },
    };
    renderSlot();
    // The next item in the order does.
    expect(await screen.findByTestId('card')).toHaveTextContent('intro heatmap');
    expect(screen.queryByRole('region', { name: 'healthTitle' })).not.toBeInTheDocument();
  });

  it('5. a budget NEAR its limit (warning) also comes before a feature introduction', async () => {
    attention = { item: null, disclosure: { pending: ['heatmap'], unlocked: [] } };
    mockBudgets = {
      data: {
        budgets: [budget({ status: 'warning', spent: 180, remaining: 20, pct_used: 90 })],
        baseCurrency: 'EUR',
      },
    };
    renderSlot();
    const card = await screen.findByRole('region', { name: 'healthTitle' });
    expect(card).toHaveTextContent(/remainingThisMonth\(€20\.00\)/);
    expect(screen.queryByTestId('card')).not.toBeInTheDocument();
  });

  it('amounts still waiting for conversion: no budget item and no introduction (not known)', async () => {
    attention = { item: null, disclosure: { pending: ['heatmap'], unlocked: [] } };
    mockBudgets = {
      data: { budgets: [budget({ status: 'ok' })], baseCurrency: 'EUR', pendingCount: 2 },
    };
    const { rerender } = render(
      <ChakraProvider>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <AttentionSlot onAddTransaction={jest.fn()} />
        </SWRConfig>
      </ChakraProvider>
    );
    await waitFor(() => expect(calls).toContain('/api/attention'));
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId('card')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'healthTitle' })).not.toBeInTheDocument();
    // Control: once the amounts are converted, the same answer shows the introduction, so the
    // silence above was the waiting amounts and not a slow render.
    mockBudgets = { data: { budgets: [budget({ status: 'ok' })], baseCurrency: 'EUR' } };
    rerender(
      <ChakraProvider>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <AttentionSlot onAddTransaction={jest.fn()} />
        </SWRConfig>
      </ChakraProvider>
    );
    expect(await screen.findByTestId('card')).toHaveTextContent('intro heatmap');
  });

  it("a saved answer from an earlier visit is not shown or written: only this visit's answer", async () => {
    // The localStorage cache holds an old answer with a notice dismissed since; the server now
    // has none.
    const saved = new Map<string, unknown>([
      [
        '/api/attention',
        {
          data: {
            item: {
              kind: 'notices',
              notices: [
                {
                  id: 'old',
                  created_at: '2026-01-01T00:00:00Z',
                  kind: 'household_transferred',
                  cause: 'account_deleted',
                  household_id: 'h',
                  params: {},
                },
              ],
            },
          },
        },
      ],
    ]);
    attention = { item: null, disclosure: { pending: [], unlocked: [] } };
    render(
      <ChakraProvider>
        <SWRConfig value={{ provider: () => saved as never, dedupingInterval: 0 }}>
          <AttentionSlot onAddTransaction={jest.fn()} />
        </SWRConfig>
      </ChakraProvider>
    );
    await waitFor(() => expect(calls).toContain('/api/attention'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('card')).not.toBeInTheDocument();
    expect(saved.has('/api/notices')).toBe(false);
  });

  it('a newer answer for the same item is written into the card again', async () => {
    const comeback = (id: string, loggedCount: number) => ({
      item: {
        kind: 'comeback',
        comeback: { challenge: { id, status: 'active', expires_at: future }, loggedCount },
      },
    });
    attention = comeback('ch1', 1);
    let refetch: (key: string) => Promise<unknown> = async () => undefined;
    function Grab() {
      const { mutate } = useSWRConfig();
      refetch = (key) => mutate(key);
      return null;
    }
    render(
      <ChakraProvider>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <Grab />
          <AttentionSlot onAddTransaction={jest.fn()} />
        </SWRConfig>
      </ChakraProvider>
    );
    expect(await screen.findByTestId('card')).toHaveTextContent('comeback ch1');
    // The server's next answer (a pull to refresh, a focus): same kind, new data.
    attention = comeback('ch2', 2);
    await act(async () => {
      await refetch('/api/attention');
    });
    await waitFor(() => expect(screen.getByTestId('card')).toHaveTextContent('comeback ch2'));
  });
});
