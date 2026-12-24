'use client';

/** Анализи → categories (17-4): the existing component, moved into its own page. */

import { CategorySpendingChart } from '@/components/dashboard/CategorySpendingChart';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useCategoriesTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function CategoriesTopicPage() {
  const topic = useCategoriesTopic();
  return (
    <InsightsSubPage topic={topic}>
      <CategorySpendingChart chartType="donut" height={300} />
    </InsightsSubPage>
  );
}
