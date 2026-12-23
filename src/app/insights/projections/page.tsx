'use client';

/** Анализи → projections (17-4): the existing component, moved into its own page. */

import { AnnualizedProjections } from '@/components/ai/AnnualizedProjections';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useProjectionsTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function ProjectionsTopicPage() {
  const topic = useProjectionsTopic();
  return (
    <InsightsSubPage topic={topic}>
      <AnnualizedProjections />
    </InsightsSubPage>
  );
}
