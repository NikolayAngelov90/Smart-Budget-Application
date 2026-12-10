'use client';

/**
 * Confirm Revoke Session Modal Component
 * Story 9-6: Complete Device Session Management
 *
 * AC-9.6.6: Confirmation modal required before revoking session
 */

import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
  Button,
  Text,
  VStack,
  Alert,
  AlertIcon,
} from '@chakra-ui/react';
import { WarningIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import type { ConfirmRevokeSessionModalProps } from '@/types/session.types';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';

export function ConfirmRevokeSessionModal({
  isOpen,
  onClose,
  onConfirm,
  deviceName,
  isLoading = false,
}: ConfirmRevokeSessionModalProps) {
  const t = useTranslations('devices');
  const tCommon = useTranslations('common');
  return (
    <Modal isOpen={isOpen} onClose={onClose} size="md" isCentered>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader color="warning.fg" display="flex" alignItems="center" gap={2}>
          <WarningIcon />
          {t('revokeModalTitle')}
        </ModalHeader>
        <ModalCloseButton aria-label={tCommon('close')} />

        <ModalBody>
          <VStack spacing={4} align="stretch">
            <Alert status="warning" variant="subtle">
              <AlertIcon />
              {t('revokeModalWarning')}
            </Alert>

            <Text>
              {t.rich('revokeModalBody', {
                device: deviceName,
                b: (chunks) => (
                  <Text as="span" fontWeight="bold">
                    {chunks}
                  </Text>
                ),
              })}
            </Text>
          </VStack>
        </ModalBody>

        <ModalFooter gap={3}>
          <Button variant="ghost" onClick={onClose} isDisabled={isLoading}>
            {tCommon('cancel')}
          </Button>
          <Button
            colorScheme="orange"
            onClick={onConfirm}
            isLoading={isLoading}
            spinner={<LocalizedSpinner />}
            loadingText={t('revoking')}
          >
            {t('revokeAccess')}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
