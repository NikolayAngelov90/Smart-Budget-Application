/**
 * Inactivity Warning Modal
 * Story 2.5: Session Management and Auto-Logout
 *
 * Displays a warning modal before auto-logout due to inactivity.
 * Shows countdown timer and allows user to extend session.
 */

import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  Button,
  Text,
  VStack,
  Icon,
} from '@chakra-ui/react';
import { WarningIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';

interface InactivityWarningModalProps {
  isOpen: boolean;
  timeRemaining: number; // seconds
  onExtendSession: () => void;
}

export function InactivityWarningModal({
  isOpen,
  timeRemaining,
  onExtendSession,
}: InactivityWarningModalProps) {
  const t = useTranslations('auth');
  // Format time as MM:SS
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onExtendSession}
      isCentered
      closeOnOverlayClick={false}
      closeOnEsc={false}
    >
      <ModalOverlay bg="blackAlpha.700" backdropFilter="blur(4px)" />
      <ModalContent mx={4}>
        <ModalHeader>
          <VStack spacing={3} align="center">
            <Icon as={WarningIcon} boxSize={12} color="warning.fg" />
            <Text fontSize="xl" fontWeight="bold">
              {t('inactivityTitle')}
            </Text>
          </VStack>
        </ModalHeader>

        <ModalBody>
          <VStack spacing={4} textAlign="center">
            <Text color="fg">
              {t.rich('inactivityBody', {
                time: formatTime(timeRemaining),
                b: (chunks) => <strong>{chunks}</strong>,
              })}
            </Text>
            <Text fontSize="sm" color="fg.muted">
              {t('inactivityReason')}
            </Text>
          </VStack>
        </ModalBody>

        <ModalFooter justifyContent="center">
          <Button
            bg="accent"
            color="fg.onAccent"
            _hover={{ bg: 'accent' }}
            _active={{ bg: 'accent' }}
            size="lg"
            minH="44px"
            px={8}
            onClick={onExtendSession}
            autoFocus
          >
            {t('stayLoggedIn')}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
