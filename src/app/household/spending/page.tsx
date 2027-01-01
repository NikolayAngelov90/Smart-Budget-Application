'use client';

/**
 * /household/spending (17-7): what the household spends together and what the app noticed about
 * it. Both cards came from the household page, unchanged, with the data they already had.
 */

import { VStack } from '@chakra-ui/react';
import { CombinedSpendingCard } from '@/components/household/CombinedSpendingCard';
import { HouseholdInsightsCard } from '@/components/household/HouseholdInsightsCard';
import { HouseholdSubPage } from '@/components/household/HouseholdSubPage';

export default function HouseholdSpendingPage() {
  return (
    <HouseholdSubPage titleKey="spendingTitle" descriptionKey="spendingSummary">
      <VStack align="stretch" spacing={6}>
        <CombinedSpendingCard />
        <HouseholdInsightsCard />
      </VStack>
    </HouseholdSubPage>
  );
}
