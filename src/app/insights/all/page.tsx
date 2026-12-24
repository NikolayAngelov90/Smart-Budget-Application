'use client';

/**
 * Анализи → Всички анализи (17-4): the full insight feed, as /insights was before it became the
 * hub (filters, search, hidden, pages, refresh). Old links with ?type= or ?page= are redirected
 * here (next.config.ts).
 */

import { Suspense } from 'react';
import { Center } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { SubPageShell } from '@/components/layout/SubPageShell';
import { InsightsPageContent } from '@/components/insights/InsightsPageContent';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';

export default function AllInsightsPage() {
  const t = useTranslations();
  const back = t('navigation.insights');
  return (
    <SubPageShell
      backHref="/insights"
      backLabel={back}
      backAriaLabel={back}
      title={t('insightsHub.all')}
    >
      <Suspense
        fallback={
          <Center w="full" py={12}>
            <LocalizedSpinner size="xl" color="accent" />
          </Center>
        }
      >
        <InsightsPageContent embedded />
      </Suspense>
    </SubPageShell>
  );
}
