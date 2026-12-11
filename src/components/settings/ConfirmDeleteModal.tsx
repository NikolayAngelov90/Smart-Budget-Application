'use client';

/**
 * Confirm Delete Modal Component
 * Story 8.3: Settings Page and Account Management
 *
 * AC-8.3.8: Account deletion confirmation modal
 * - Warning message
 * - Password input for verification
 * - Cancel and Confirm buttons
 */

import { useState } from 'react';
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
  Link,
  Input,
  FormControl,
  FormLabel,
  VStack,
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
} from '@chakra-ui/react';
import { WarningIcon } from '@chakra-ui/icons';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { useErrorText } from '@/lib/errors/useErrorText';
import { useAppLocale } from '@/i18n/useAppLocale';
import { confirmsDeletion } from '@/components/settings/deleteConfirmWord';

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (password: string) => Promise<void>;
  isDeleting: boolean;
}

export function ConfirmDeleteModal({
  isOpen,
  onClose,
  onConfirm,
  isDeleting,
}: ConfirmDeleteModalProps) {
  const t = useTranslations('settings');
  const tCommon = useTranslations('common');
  const locale = useAppLocale();
  const word = t('deleteConfirmWord');
  const [password, setPassword] = useState('');
  const [typedWord, setTypedWord] = useState('');
  const confirmed = confirmsDeletion(typedWord, word, locale);
  const [error, setError] = useState('');
  const errorText = useErrorText();

  const handleConfirm = async () => {
    if (!password) {
      setError(t('passwordRequired'));
      return;
    }

    setError('');

    try {
      await onConfirm(password);
    } catch (err) {
      setError(errorText(err, t('accountDeleteFailed')));
    }
  };

  const handleClose = () => {
    setPassword('');
    setTypedWord('');
    setError('');
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="lg" isCentered>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader color="danger.fg" display="flex" alignItems="center" gap={2}>
          <WarningIcon />
          {t('deleteAccountPermanently')}
        </ModalHeader>
        <ModalCloseButton aria-label={tCommon('close')} />

        <ModalBody>
          <VStack spacing={4} align="stretch">
            <Alert status="error" variant="subtle">
              <AlertIcon />
              <VStack align="start" spacing={1}>
                <AlertTitle>{t('cannotBeUndone')}</AlertTitle>
                <AlertDescription>{t('allDataDeleted')}</AlertDescription>
              </VStack>
            </Alert>

            {/* The export is on its own page since the settings were split (Story 16-8). */}
            <Text color="fg.muted">
              {t.rich('exportBeforeDelete', {
                button: t('exportAllTransactions'),
                page: t('exportData'),
                link: (chunks) => (
                  <Link
                    as={NextLink}
                    href="/settings/data"
                    color="accent"
                    textDecoration="underline"
                  >
                    {chunks}
                  </Link>
                ),
              })}
            </Text>

            <FormControl isRequired>
              <FormLabel>{t('enterPasswordToConfirm')}</FormLabel>
              <Input
                type="password"
                placeholder={t('yourPassword')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                isDisabled={isDeleting}
                autoFocus
              />
            </FormControl>

            <FormControl isRequired>
              <FormLabel>{t('deleteAccountConfirm', { word })}</FormLabel>
              <Input
                value={typedWord}
                onChange={(e) => setTypedWord(e.target.value)}
                isDisabled={isDeleting}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                data-testid="delete-confirm-word"
              />
            </FormControl>

            {error && (
              <Alert status="error">
                <AlertIcon />
                {error}
              </Alert>
            )}
          </VStack>
        </ModalBody>

        <ModalFooter gap={3}>
          <Button variant="ghost" onClick={handleClose} isDisabled={isDeleting}>
            {tCommon('cancel')}
          </Button>
          <Button
            colorScheme="red"
            onClick={handleConfirm}
            isDisabled={!confirmed}
            isLoading={isDeleting}
            spinner={<LocalizedSpinner />}
            loadingText={t('deletingAccount')}
          >
            {t('confirmDeletion')}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
