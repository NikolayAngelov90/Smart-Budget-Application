/**
 * Tests for SubscriptionGraveyard Component
 * Story 11.2: Subscription Detection (Subscription Graveyard)
 *
 * Task 7.5: Unit tests for SubscriptionGraveyard component
 * Task 7.7: Progressive disclosure gating test
 */

import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SubscriptionGraveyard } from '@/components/subscriptions/SubscriptionGraveyard';

// Mock next-intl
jest.mock('next-intl', () => ({
  // The app language, as the formatters require it (Phase B).
  useLocale: () => 'en',
  useTranslations: () => (key: string, params?: Record<string, unknown>) => {
    const translations: Record<string, string> = {
      subtitle: 'Recurring charges detected from your transaction history',
      emptyState: 'No recurring charges detected yet',
      loading: 'Loading subscriptions...',
      removedToast: 'Subscription removed',
      undo: 'Undo',
      removedList: 'Removed ({count})',
      restore: 'Restore',
      restoredToast: 'Subscription restored',
      removeNote:
        "Removed subscriptions aren't counted in your totals. The subscription itself isn't cancelled.",
      noChargeSince: 'No charge since {date}',
      actionKept: 'Subscription marked as kept',
      actionError: 'Failed to update subscription',
      statusActive: 'Active',
      statusUnused: 'Potentially Unused',
      frequencyMonthly: 'Monthly',
      lastCharge: 'Last charge',
      remove: 'Remove',
      keep: 'Keep',
    };
    // Fills {count} etc., so a dropped or wrong parameter shows.
    return (translations[key] || key).replace(/\{(\w+)\}/g, (_, name) => String(params?.[name]));
  },
}));

// Toasts captured (Chakra renders them in a portal this test does not mount).
type ToastCall = { id?: string; title?: string; description?: React.ReactNode };
const toasts: ToastCall[] = [];
const mockToast = Object.assign(
  jest.fn((call: ToastCall) => {
    toasts.push(call);
  }),
  { close: jest.fn() }
);
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: () => mockToast,
}));

// Mock the useSubscriptions hook
const mockMutate = jest.fn().mockResolvedValue(undefined);
jest.mock('@/lib/hooks/useSubscriptions', () => ({
  useSubscriptions: jest.fn(),
}));

// Story 15.7: disclosure gate — default unlocked (fail-open); overridden per-test
jest.mock('@/lib/hooks/useFeatureDisclosure', () => ({
  useFeatureDisclosure: jest.fn(() => ({ isUnlocked: () => true })),
  DISCLOSURE_KEY: '/api/feature-disclosure',
}));

import { useSubscriptions } from '@/lib/hooks/useSubscriptions';
import { useFeatureDisclosure } from '@/lib/hooks/useFeatureDisclosure';
const mockUseSubscriptions = useSubscriptions as jest.MockedFunction<typeof useSubscriptions>;
const mockUseFeatureDisclosure = useFeatureDisclosure as jest.MockedFunction<
  typeof useFeatureDisclosure
>;

// Mock fetch for status update calls
global.fetch = jest.fn();

const renderWithChakra = (component: React.ReactElement) => {
  return render(<ChakraProvider>{component}</ChakraProvider>);
};

describe('SubscriptionGraveyard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    toasts.length = 0;
    mockMutate.mockResolvedValue(undefined);
    // The server answers the status it read before the change (`previous`).
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ data: {}, previous: 'active' }),
    });
  });

  describe('Progressive disclosure (AC #6, Task 7.7)', () => {
    it('Story 15.7: renders nothing when the disclosure gate is LOCKED, even with history', () => {
      mockUseFeatureDisclosure.mockReturnValueOnce({ isUnlocked: () => false } as never);
      mockUseSubscriptions.mockReturnValue({
        subscriptions: [],
        removed: [],
        removedKnown: true,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: true,
        isLoading: false,
        error: undefined,
        mutate: mockMutate,
      });
      renderWithChakra(<SubscriptionGraveyard />);
      expect(
        screen.queryByText('Recurring charges detected from your transaction history')
      ).not.toBeInTheDocument();
    });

    it('renders nothing when user has no history and not loading', () => {
      mockUseSubscriptions.mockReturnValue({
        subscriptions: [],
        removed: [],
        removedKnown: true,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: false,
        isLoading: false,
        error: undefined,
        mutate: mockMutate,
      });

      renderWithChakra(<SubscriptionGraveyard />);
      expect(
        screen.queryByText('Recurring charges detected from your transaction history')
      ).not.toBeInTheDocument();
    });

    it('shows loading skeleton while data is loading', () => {
      mockUseSubscriptions.mockReturnValue({
        subscriptions: [],
        removed: [],
        removedKnown: true,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: false,
        isLoading: true,
        error: undefined,
        mutate: mockMutate,
      });

      renderWithChakra(<SubscriptionGraveyard />);
      // Skeleton elements should be present
      const skeletons = document.querySelectorAll('[class*="skeleton"]');
      expect(skeletons.length).toBeGreaterThan(0);
    });
  });

  describe('Empty state (AC #3)', () => {
    it('shows empty state message when has history but no subscriptions', () => {
      mockUseSubscriptions.mockReturnValue({
        subscriptions: [],
        removed: [],
        removedKnown: true,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: true,
        isLoading: false,
        error: undefined,
        mutate: mockMutate,
      });

      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.getByText('No recurring charges detected yet')).toBeInTheDocument();
    });
  });

  describe('Subscription list (AC #3)', () => {
    it('has no heading of its own (the page has „Абонаменти“), only the subtitle', () => {
      mockUseSubscriptions.mockReturnValue({
        subscriptions: [
          {
            id: 'sub-1',
            user_id: 'user-1',
            merchant_pattern: 'netflix',
            estimated_amount: 9.99,
            currency: 'EUR',
            frequency: 'monthly',
            last_seen_at: '2026-03-15T00:00:00Z',
            status: 'active',
            created_at: '',
            updated_at: '',
          },
        ],
        removed: [],
        removedKnown: true,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: true,
        isLoading: false,
        error: undefined,
        mutate: mockMutate,
      });

      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.queryByRole('heading')).not.toBeInTheDocument();
      expect(screen.queryByText('title')).not.toBeInTheDocument();
      expect(
        screen.getByText('Recurring charges detected from your transaction history')
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "Removed subscriptions aren't counted in your totals. The subscription itself isn't cancelled."
        )
      ).toBeInTheDocument();
    });

    it('renders subscription items', () => {
      mockUseSubscriptions.mockReturnValue({
        subscriptions: [
          {
            id: 'sub-1',
            user_id: 'user-1',
            merchant_pattern: 'netflix',
            estimated_amount: 9.99,
            currency: 'EUR',
            frequency: 'monthly',
            last_seen_at: '2026-03-15T00:00:00Z',
            status: 'active',
            created_at: '',
            updated_at: '',
          },
          {
            id: 'sub-2',
            user_id: 'user-1',
            merchant_pattern: 'spotify',
            estimated_amount: 4.99,
            currency: 'EUR',
            frequency: 'monthly',
            last_seen_at: '2026-03-10T00:00:00Z',
            status: 'unused',
            created_at: '',
            updated_at: '',
          },
        ],
        removed: [],
        removedKnown: true,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: true,
        isLoading: false,
        error: undefined,
        mutate: mockMutate,
      });

      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.getByText('netflix')).toBeInTheDocument();
      expect(screen.getByText('spotify')).toBeInTheDocument();
    });
  });

  describe('Remove, Undo and Restore (Niki, 2026-12-24)', () => {
    const sub = (id: string, status: 'active' | 'unused' | 'kept' | 'dismissed', name = id) => ({
      id,
      user_id: 'user-1',
      merchant_pattern: name,
      estimated_amount: 9.99,
      currency: 'EUR',
      frequency: 'monthly' as const,
      last_seen_at: '2026-03-15T00:00:00Z',
      status,
      created_at: '',
      updated_at: '',
    });
    const show = (
      subscriptions: ReturnType<typeof sub>[],
      removed: ReturnType<typeof sub>[] = []
    ) =>
      mockUseSubscriptions.mockReturnValue({
        subscriptions,
        removed,
        removedKnown: true,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: true,
        isLoading: false,
        error: undefined,
        mutate: mockMutate,
      });
    const patched = () =>
      (global.fetch as jest.Mock).mock.calls.map(([url, init]) => [
        url,
        JSON.parse(init.body).status,
      ]);
    const open = (name: string) => fireEvent.click(screen.getByText(name));
    const toastTitles = () => toasts.map((t) => t.title);

    it('Remove sets "dismissed" (not a delete), refreshes, and offers Undo', async () => {
      show([sub('sub-1', 'kept', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      open('netflix');
      fireEvent.click(screen.getByText('Remove'));
      await waitFor(() => expect(toastTitles()).toContain('Subscription removed'));
      expect(patched()).toEqual([['/api/subscriptions/sub-1', 'dismissed']]);
      expect((global.fetch as jest.Mock).mock.calls[0][1].method).toBe('PATCH');
      expect(mockMutate).toHaveBeenCalled();
      // The row is gone: focus goes to the card's first line, not to the page's start.
      expect(document.activeElement).toBe(
        screen.getByText('Recurring charges detected from your transaction history')
      );
      renderWithChakra(<>{toasts.find((t) => t.title === 'Subscription removed')!.description}</>);
      expect(screen.getByText('Undo')).toBeInTheDocument();
    });

    it('Undo returns the status the SERVER had (kept), not the screen’s cached copy', async () => {
      // The screen (maybe an old cached list) says active; the server read kept.
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: {}, previous: 'kept' }),
      });
      show([sub('sub-1', 'active', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      open('netflix');
      fireEvent.click(screen.getByText('Remove'));
      await waitFor(() => expect(toastTitles()).toContain('Subscription removed'));
      renderWithChakra(<>{toasts.find((t) => t.title === 'Subscription removed')!.description}</>);
      // A real click focuses the button (fireEvent.click does not): start from there.
      const undo = screen.getByText('Undo');
      undo.focus();
      fireEvent.click(undo);
      await waitFor(() => expect(toastTitles()).toContain('Subscription restored'));
      // Focus leaves the toast's button for the card's first line.
      expect(document.activeElement).toBe(
        screen.getByText('Recurring charges detected from your transaction history')
      );
      expect(patched()).toEqual([
        ['/api/subscriptions/sub-1', 'dismissed'],
        ['/api/subscriptions/sub-1', 'kept'],
      ]);
      // The toast closes once the Undo is saved: its own id, one per removal.
      const { id } = toasts.find((t) => t.title === 'Subscription removed')!;
      expect(id).toMatch(/^removed-sub-1-\d+$/);
      expect(mockToast.close).toHaveBeenCalledWith(id);
    });

    it('a failed Undo says so, keeps its toast, and claims no restore', async () => {
      show([sub('sub-1', 'kept', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      open('netflix');
      fireEvent.click(screen.getByText('Remove'));
      await waitFor(() => expect(toastTitles()).toContain('Subscription removed'));
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({}),
      });
      renderWithChakra(<>{toasts.find((t) => t.title === 'Subscription removed')!.description}</>);
      fireEvent.click(screen.getByText('Undo'));
      await waitFor(() => expect(toastTitles()).toContain('Failed to update subscription'));
      expect(toastTitles()).not.toContain('Subscription restored');
      expect(mockToast.close).not.toHaveBeenCalled();
    });

    it('a removal whose request throws (offline) says so too', async () => {
      (global.fetch as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
      show([sub('sub-1', 'active', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      open('netflix');
      fireEvent.click(screen.getByText('Remove'));
      await waitFor(() => expect(toastTitles()).toContain('Failed to update subscription'));
      expect(toastTitles()).not.toContain('Subscription removed');
      expect(mockMutate).not.toHaveBeenCalled();
    });

    it('one change at a time: a second press while the first is saving sends nothing', async () => {
      let answer: (value: unknown) => void = () => {};
      (global.fetch as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      show([sub('sub-1', 'active', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      open('netflix');
      fireEvent.click(screen.getByText('Remove'));
      fireEvent.click(screen.getByText('Remove'));
      answer({ ok: true, json: async () => ({ data: {}, previous: 'active' }) });
      await waitFor(() => expect(toastTitles()).toContain('Subscription removed'));
      expect(patched()).toEqual([['/api/subscriptions/sub-1', 'dismissed']]);
      expect(toastTitles().filter((t) => t === 'Subscription removed')).toHaveLength(1);
    });

    it('Undo pressed twice while saving sends one request (the toast button has no disabled state)', async () => {
      show([sub('sub-1', 'kept', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      open('netflix');
      fireEvent.click(screen.getByText('Remove'));
      await waitFor(() => expect(toastTitles()).toContain('Subscription removed'));
      let answer: (value: unknown) => void = () => {};
      (global.fetch as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      renderWithChakra(<>{toasts.find((t) => t.title === 'Subscription removed')!.description}</>);
      fireEvent.click(screen.getByText('Undo'));
      fireEvent.click(screen.getByText('Undo'));
      answer({ ok: true, json: async () => ({ data: {}, previous: 'dismissed' }) });
      await waitFor(() => expect(toastTitles()).toContain('Subscription restored'));
      expect(patched()).toEqual([
        ['/api/subscriptions/sub-1', 'dismissed'],
        ['/api/subscriptions/sub-1', 'active'],
      ]);
      expect(toastTitles().filter((t) => t === 'Subscription restored')).toHaveLength(1);
    });

    it('all removed: no "none detected yet" (they were detected), the removed list instead', () => {
      show([], [sub('sub-9', 'dismissed', 'gym')]);
      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.queryByText('No recurring charges detected yet')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Removed (1)' })).toBeInTheDocument();
    });

    it('a failed removal says so, and the list does not pretend it worked', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({}),
      });
      show([sub('sub-1', 'active', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      open('netflix');
      fireEvent.click(screen.getByText('Remove'));
      await waitFor(() => expect(toastTitles()).toContain('Failed to update subscription'));
      expect(toastTitles()).not.toContain('Subscription removed');
      expect(mockMutate).not.toHaveBeenCalled();
      expect(screen.getByText('netflix')).toBeInTheDocument();
    });

    it('the removed ones: a collapsed list with their count, Restore returns "active"', async () => {
      show([sub('sub-1', 'active', 'netflix')], [sub('sub-9', 'dismissed', 'gym')]);
      renderWithChakra(<SubscriptionGraveyard />);
      const toggle = screen.getByRole('button', { name: 'Removed (1)' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByText('Restore')).not.toBeVisible();
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const region = document.getElementById(toggle.getAttribute('aria-controls')!);
      expect(region).toHaveTextContent('Restore');
      await waitFor(() => expect(screen.getByText('Restore')).toBeVisible());
      screen.getByText('Restore').focus();
      fireEvent.click(screen.getByText('Restore'));
      await waitFor(() => expect(toastTitles()).toContain('Subscription restored'));
      // The Restore button leaves with its row: focus goes to the card's first line.
      expect(document.activeElement).toBe(
        screen.getByText('Recurring charges detected from your transaction history')
      );
      expect(patched()).toEqual([['/api/subscriptions/sub-9', 'active']]);
    });

    it('no removed ones: no list; the note is always there', () => {
      show([sub('sub-1', 'active', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.queryByRole('button', { name: /^Removed/ })).not.toBeInTheDocument();
      expect(
        screen.getByText(
          "Removed subscriptions aren't counted in your totals. The subscription itself isn't cancelled."
        )
      ).toBeInTheDocument();
    });

    it('"none detected yet" is not claimed while the removed list could not be read', () => {
      mockUseSubscriptions.mockReturnValue({
        subscriptions: [],
        removed: [],
        removedKnown: false,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: true,
        isLoading: false,
        error: undefined,
        mutate: mockMutate,
      });
      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.queryByText('No recurring charges detected yet')).not.toBeInTheDocument();
    });

    it('Keep still sets "kept" on an active one', async () => {
      show([sub('sub-1', 'active', 'netflix')]);
      renderWithChakra(<SubscriptionGraveyard />);
      open('netflix');
      fireEvent.click(screen.getByText('Keep'));
      await waitFor(() => expect(patched()).toEqual([['/api/subscriptions/sub-1', 'kept']]));
    });
  });

  describe('Error handling', () => {
    it('renders nothing when there is an error', () => {
      mockUseSubscriptions.mockReturnValue({
        subscriptions: [],
        removed: [],
        removedKnown: true,
        removedFailed: false,
        lastExpenseOn: null,
        hasHistory: true,
        isLoading: false,
        error: new Error('Failed to fetch'),
        mutate: mockMutate,
      });

      renderWithChakra(<SubscriptionGraveyard />);
      expect(
        screen.queryByText('Recurring charges detected from your transaction history')
      ).not.toBeInTheDocument();
    });
  });

  describe('when a list could not be read (Niki, 2026-12-25)', () => {
    const base = {
      subscriptions: [],
      removed: [],
      removedKnown: true,
      removedFailed: false,
      lastExpenseOn: null,
      hasHistory: true,
      isLoading: false,
      error: undefined,
      mutate: mockMutate,
    };

    it('the list: says so, with Retry (it used to show nothing)', () => {
      // As the real hook answers a failed first load: no history either (useSubscriptions.test).
      mockUseSubscriptions.mockReturnValue({
        ...base,
        removedKnown: false,
        hasHistory: false,
        error: new Error('500'),
      });
      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.getByRole('alert')).toHaveTextContent('loadFailed');
      expect(screen.getByTestId('subscriptions-load-failed')).toHaveTextContent('loadFailed');
      fireEvent.click(screen.getByRole('button', { name: 'retry' }));
      expect(mockMutate).toHaveBeenCalled();
    });

    it('a failed REFRESH keeps the list that is on the screen', () => {
      mockUseSubscriptions.mockReturnValue({
        ...base,
        subscriptions: [
          {
            id: 'a',
            user_id: 'user-1',
            merchant_pattern: 'netflix',
            estimated_amount: 9.99,
            currency: 'EUR',
            frequency: 'monthly' as const,
            last_seen_at: new Date().toISOString(),
            status: 'active' as const,
            created_at: '',
            updated_at: '',
          },
        ],
        error: new Error('offline'),
      });
      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.getByText('netflix')).toBeInTheDocument();
      expect(screen.queryByTestId('subscriptions-load-failed')).not.toBeInTheDocument();
    });

    it('the removed list failed, nothing listed and too little history: says so, not nothing', () => {
      mockUseSubscriptions.mockReturnValue({
        ...base,
        hasHistory: false,
        removedKnown: false,
        removedFailed: true,
      });
      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.getByTestId('subscriptions-removed-load-failed')).toBeInTheDocument();
    });

    it('only the removed list: the list still shows; says so for that part, with Retry', () => {
      mockUseSubscriptions.mockReturnValue({
        ...base,
        subscriptions: [
          {
            id: 'a',
            user_id: 'user-1',
            merchant_pattern: 'netflix',
            estimated_amount: 9.99,
            currency: 'EUR',
            frequency: 'monthly' as const,
            last_seen_at: new Date().toISOString(),
            status: 'active' as const,
            created_at: '',
            updated_at: '',
          },
        ],
        removed: [],
        removedKnown: false,
        removedFailed: true,
      });
      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.getByText('netflix')).toBeInTheDocument();
      const box = screen.getByTestId('subscriptions-removed-load-failed');
      expect(box).toHaveTextContent('removedLoadFailed');
      fireEvent.click(within(box).getByRole('button', { name: 'retry' }));
      expect(mockMutate).toHaveBeenCalled();
    });

    it('an older cached answer without the removed list is not called a failure', () => {
      mockUseSubscriptions.mockReturnValue({ ...base, removedKnown: false, removedFailed: false });
      renderWithChakra(<SubscriptionGraveyard />);
      expect(screen.queryByTestId('subscriptions-removed-load-failed')).not.toBeInTheDocument();
    });
  });
});
