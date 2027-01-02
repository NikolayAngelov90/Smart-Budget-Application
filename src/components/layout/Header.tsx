'use client';

import { useEffect, useState } from 'react';
import {
  Box,
  Flex,
  Heading,
  HStack,
  IconButton,
  Avatar,
  useToast,
  useDisclosure,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { signOut } from '@/lib/auth/client';
import { clearServiceWorkerCaches } from '@/lib/swr/localStorageProvider';
import { SyncStatusIndicator } from '@/components/shared/SyncStatusIndicator';
import { AccountSheet } from './AccountSheet';
import { BrandMark } from './BrandMark';
import type { User } from '@supabase/supabase-js';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useErrorText } from '@/lib/errors/useErrorText';
import { HEADER_CONTAINER, NARROW_HEADER } from '@/lib/utils/largeText';

export function Header() {
  const toast = useToast();
  const errorText = useErrorText();
  const t = useTranslations('header');
  const supabase = createClient();
  const [user, setUser] = useState<User | null>(null);
  const { isOpen, onOpen, onClose } = useDisclosure();

  // Shared profile hook — same fetcher as settings page
  const { data: profile } = useUserProfile(!!user);

  useEffect(() => {
    const getUser = async () => {
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      setUser(currentUser);
    };

    getUser();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [supabase.auth]);

  const handleLogout = async () => {
    try {
      // The app's sign-out: it clears the saved cache before ending the session.
      await signOut();
    } catch (error) {
      toast({
        title: t('logoutError'),
        description: errorText(error),
        status: 'error',
        duration: 3000,
        isClosable: true,
      });
      return;
    }
    // The service worker's personal caches go before the reload, not cut off by it.
    await clearServiceWorkerCaches();
    // A reload, not router.push: it ends every request still in flight and all of SWR's state,
    // so no answer of the previous person can reach the next person's cache (review P2).
    window.location.assign('/login');
  };

  const displayName = profile?.display_name || user?.email?.split('@')[0] || 'User';

  return (
    <Box
      as="header"
      // Quiet Ledger: a light header floating over the warm-paper canvas — the
      // full-bleed banking bar is gone. A hairline + translucent blur give it
      // just enough presence without shouting.
      bg="surface.veil"
      color="fg"
      sx={{
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        '@supports not ((backdrop-filter: blur(14px)) or (-webkit-backdrop-filter: blur(14px)))': {
          backgroundColor: 'canvas',
        },
      }}
      // Story UX-1: fill the Dynamic Island / status-bar region and push content below it.
      pt={{ base: 'calc(0.75rem + env(safe-area-inset-top))', md: 3 }}
      pb={3}
      pl="calc(1rem + env(safe-area-inset-left))"
      pr="calc(1rem + env(safe-area-inset-right))"
      borderBottomWidth="1px"
      borderColor="border"
      position="sticky"
      top={0}
      zIndex={10}
    >
      <Flex
        align="center"
        maxW="container.xl"
        mx="auto"
        justify="space-between"
        sx={HEADER_CONTAINER}
      >
        {/* Left: brand mark (no hamburger — bottom tab bar is the sole mobile nav) */}
        {/* The brand, not a heading: each page has its own H1 (17-2). */}
        <Heading
          as="span"
          size="md"
          fontWeight="semibold"
          m={0}
          // Enlarged text: two lines, before the profile picture leaves the screen.
          sx={{ [NARROW_HEADER]: { minW: 0, '& p': { whiteSpace: 'normal' } } }}
        >
          <BrandMark />
        </Heading>

        {/* Right side: Sync Status + account avatar → bottom-sheet */}
        {user && (
          <HStack spacing={{ base: 2, sm: 3 }} flexShrink={0}>
            <Box
              display={{ base: 'none', sm: 'flex' }}
              // Enlarged text: the icon stays, and the words for a screen reader.
              sx={{
                [NARROW_HEADER]: {
                  '& .chakra-badge': {
                    position: 'absolute',
                    w: '1px',
                    h: '1px',
                    p: 0,
                    overflow: 'hidden',
                    clipPath: 'inset(50%)',
                  },
                },
              }}
            >
              <SyncStatusIndicator compact />
            </Box>
            <IconButton
              aria-label={t('userMenu')}
              onClick={onOpen}
              variant="ghost"
              borderRadius="full"
              _hover={{ bg: 'surface.hover' }}
              _active={{ bg: 'surface.sunken' }}
              icon={
                <Avatar
                  size="sm"
                  name={displayName}
                  src={profile?.profile_picture_url || undefined}
                  bg="accent"
                  color="fg.onAccent"
                />
              }
            />
          </HStack>
        )}
      </Flex>

      {user && (
        <AccountSheet
          isOpen={isOpen}
          onClose={onClose}
          email={user.email || ''}
          displayName={displayName}
          avatarUrl={profile?.profile_picture_url || undefined}
          onLogout={handleLogout}
        />
      )}
    </Box>
  );
}
