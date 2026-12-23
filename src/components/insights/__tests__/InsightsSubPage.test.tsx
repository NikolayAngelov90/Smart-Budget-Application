/**
 * An Анализи topic page (17-4): back to Анализи, the topic's title as the page's one H1, and the
 * topic's component; a topic with no data yet says when it will appear instead (D4), the same
 * sentence as its row on the hub, never an empty page.
 */
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { InsightsSubPage } from '../InsightsSubPage';
import type { InsightsTopic } from '@/lib/insightsHub/useInsightsTopics';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    key === 'hub.tile.notYet' ? `Appears after ${String(params?.condition)}` : key,
}));

const topic = (over: Partial<InsightsTopic> = {}): InsightsTopic => ({
  id: 'heatmap',
  section: 'thisMonth',
  href: '/insights/heatmap',
  title: 'Heatmap',
  isLoading: false,
  ...over,
});

const wrap = (t: InsightsTopic) =>
  render(
    <ChakraProvider>
      <InsightsSubPage topic={t}>
        <div>the heatmap itself</div>
      </InsightsSubPage>
    </ChakraProvider>
  );

it('shows the component under the topic title, with the way back to Анализи', () => {
  wrap(topic());
  expect(screen.getByRole('heading', { level: 1, name: 'Heatmap' })).toBeInTheDocument();
  expect(screen.getByText('the heatmap itself')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'navigation.insights' })).toHaveAttribute(
    'href',
    '/insights'
  );
});

it('a topic with no data yet says when it will appear, instead of an empty component', () => {
  wrap(topic({ notYet: '7 days of data' }));
  expect(screen.getByTestId('topic-not-yet')).toHaveTextContent('Appears after 7 days of data');
  expect(screen.queryByText('the heatmap itself')).not.toBeInTheDocument();
});

it('a topic with no data and nothing to wait for shows its state message, never a blank page', () => {
  wrap(topic({ id: 'digest', title: 'Digest', emptyText: 'The digest appears after a week' }));
  expect(screen.getByTestId('topic-empty')).toHaveTextContent('The digest appears after a week');
  expect(screen.queryByText('the heatmap itself')).not.toBeInTheDocument();
});
