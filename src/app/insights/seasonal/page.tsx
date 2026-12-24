'use client';

/** Анализи → seasonal (17-4): the existing component, moved into its own page. */

import { SeasonalAwareness } from '@/components/ai/SeasonalAwareness';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useSeasonalTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function SeasonalTopicPage() {
  const topic = useSeasonalTopic();
  return (
    <InsightsSubPage topic={topic}>
      <SeasonalAwareness />
    </InsightsSubPage>
  );
}
