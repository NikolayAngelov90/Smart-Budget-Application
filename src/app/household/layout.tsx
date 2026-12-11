import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AppLayout } from '@/components/layout/AppLayout';
import { HouseholdRealtimeProvider } from '@/components/household/HouseholdRealtimeProvider';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('navigation.household'), description: t('householdDashboard.subtitle') };
}

/**
 * Story 17.1: the realtime revalidation is mounted HERE rather than on each
 * page, so it survives navigation between the index and its sub-pages. This
 * file stays a server component because it exports `generateMetadata`, so the
 * subscription lives in a client child.
 */
export default function HouseholdLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppLayout>
      <HouseholdRealtimeProvider>{children}</HouseholdRealtimeProvider>
    </AppLayout>
  );
}
