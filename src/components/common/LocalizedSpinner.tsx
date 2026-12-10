'use client';

import { Spinner, type SpinnerProps } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';

/**
 * Chakra's Spinner announces a hard-coded English "Loading..." to screen
 * readers (its `label` defaults inside the component, so no theme setting can
 * change it), and every `<Button isLoading>` renders one. Use this everywhere:
 *   - on its own, instead of `<Spinner size="xl" />`;
 *   - in a loading button: `<Button isLoading spinner={<LocalizedSpinner />}>`.
 * Without a `size` it takes the button's text size, as Chakra's own button
 * spinner does. The lint rule "Library English" requires it.
 */
export function LocalizedSpinner({ size, ...props }: SpinnerProps) {
  const t = useTranslations('common');
  const sizing = size ? { size } : { width: '1em', height: '1em' };
  return <Spinner color="currentColor" label={t('loading')} {...sizing} {...props} />;
}
