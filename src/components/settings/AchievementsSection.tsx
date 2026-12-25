'use client';

/**
 * AchievementsSection — Story 15.3 (FR30)
 *
 * Badge gallery, on /budgets next to the score since 17-5 (D2; it was in Settings →
 * Персонализация, where the on/off switch stays). Responsive 4/3/2-column grid. ALL catalog entries are always
 * visible — locked tiles show the condition as motivation (deliberately NO
 * progressive-disclosure null gate, unlike StreakBadge/BudgetScoreRing).
 * Unlocked: gold badge + unlock date. Gold = UX token #D69E2E.
 */

import { Badge, Box, Heading, SimpleGrid, Text, VStack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { ACHIEVEMENTS } from '@/lib/ai/achievementCatalog';
import { useAchievements } from '@/lib/hooks/useAchievements';
import { useGamification } from '@/lib/hooks/useGamification';
import type { UserAchievement } from '@/types/database.types';
import { formatDayWithYear } from '@/lib/utils/dateFormatter';
import { useAppLocale } from '@/i18n/useAppLocale';

const ACHIEVEMENT_GOLD = '#D69E2E';

export function AchievementsSection() {
  const t = useTranslations('achievements');
  // Locale-aware unlock dates — "Отключено на Jul 1, 2026" is not a sentence (15-3 review)
  const locale = useAppLocale();
  const { enabled } = useGamification();
  const { data } = useAchievements();

  // Story 15.6: master opt-out hides the gallery (unlocks are preserved and
  // reappear the moment the user opts back in)
  if (!enabled) return null;

  const unlockedByKey = new Map<string, UserAchievement>(
    (data?.achievements ?? []).map((a) => [a.achievement_key, a])
  );

  return (
    <Box as="section" aria-label={t('heading')}>
      <Heading as="h2" fontSize={{ base: '1.25rem', lg: '1.5rem' }} color="fg" mb={4}>
        {t('heading')}
      </Heading>
      <SimpleGrid columns={{ base: 2, md: 3, lg: 4 }} spacing={4}>
        {ACHIEVEMENTS.map(({ key }) => {
          const unlock = unlockedByKey.get(key);
          const name = t(`names.${key}`);
          const unlockedLabel = unlock
            ? t('unlockedOn', {
                date: formatDayWithYear(new Date(unlock.unlocked_at), locale),
              })
            : null;
          return (
            <VStack
              key={key}
              align="flex-start"
              spacing={1}
              p={3}
              borderWidth="2px"
              borderRadius="lg"
              borderColor={unlock ? ACHIEVEMENT_GOLD : 'surface.sunken'}
              bg={unlock ? 'achievement.surface' : 'surface.sunken'}
              // No faded opacity on a locked tile: at 0.75 its muted text fell below 4.5:1
              // (17-2). The grey emoji, the muted name and the badge say it is locked.
              // A group may carry a name; a plain div may not.
              role="group"
              aria-label={unlockedLabel ? `${name}, ${unlockedLabel}` : `${name}, ${t('locked')}`}
            >
              <Text
                aria-hidden="true"
                fontSize="2xl"
                lineHeight="1"
                filter={unlock ? undefined : 'grayscale(1)'}
              >
                🏅
              </Text>
              <Text fontSize="sm" fontWeight={600} color={unlock ? 'fg' : 'fg.muted'}>
                {name}
              </Text>
              <Text fontSize="xs" color="fg.muted">
                {t(`conditions.${key}`)}
              </Text>
              {unlockedLabel ? (
                <Badge
                  bg={ACHIEVEMENT_GOLD}
                  color="paper.900"
                  borderRadius="full"
                  px={2}
                  fontSize="0.65rem"
                >
                  {unlockedLabel}
                </Badge>
              ) : (
                // colorScheme="gray" resolved to gray.500 — 3.39:1 on the
                // warm card surface. fg.muted is a real text token.
                <Badge
                  variant="outline"
                  color="fg.muted"
                  boxShadow="inset 0 0 0px 1px var(--chakra-colors-border)"
                  borderRadius="full"
                  px={2}
                  fontSize="0.65rem"
                >
                  {t('locked')}
                </Badge>
              )}
            </VStack>
          );
        })}
      </SimpleGrid>
    </Box>
  );
}
