import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { WishlistSection } from '@/components/goals/WishlistSection';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('goals');
  return { title: t('tab.wishlist') };
}

export default function WishlistPage() {
  return <WishlistSection />;
}
