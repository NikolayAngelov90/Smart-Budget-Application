'use client';

/** Анализи → recovery (17-4): the existing component, moved into its own page. */

import { RecoveryPlan } from '@/components/ai/RecoveryPlan';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useRecoveryTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function RecoveryTopicPage() {
  const topic = useRecoveryTopic();
  return (
    <InsightsSubPage topic={topic}>
      <RecoveryPlan />
    </InsightsSubPage>
  );
}
