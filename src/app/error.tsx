'use client';

import { useEffect } from 'react';
import { StatusPage } from '@/components/common/StatusPage';

/**
 * A page that threw while rendering. The root layout is still there, so the
 * language and the theme are too; when IT is what failed, see global-error.tsx.
 */
export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error('Page failed to render:', error);
  }, [error]);

  return <StatusPage kind="error" onRetry={reset} />;
}
