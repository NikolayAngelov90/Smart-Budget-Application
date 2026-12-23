'use client';

/** Анализи → heatmap (17-4): the existing component, moved into its own page. */

import { SpendingHeatmap } from '@/components/ai/SpendingHeatmap';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useHeatmapTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function HeatmapTopicPage() {
  const topic = useHeatmapTopic();
  return (
    <InsightsSubPage topic={topic}>
      <SpendingHeatmap />
    </InsightsSubPage>
  );
}
