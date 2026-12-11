import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { StatusPage } from '@/components/common/StatusPage';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pages');
  return { title: t('notFoundTitle') };
}

/** Every address with no page. Next.js serves it with status 404. */
export default function NotFound() {
  return <StatusPage kind="notFound" />;
}
