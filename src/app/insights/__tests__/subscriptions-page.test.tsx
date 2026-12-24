/**
 * The subscriptions page with its REAL topic and REAL list (only the data is mocked).
 *
 * Found 2026-12-25: the page shows the topic's state message (`emptyText`) INSTEAD of the list,
 * and the topic said "none found yet" whenever nothing was active or kept. So a person who
 * removed every subscription lost the "Removed" list and its Restore, and one with only possibly
 * unused ones saw no list at all. topic-pages.test stubs both halves, so it could not see this.
 */
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import type { DetectedSubscription } from '@/types/database.types';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}));

const data: {
  subscriptions: Partial<DetectedSubscription>[];
  removed: Partial<DetectedSubscription>[];
  removedKnown: boolean;
  hasHistory: boolean;
} = { subscriptions: [], removed: [], removedKnown: true, hasHistory: true };
jest.mock('@/lib/hooks/useSubscriptions', () => ({
  useSubscriptions: () => ({
    ...data,
    isLoading: false,
    error: undefined,
    mutate: jest.fn(),
  }),
}));
jest.mock('@/lib/hooks/useFeatureDisclosure', () => ({
  useFeatureDisclosure: () => ({ isUnlocked: () => true }),
}));

// eslint-disable-next-line import/first
import SubscriptionsTopicPage from '../subscriptions/page';

const row = (merchant_pattern: string, status: DetectedSubscription['status']) => ({
  id: merchant_pattern,
  merchant_pattern,
  status,
  estimated_amount: 10,
  currency: 'EUR',
  frequency: 'monthly' as const,
  last_seen_at: new Date().toISOString(),
});

const show = () =>
  render(
    <ChakraProvider>
      <SubscriptionsTopicPage />
    </ChakraProvider>
  );

beforeEach(() => {
  data.subscriptions = [];
  data.removed = [];
  data.removedKnown = true;
  data.hasHistory = true;
});

it('every one removed: the list is there with "Removed" (and its Restore), not "none found"', () => {
  data.removed = [row('gym', 'dismissed')];
  show();
  expect(screen.getByRole('button', { name: 'removedList' })).toBeInTheDocument();
  expect(screen.queryByTestId('topic-empty')).not.toBeInTheDocument();
  expect(screen.queryByText('insightsHub.tile.subscriptionsNone')).not.toBeInTheDocument();
});

it('not enough history any more, but some were removed: Restore is still there', () => {
  data.hasHistory = false;
  data.removed = [row('gym', 'dismissed')];
  show();
  expect(screen.getByRole('button', { name: 'removedList' })).toBeInTheDocument();
  expect(screen.queryByTestId('topic-empty')).not.toBeInTheDocument();
});

it('only possibly unused ones: they are listed', () => {
  data.subscriptions = [row('magazine', 'unused')];
  show();
  expect(screen.getByText('magazine')).toBeInTheDocument();
  expect(screen.queryByTestId('topic-empty')).not.toBeInTheDocument();
});

it('none found and none removed: the page says so', () => {
  show();
  expect(screen.getByTestId('topic-empty')).toHaveTextContent('insightsHub.tile.subscriptionsNone');
});
