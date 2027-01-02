'use client';

/**
 * ComebackChallengeCard — Story 15.4 (FR31)
 *
 * Inline dashboard card for the active comeback challenge (UX: persistent
 * until completed/dismissed, manual dismiss — never a toast/overlay).
 * Copy celebrates the return; ZERO guilt words (AC4). Single mount point
 * (15-6 opt-out gates here later). Renders null unless a challenge is active.
 */

import { useState } from 'react';
import { Box, Button, Flex, Heading, Progress, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { NARROW_PAGE } from '@/lib/utils/largeText';
import { useComeback } from '@/lib/hooks/useComeback';
import { useGamification } from '@/lib/hooks/useGamification';
import { RESTORE_FRACTION } from '@/lib/ai/comebackEngine';
import { logger } from '@/lib/utils/logger';

export function ComebackChallengeCard() {
  const t = useTranslations('comeback');
  const { enabled } = useGamification();
  const { data, mutate } = useComeback();
  // Optimistic hide keyed to the CHALLENGE id — a future challenge B must not
  // inherit challenge A's dismissal in a long-lived tab (15-4 review)
  const [dismissedId, setDismissedId] = useState<string | null>(null);

  // Story 15.6: master opt-out hides all gamification UI
  if (!enabled) return null;

  const challenge = data?.challenge;
  if (!challenge || challenge.status !== 'active' || challenge.id === dismissedId) return null;
  // Never render an already-expired challenge as inviting (dashboard left
  // open across expiry — the promise it shows would be void)
  if (new Date(challenge.expires_at).getTime() <= Date.now()) return null;

  const loggedCount = Math.min(data?.loggedCount ?? 0, challenge.target_count);
  // The guaranteed restore floor — what completing brings back at minimum
  const restoreDays = Math.max(1, Math.floor(challenge.previous_streak * RESTORE_FRACTION));

  const handleDismiss = async () => {
    setDismissedId(challenge.id); // optimistic hide
    try {
      const response = await fetch('/api/comeback', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dismiss' }),
      });
      if (!response.ok) {
        // Server didn't dismiss (offline/500) — un-hide so the user can retry
        logger.warn('Comeback', `[COMEBACK_DISMISS_FAILED] status ${response.status}`);
        setDismissedId(null);
      }
    } catch (error) {
      // The card comes back (the screen does not pretend); the next dismiss retries.
      logger.warn('Comeback', '[COMEBACK_DISMISS_FAILED]', error);
      setDismissedId(null);
    } finally {
      mutate().catch(() => {
        // swallow-ok: only revalidates the challenge cache. The dismissal itself was
        // handled above (kept hidden, or logged and shown again); useComeback has
        // revalidateOnFocus: true, so the next focus refetches.
      });
    }
  };

  return (
    <Box
      as="section"
      aria-label={t('heading')}
      // Story 15.8: a persistent card is discoverable via its section landmark
      // + heading + keyboard-navigable controls — NOT an aria-live surface. An
      // aria-live on the whole card mounts with its content (doesn't announce
      // on appear) AND re-announces on every progress update (15-8 review).
      mb={{ base: 6, md: 8 }}
      p="min(1.25rem, 6.25vw)"
      borderWidth="2px"
      borderColor="warning.fg"
      borderRadius="xl"
      bg="warning.subtle"
    >
      <Flex
        justify="space-between"
        align="flex-start"
        gap={3}
        sx={{ [NARROW_PAGE]: { flexWrap: 'wrap' } }}
      >
        <Box>
          <Heading as="h2" fontSize="1.125rem" color="warning.fg">
            {t('heading')}
          </Heading>
          <Text fontSize="sm" color="fg" mt={1}>
            {t('body', { target: challenge.target_count })}
          </Text>
          <Text fontSize="xs" color="warning.fg" mt={1}>
            {t('restorePromise', { days: restoreDays })}
          </Text>
        </Box>
        <Button size="xs" variant="ghost" colorScheme="orange" onClick={handleDismiss}>
          {t('dismiss')}
        </Button>
      </Flex>
      <Box mt={3}>
        <Progress
          value={(loggedCount / challenge.target_count) * 100}
          size="sm"
          colorScheme="orange"
          borderRadius="full"
          aria-label={t('progress', { count: loggedCount, target: challenge.target_count })}
        />
        <Text fontSize="xs" color="fg.muted" mt={1}>
          {t('progress', { count: loggedCount, target: challenge.target_count })}
        </Text>
      </Box>
    </Box>
  );
}
