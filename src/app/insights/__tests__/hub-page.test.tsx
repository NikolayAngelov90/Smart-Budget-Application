/**
 * The Анализи hub page (17-4): every section with its topics as links to their pages (rows for
 * a phone, tiles for desktop), the latest insights with the way to the full feed, and a failed
 * fetch of the latest insights said as such, never as "no insights yet".
 */
import { render, screen, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import InsightsHubPage from '../page';
import type { InsightsTopic } from '@/lib/insightsHub/useInsightsTopics';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
jest.mock('@/i18n/useAppLocale', () => ({ useAppLocale: () => 'en' }));
jest.mock('@/lib/utils/insightText', () => ({
  getLocalizedInsightText: (insight: { title: string }) => ({ title: insight.title }),
}));

const swr = { data: undefined as unknown, error: undefined as unknown, isLoading: false };
jest.mock('swr', () => ({ __esModule: true, default: () => swr }));

const TOPICS: InsightsTopic[] = [
  ['categories', 'thisMonth'],
  ['forecast', 'thisMonth'],
  ['trends', 'overTime'],
  ['values', 'plans'],
  ['digest', 'digest'],
].map(([id, section]) => ({
  id: id as InsightsTopic['id'],
  section: section as InsightsTopic['section'],
  href: `/insights/${id}`,
  title: `title-${id}`,
  value: `value-${id}`,
  isLoading: false,
}));
jest.mock('@/lib/insightsHub/useInsightsTopics', () => ({
  ...jest.requireActual('@/lib/insightsHub/useInsightsTopics'),
  useInsightsTopics: () => TOPICS,
}));

const wrap = () =>
  render(
    <ChakraProvider>
      <InsightsHubPage />
    </ChakraProvider>
  );

beforeEach(() => {
  swr.data = { insights: [] };
  swr.error = undefined;
  swr.isLoading = false;
});

it('one H1, and every section with each of its topics as a row AND a tile to its page', () => {
  wrap();
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  for (const section of ['thisMonth', 'overTime', 'plans', 'digest']) {
    const region = document.getElementById(`insights-section-${section}`)!.closest('section')!;
    const inSection = TOPICS.filter((t) => t.section === section);
    for (const topic of inSection) {
      const links = within(region).getAllByRole('link', {
        name: new RegExp(`title-${topic.id}.*value-${topic.id}`),
        hidden: true, // one layout is hidden by CSS at each width: both must be there
      });
      expect(links.map((l) => l.getAttribute('href'))).toEqual([topic.href, topic.href]);
    }
  }
});

it('has a way back to Табло, for a phone (17-12)', () => {
  wrap();
  expect(screen.getByRole('link', { name: 'navigation.dashboard' })).toHaveAttribute(
    'href',
    '/dashboard'
  );
});

it('the latest insights link to the full feed', () => {
  swr.data = {
    insights: [{ id: 'i1', title: 'Food went up', created_at: '2026-12-20T10:00:00Z' }],
  };
  wrap();
  expect(screen.getByRole('link', { name: /Food went up/ })).toHaveAttribute(
    'href',
    '/insights/all'
  );
  expect(screen.getByRole('link', { name: /insightsHub\.all/ })).toHaveAttribute(
    'href',
    '/insights/all'
  );
});

it('no insights yet says so; a failed fetch says it failed, not "no insights yet"', () => {
  wrap();
  expect(screen.getByText('noInsightsYet')).toBeInTheDocument();
  swr.data = undefined;
  swr.error = new Error('down');
  wrap();
  expect(screen.getByTestId('latest-insights-error')).toHaveTextContent('failedToLoad');
});
