'use client';

import { Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';

/**
 * T10: the figures above leave out `count` amounts that have no stored value in the
 * person's base currency yet. Nothing when there are none. Every area that shows
 * stored amounts shows this with them (spec-currencies-goals-pdf.md 15.1).
 */
export function NotYetConverted({ count, mt = 2 }: { count: number; mt?: number }) {
  const t = useTranslations('common');
  if (count === 0) return null;
  return (
    <Text fontSize="xs" color="fg.muted" mt={mt} data-testid="not-yet-converted">
      {t('notYetConverted', { count })}
    </Text>
  );
}
