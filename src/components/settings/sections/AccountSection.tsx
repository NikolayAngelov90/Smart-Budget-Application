'use client';

/**
 * Account — profile picture, display name, email. Story 16.8 moved this out of
 * the monolithic settings page; the fields and handlers are unchanged.
 */

import {
  Button,
  Card,
  CardBody,
  FormControl,
  FormErrorMessage,
  FormLabel,
  Input,
  Text,
  VStack,
} from '@chakra-ui/react';
import { format } from 'date-fns';
import { useTranslations } from 'next-intl';
import { ProfilePictureUpload } from '@/components/settings/ProfilePictureUpload';
import { useSettingsProfile } from '@/lib/hooks/useSettingsProfile';
import { SettingsSectionGate } from '@/components/settings/SettingsSectionGate';
import { useNameMessage } from '@/lib/validation/useNameMessage';
import { getDateLocale } from '@/lib/utils/dateFormatter';
import { useAppLocale } from '@/i18n/useAppLocale';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';

export function AccountSection() {
  const locale = useAppLocale();
  const t = useTranslations('settings');
  const {
    status,
    reload,
    profile,
    displayName,
    setDisplayName,
    displayNameError,
    isSavingProfile,
    updateProfile,
  } = useSettingsProfile();
  const nameMessage = useNameMessage();

  return (
    <SettingsSectionGate status={status} onRetry={reload}>
      <Card>
        <CardBody>
          <VStack spacing={6} align="stretch">
            <VStack spacing={4}>
              <ProfilePictureUpload
                currentPictureUrl={profile?.profile_picture_url || null}
                displayName={displayName}
                email={profile?.email || ''}
                // Refetch through the hook, not just into the SWR cache: this
                // section reads `profile` from the hook's own state, and
                // `currentPictureUrl` feeds both the avatar and the Remove
                // button. Writing only to PROFILE_KEY updated the header while
                // leaving this card on the stale URL — the new picture appeared
                // to revert the moment the success toast fired.
                onUploadSuccess={() => void reload()}
              />
              {profile?.created_at &&
                (() => {
                  try {
                    const date = new Date(profile.created_at);
                    if (!isNaN(date.getTime())) {
                      return (
                        <Text fontSize="sm" color="fg.muted">
                          {t('memberSince')}{' '}
                          {format(date, 'MMMM yyyy', { locale: getDateLocale(locale) })}
                        </Text>
                      );
                    }
                  } catch {
                    // swallow-ok: format throws only for an invalid date (already
                    // filtered by isNaN above); the "member since" line is then left
                    // out rather than shown wrong.
                  }
                  return null;
                })()}
            </VStack>

            <FormControl isInvalid={!!displayNameError}>
              <FormLabel>{t('displayName')}</FormLabel>
              <Input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('displayNamePlaceholder')}
              />
              <FormErrorMessage>{nameMessage(displayNameError, 'displayName')}</FormErrorMessage>
            </FormControl>

            <FormControl>
              <FormLabel>{t('email')}</FormLabel>
              <Input value={profile?.email || ''} isReadOnly bg="surface.sunken" />
              <Text fontSize="xs" color="fg.subtle" mt={1}>
                {t('emailReadOnly')}
              </Text>
            </FormControl>

            <Button
              colorScheme="brand"
              onClick={updateProfile}
              isLoading={isSavingProfile}
              spinner={<LocalizedSpinner />}
              loadingText={t('saving')}
              isDisabled={displayName === (profile?.display_name || '')}
            >
              {t('saveProfile')}
            </Button>
          </VStack>
        </CardBody>
      </Card>
    </SettingsSectionGate>
  );
}
