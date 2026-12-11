import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AppLayout } from '@/components/layout/AppLayout';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return { title: t('insights.pageTitle'), description: t('insights.pageSubtitle') };
}

export default function InsightsLayout({ children }: { children: React.ReactNode }) {
  return <AppLayout>{children}</AppLayout>;
}
