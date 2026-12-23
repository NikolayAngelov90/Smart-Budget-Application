'use client';

/** Анализи → values (17-4): the existing component, moved into its own page. */

import { VStack } from '@chakra-ui/react';
import { ValuesSpendingCard } from '@/components/values/ValuesSpendingCard';
import { ValuesPlanSection } from '@/components/values/ValuesPlanSection';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useValuesTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function ValuesTopicPage() {
  const topic = useValuesTopic();
  return (
    <InsightsSubPage topic={topic}>
      <VStack align="stretch" spacing={6}>
        <ValuesSpendingCard />
        {/* The plan editor lives with what it shapes (spec principle 7; it was in Settings). */}
        <ValuesPlanSection />
      </VStack>
    </InsightsSubPage>
  );
}
