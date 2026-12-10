'use client';

import { useEffect } from 'react';
import {
  Alert,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Box,
  CloseButton,
  type createRenderToast,
  type ToastProps,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';

/**
 * Chakra's own toast, with its close button in the reader's language.
 *
 * Chakra renders `<CloseButton>` inside its Toast with a hard-coded
 * `aria-label="Close"` and no prop to change it, so a Bulgarian screen-reader
 * user heard "Close" on every closable toast in the app. This is the same
 * markup (@chakra-ui/react toast/toast.tsx), with that one label translated.
 */
export function LocalizedToast(props: ToastProps) {
  const t = useTranslations('common');
  const {
    status,
    variant = 'solid',
    id,
    title,
    isClosable,
    onClose,
    description,
    colorScheme,
    icon,
  } = props;

  return (
    <Alert
      addRole={false}
      status={status}
      variant={variant}
      id={id ? `toast-${id}` : undefined}
      alignItems="start"
      borderRadius="md"
      boxShadow="lg"
      paddingEnd={8}
      textAlign="start"
      width="auto"
      colorScheme={colorScheme}
    >
      <AlertIcon>{icon}</AlertIcon>
      <Box flex="1" maxWidth="100%">
        {title && <AlertTitle id={id ? `toast-${id}-title` : undefined}>{title}</AlertTitle>}
        {description && (
          <AlertDescription id={id ? `toast-${id}-description` : undefined} display="block">
            {description}
          </AlertDescription>
        )}
      </Box>
      {isClosable && (
        <CloseButton
          size="sm"
          onClick={onClose}
          position="absolute"
          insetEnd={1}
          top={1}
          aria-label={t('close')}
        />
      )}
    </Alert>
  );
}

/**
 * Passed to ChakraProvider, so every `useToast()` in the app uses it. The type
 * is createRenderToast's: it reads `toastComponent` from these options, while
 * the provider's own option type omits it.
 */
type ToastDefaults = NonNullable<Parameters<typeof createRenderToast>[0]>;
export const TOAST_OPTIONS: { defaultOptions: ToastDefaults } = {
  defaultOptions: { toastComponent: LocalizedToast },
};

const REGION_ID = 'chakra-toast-manager-';
const REGION_KEY: Record<string, string> = {
  top: 'toastRegionTop',
  'top-left': 'toastRegionTopLeft',
  'top-right': 'toastRegionTopRight',
  bottom: 'toastRegionBottom',
  'bottom-left': 'toastRegionBottomLeft',
  'bottom-right': 'toastRegionBottomRight',
};

/**
 * Names Chakra's six toast regions in the reader's language.
 *
 * Every page carries them, labelled "Notifications-top", "Notifications-top-left"
 * ... by Chakra's ToastProvider, with no prop to change it. The label is a
 * constant there, so React never writes it again and setting it once per
 * language holds. The regions live in a portal that can mount after this
 * effect, hence the observer, which stops as soon as they exist.
 */
export function ToastRegionLabels() {
  const t = useTranslations('common');

  useEffect(() => {
    const label = () => {
      const regions = document.querySelectorAll(`[id^="${REGION_ID}"]`);
      regions.forEach((region) => {
        const key = REGION_KEY[region.id.slice(REGION_ID.length)];
        if (key) region.setAttribute('aria-label', t(key));
      });
      return regions.length > 0;
    };
    if (label()) return;
    const observer = new MutationObserver(() => {
      if (label()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [t]);

  return null;
}
