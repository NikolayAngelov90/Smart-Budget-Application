'use client';

/** Анализи → subscriptions (17-4): the existing component, moved into its own page. */

import { SubscriptionGraveyard } from '@/components/subscriptions/SubscriptionGraveyard';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useSubscriptionsTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function SubscriptionsTopicPage() {
  const topic = useSubscriptionsTopic();
  return (
    <InsightsSubPage topic={topic}>
      <SubscriptionGraveyard />
    </InsightsSubPage>
  );
}
