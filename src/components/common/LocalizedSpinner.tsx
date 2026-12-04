'use client';

import { Spinner, type SpinnerProps } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';

/**
 * Chakra's Spinner announces a hard-coded English "Loading..." to screen
 * readers (its `label` defaults inside the component, so no theme setting can
 * change it), and every `<Button isLoading>` renders one. Pass this instead:
 * `<Button isLoading spinner={<LocalizedSpinner />}>`. The Bulgarian render
 * check found it on the sign-in pages (Phase B, PR 2).
 */
export function LocalizedSpinner(props: SpinnerProps) {
  const t = useTranslations('common');
  return <Spinner color="currentColor" width="1em" height="1em" label={t('loading')} {...props} />;
}
