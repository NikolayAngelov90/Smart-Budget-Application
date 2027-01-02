'use client';

/** Анализи → subscriptions (17-4): the existing component, moved into its own page. */

import { Link as ChakraLink } from '@chakra-ui/react';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { SubscriptionGraveyard } from '@/components/subscriptions/SubscriptionGraveyard';
import { InsightsSubPage } from '@/components/insights/InsightsSubPage';
import { useSubscriptionsTopic } from '@/lib/insightsHub/useInsightsTopics';

export default function SubscriptionsTopicPage() {
  const topic = useSubscriptionsTopic();
  const t = useTranslations('goals');
  return (
    <InsightsSubPage topic={topic}>
      <SubscriptionGraveyard />
      {/* What cancelling one would save (spec section 5: the two pages link to each other). */}
      <ChakraLink
        as={NextLink}
        href="/goals/what-if"
        color="accent"
        fontWeight="medium"
        alignSelf="flex-start"
        display="inline-flex"
        alignItems="center"
        minH="44px"
      >
        {t('tab.whatIf')}
      </ChakraLink>
    </InsightsSubPage>
  );
}
