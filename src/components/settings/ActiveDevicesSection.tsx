'use client';

/**
 * Active Devices Section Component
 * Story 9-6: Complete Device Session Management
 *
 * AC-9.6.2: Settings page displays active device sessions
 * AC-9.6.3: User can edit device name inline
 * AC-9.6.4: Display last active timestamp
 * AC-9.6.5: User can revoke device session
 * AC-9.6.7: Cannot revoke current session
 * AC-9.6.8: Real-time updates via Supabase Realtime
 */

import { useState, useEffect, useRef } from 'react';
import {
  Card,
  CardBody,
  Heading,
  VStack,
  HStack,
  Text,
  Button,
  Input,
  IconButton,
  Skeleton,
  Alert,
  AlertIcon,
  useToast,
  useDisclosure,
  Tooltip,
  Box,
  Badge,
} from '@chakra-ui/react';
import { EditIcon, CheckIcon, CloseIcon } from '@chakra-ui/icons';
import { FaMobileAlt, FaTabletAlt, FaDesktop } from 'react-icons/fa';
import { formatDistanceToNow } from 'date-fns';
import { useTranslations } from 'next-intl';
import useSWR, { useSWRConfig } from 'swr';
import { createClient } from '@/lib/supabase/client';
import { ConfirmRevokeSessionModal } from './ConfirmRevokeSessionModal';
import type { DeviceSession } from '@/types/session.types';
import { getDateLocale } from '@/lib/utils/dateFormatter';
import { useAppLocale } from '@/i18n/useAppLocale';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';

interface SessionsResponse {
  data: DeviceSession[];
  current_session_token: string | null;
}

const fetcher = async (url: string): Promise<SessionsResponse> => {
  const res = await fetch(url);
  if (!res.ok) throw await apiErrorFrom(res);
  const data = await res.json();
  return { data: data.data, current_session_token: data.current_session_token };
};

export function ActiveDevicesSection() {
  const locale = useAppLocale();
  // SCOPED mutate — the global one binds to SWR's default cache, not this
  // app's localStorage provider (15-1).
  const { mutate } = useSWRConfig();

  const toast = useToast();
  const t = useTranslations('devices');
  const tCommon = useTranslations('common');

  // Fetch sessions with SWR
  const {
    data: response,
    error,
    isLoading,
  } = useSWR<SessionsResponse>('/api/user/sessions', fetcher);

  const sessions = response?.data;
  const currentSessionToken = response?.current_session_token || null;

  // State for editing device name
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editedName, setEditedName] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // State for revoke modal
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [sessionToRevoke, setSessionToRevoke] = useState<DeviceSession | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);

  // Ref for tracking component mount
  const isMounted = useRef(true);

  // AC-9.6.8: Set up Supabase Realtime subscription
  useEffect(() => {
    isMounted.current = true;
    const supabase = createClient();

    const channel = supabase
      .channel('user_sessions_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_sessions',
        },
        () => {
          // Revalidate sessions on any change
          if (isMounted.current) {
            mutate('/api/user/sessions');
          }
        }
      )
      .subscribe();

    return () => {
      isMounted.current = false;
      supabase.removeChannel(channel);
    };
    // `mutate` from useSWRConfig is referentially stable.
  }, [mutate]);

  // AC-9.6.4: Update timestamps every minute
  useEffect(() => {
    const interval = setInterval(() => {
      // Force re-render to update relative timestamps
      mutate('/api/user/sessions');
    }, 60000);

    return () => clearInterval(interval);
  }, [mutate]);

  // Get device icon based on device type
  const getDeviceIcon = (deviceType: string) => {
    switch (deviceType) {
      case 'mobile':
        return FaMobileAlt;
      case 'tablet':
        return FaTabletAlt;
      default:
        return FaDesktop;
    }
  };

  // AC-9.6.3: Start editing device name
  const handleStartEdit = (session: DeviceSession) => {
    setEditingSessionId(session.id);
    setEditedName(session.device_name);
  };

  // AC-9.6.3: Cancel editing
  const handleCancelEdit = () => {
    setEditingSessionId(null);
    setEditedName('');
  };

  // AC-9.6.3: Save device name (optimistic UI)
  const handleSaveName = async (sessionId: string) => {
    if (!editedName.trim()) {
      toast({
        title: t('deviceNameEmpty'),
        status: 'error',
        duration: 3000,
      });
      return;
    }

    setIsSaving(true);

    try {
      // Optimistic update
      const optimisticSessions = sessions?.map((s) =>
        s.id === sessionId ? { ...s, device_name: editedName.trim() } : s
      );
      if (response) {
        mutate('/api/user/sessions', { ...response, data: optimisticSessions || [] }, false);
      }

      const res = await fetch(`/api/user/sessions/${sessionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_name: editedName.trim() }),
      });

      if (!res.ok) {
        throw new Error('Failed to update device name');
      }

      // Revalidate
      await mutate('/api/user/sessions');

      toast({
        title: t('deviceNameUpdated'),
        status: 'success',
        duration: 3000,
      });

      handleCancelEdit();
    } catch {
      // Revert optimistic update
      await mutate('/api/user/sessions');

      toast({
        title: t('deviceNameUpdateFailed'),
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsSaving(false);
    }
  };

  // AC-9.6.5: Open revoke modal
  const handleOpenRevokeModal = (session: DeviceSession) => {
    setSessionToRevoke(session);
    onOpen();
  };

  // AC-9.6.5: Revoke session (optimistic UI)
  const handleConfirmRevoke = async () => {
    if (!sessionToRevoke) return;

    setIsRevoking(true);

    try {
      // Optimistic update - remove session from list
      const optimisticSessions = sessions?.filter((s) => s.id !== sessionToRevoke.id);
      if (response) {
        mutate('/api/user/sessions', { ...response, data: optimisticSessions || [] }, false);
      }

      const res = await fetch(`/api/user/sessions/${sessionToRevoke.id}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        throw new Error('Failed to revoke session');
      }

      // Revalidate
      await mutate('/api/user/sessions');

      toast({
        title: t('deviceRevoked'),
        description: t('deviceLoggedOut', { device: sessionToRevoke.device_name }),
        status: 'success',
        duration: 3000,
      });

      onClose();
      setSessionToRevoke(null);
    } catch {
      // Revert optimistic update
      await mutate('/api/user/sessions');

      toast({
        title: t('deviceRevokeFailed'),
        status: 'error',
        duration: 3000,
      });
    } finally {
      setIsRevoking(false);
    }
  };

  // Check if session is current session using the token returned by the API
  const isCurrentSession = (session: DeviceSession) => {
    if (currentSessionToken) {
      return session.session_token === currentSessionToken;
    }
    // Fallback: assume most recently active is current (first in sorted list)
    return sessions ? sessions[0]?.id === session.id : false;
  };

  // Loading state
  if (isLoading) {
    return (
      <Card>
        <CardBody>
          <VStack align="stretch" spacing={4}>
            <Heading size="md">{t('title')}</Heading>
            <Skeleton height="80px" />
            <Skeleton height="80px" />
          </VStack>
        </CardBody>
      </Card>
    );
  }

  // Error state
  if (error) {
    return (
      <Card>
        <CardBody>
          <VStack align="stretch" spacing={4}>
            <Heading size="md">{t('title')}</Heading>
            <Alert status="error">
              <AlertIcon />
              {t('loadFailed')}
            </Alert>
          </VStack>
        </CardBody>
      </Card>
    );
  }

  // Empty state
  if (!sessions || sessions.length === 0) {
    return (
      <Card>
        <CardBody>
          <VStack align="stretch" spacing={4}>
            <Heading size="md">{t('title')}</Heading>
            <Text color="fg.muted">{t('noSessions')}</Text>
          </VStack>
        </CardBody>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardBody>
          <VStack align="stretch" spacing={4}>
            <Heading size="md">{t('title')}</Heading>
            <Text color="fg.muted" fontSize="sm">
              {t('description')}
            </Text>

            <VStack
              align="stretch"
              spacing={3}
              divider={<Box borderBottom="1px" borderColor="border" />}
            >
              {sessions.map((session) => {
                const isCurrent = isCurrentSession(session);
                const DeviceIcon = getDeviceIcon(session.device_type);
                const isEditing = editingSessionId === session.id;

                return (
                  <HStack key={session.id} spacing={4} py={2} align="start">
                    {/* Device Icon */}
                    <Box
                      p={2}
                      bg={isCurrent ? 'accent.subtle' : 'surface.sunken'}
                      borderRadius="md"
                      color={isCurrent ? 'accent' : 'fg.subtle'}
                    >
                      <Box as={DeviceIcon} boxSize={5} />
                    </Box>

                    {/* Device Info */}
                    <VStack align="start" flex={1} spacing={1}>
                      <HStack>
                        {isEditing ? (
                          <HStack>
                            <Input
                              size="sm"
                              value={editedName}
                              onChange={(e) => setEditedName(e.target.value)}
                              maxW="200px"
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveName(session.id);
                                if (e.key === 'Escape') handleCancelEdit();
                              }}
                            />
                            <IconButton
                              aria-label={tCommon('save')}
                              icon={<CheckIcon />}
                              size="sm"
                              colorScheme="green"
                              onClick={() => handleSaveName(session.id)}
                              isLoading={isSaving}
                              spinner={<LocalizedSpinner />}
                            />
                            <IconButton
                              aria-label={tCommon('cancel')}
                              icon={<CloseIcon />}
                              size="sm"
                              variant="ghost"
                              onClick={handleCancelEdit}
                            />
                          </HStack>
                        ) : (
                          <>
                            <Text fontWeight="medium">{session.device_name}</Text>
                            {isCurrent && (
                              <Badge colorScheme="brand" fontSize="xs">
                                {t('currentDevice')}
                              </Badge>
                            )}
                            <IconButton
                              aria-label={t('editName')}
                              icon={<EditIcon />}
                              size="xs"
                              variant="ghost"
                              onClick={() => handleStartEdit(session)}
                            />
                          </>
                        )}
                      </HStack>

                      <HStack spacing={2} color="fg.subtle" fontSize="sm">
                        <Text>{session.browser || t('unknownBrowser')}</Text>
                        <Text>•</Text>
                        {/* AC-9.6.4: Last active timestamp */}
                        <Text>
                          {t('lastActive', {
                            time: formatDistanceToNow(new Date(session.last_active), {
                              addSuffix: true,
                              locale: getDateLocale(locale),
                            }),
                          })}
                        </Text>
                      </HStack>
                    </VStack>

                    {/* Revoke Button */}
                    <Tooltip
                      label={isCurrent ? t('cannotRevokeCurrent') : t('revokeAccess')}
                      hasArrow
                    >
                      <Button
                        size="sm"
                        colorScheme="red"
                        variant="ghost"
                        isDisabled={isCurrent}
                        onClick={() => handleOpenRevokeModal(session)}
                      >
                        {t('revokeAccess')}
                      </Button>
                    </Tooltip>
                  </HStack>
                );
              })}
            </VStack>
          </VStack>
        </CardBody>
      </Card>

      {/* AC-9.6.6: Confirmation Modal */}
      <ConfirmRevokeSessionModal
        isOpen={isOpen}
        onClose={() => {
          onClose();
          setSessionToRevoke(null);
        }}
        onConfirm={handleConfirmRevoke}
        deviceName={sessionToRevoke?.device_name || ''}
        isLoading={isRevoking}
      />
    </>
  );
}
