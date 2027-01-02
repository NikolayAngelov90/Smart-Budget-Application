import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { WhatIfSimulator } from '@/components/goals/WhatIfSimulator';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('goals');
  return { title: t('tab.whatIf') };
}

export default function WhatIfPage() {
  return <WhatIfSimulator />;
}
