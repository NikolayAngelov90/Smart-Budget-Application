'use client';

/** Анализи → month-over-month (17-4): the existing component, moved into its own page. */

import { MonthOverMonth } from '@/components/dashboard/MonthOverMonth';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useMonthOverMonthTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function MonthOverMonthTopicPage() {
  const topic = useMonthOverMonthTopic();
  return (
    <InsightsSubPage topic={topic}>
      <MonthOverMonth />
    </InsightsSubPage>
  );
}
