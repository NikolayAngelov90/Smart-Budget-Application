'use client';

/** Анализи → trends (17-4): the existing component, moved into its own page. */

import { SpendingTrendsChart } from '@/components/dashboard/SpendingTrendsChart';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useTrendsTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function TrendsTopicPage() {
  const topic = useTrendsTopic();
  return (
    <InsightsSubPage topic={topic}>
      <SpendingTrendsChart months={6} height={300} />
    </InsightsSubPage>
  );
}
