'use client';

/** Анализи → digest (17-4): the existing component, moved into its own page. */

import { WeeklyDigestCard } from '@/components/ai/WeeklyDigestCard';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useDigestTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function DigestTopicPage() {
  const topic = useDigestTopic();
  return (
    <InsightsSubPage topic={topic}>
      <WeeklyDigestCard />
    </InsightsSubPage>
  );
}
