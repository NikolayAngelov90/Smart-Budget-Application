'use client';

/** Анализи → forecast (17-4): the existing component, moved into its own page. */

import { BudgetForecast } from '@/components/ai/BudgetForecast';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useForecastTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function ForecastTopicPage() {
  const topic = useForecastTopic();
  return (
    <InsightsSubPage topic={topic}>
      <BudgetForecast />
    </InsightsSubPage>
  );
}
