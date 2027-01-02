import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AppLayout } from '@/components/layout/AppLayout';
import { GoalsFrame } from '@/components/goals/GoalsFrame';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('goals');
  return { title: t('title') };
}

/** Цели in three tabs (17-8). The title and the tabs stay in place; each tab is its own page. */
export default function GoalsLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppLayout>
      <GoalsFrame>{children}</GoalsFrame>
    </AppLayout>
  );
}
