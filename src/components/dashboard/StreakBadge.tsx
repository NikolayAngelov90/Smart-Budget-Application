'use client';

/**
 * StreakBadge Component — Story 15.1 (FR28)
 *
 * Compact daily/weekly logging streak display for the dashboard header.
 * Single mount point by design: Story 15.6's gamification opt-out will gate
 * exactly this component. Progressive disclosure — renders null until the
 * user has streak data. Status is conveyed by text + icons, never color
 * alone (15-8 groundwork).
 */

import { Box, HStack, Text, Tooltip } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useGamification } from '@/lib/hooks/useGamification';
import { useStreak } from '@/lib/hooks/useStreak';
import { NARROW_PAGE } from '@/lib/utils/largeText';
import {
  isFreezeAvailable,
  isStreakBroken,
  isoWeekKey,
  localDayKey,
  wasJustFrozen,
} from '@/lib/ai/streakEngine';

/**
 * `days` (17-6, the home page): the day streak alone, so it fits beside the greeting and does not
 * read as one count („Серия от 6 дни 3 седмици“). The weekly streak shows in the full badge on
 * /budgets, next to the achievements. Screen readers hear the full summary in both.
 */
export function StreakBadge({ variant = 'full' }: { variant?: 'full' | 'days' } = {}) {
  const t = useTranslations('streaks');
  const { enabled } = useGamification();
  const { data } = useStreak();

  // Story 15.6: master opt-out hides all gamification UI (data keeps accruing
  // server-side, so opting back in restores the streak intact)
  if (!enabled) return null;

  // Progressive disclosure: nothing until the first log creates streak state.
  // Errors stay quiet — keepPreviousData holds the last known streak.
  const streak = data?.streak;
  if (!streak || streak.current_streak <= 0) return null;

  // A streak whose gap can no longer be bridged is DEAD — showing a weeks-old
  // count as alive (with a "freeze ready" tooltip) would be a lie (15-1 review).
  // Hiding it is the no-guilt behavior; comeback flows are Story 15.4's job.
  const now = new Date();
  if (isStreakBroken(streak, localDayKey(now))) return null;

  // The engine stamps freeze_used_on with the MISSED day it bridged; the
  // bridging log lands exactly one day later (engine helper encodes this).
  const freezeJustUsed = wasJustFrozen(streak);
  const freezeAvailable = isFreezeAvailable(streak, isoWeekKey(now));

  const freezeStatus = freezeJustUsed
    ? t('freezeUsed')
    : freezeAvailable
      ? t('freezeAvailable')
      : t('freezeSpent');

  // One combined accessible summary: streak + longest + freeze status —
  // everything the tooltip shows, available without hover (15-8 groundwork)
  const summary = `${t('ariaSummary', {
    days: streak.current_streak,
    weeks: streak.weekly_streak,
    longest: streak.longest_streak,
  })}. ${freezeStatus}`;

  return (
    <>
      <Tooltip
        hasArrow
        label={`${t('longestLabel', { longest: streak.longest_streak })} · ${freezeStatus}`}
      >
        {/* Focusable so keyboard/touch users can open the tooltip; the aria-label
            carries the same information for screen readers */}
        <Box
          as="section"
          tabIndex={0}
          aria-label={summary}
          display="inline-flex"
          alignItems="center"
          px={3}
          py={1.5}
          bg="warning.subtle"
          borderWidth="1px"
          borderColor="warning.fg"
          borderRadius="full"
          minH={{ base: '44px', md: '36px' }}
          _focusVisible={{ boxShadow: 'outline' }}
          // Several lines do not fit a full round end; the flame stays beside the days.
          sx={{ [NARROW_PAGE]: { px: 'min(0.75rem, 3vw)', borderRadius: '28px' } }}
        >
          <HStack
            spacing={2}
            // The home page with enlarged text: the texts take the lines they need.
            sx={{ [NARROW_PAGE]: { flexWrap: 'wrap', '& > p': { whiteSpace: 'normal' } } }}
          >
            <Text aria-hidden="true" fontSize="md" lineHeight="1">
              🔥
            </Text>
            <Text fontSize="sm" fontWeight="semibold" color="warning.fg" whiteSpace="nowrap">
              {t('dayStreak', { days: streak.current_streak })}
            </Text>
            {variant === 'full' && streak.weekly_streak > 1 && (
              <Text fontSize="xs" color="warning.fg" whiteSpace="nowrap">
                {t('weekStreak', { weeks: streak.weekly_streak })}
              </Text>
            )}
            {freezeJustUsed && (
              <Text fontSize="xs" color="accent" whiteSpace="nowrap">
                ❄️ {t('freezeUsedShort')}
              </Text>
            )}
          </HStack>
        </Box>
      </Tooltip>
      {/* Story 15.8 (AC2): the badge's aria-label is read on FOCUS; this
          visually-hidden polite region announces streak CHANGES (increment,
          freeze) to screen readers without requiring focus. Mirrors the
          BudgetScoreRing pattern; content present at mount is not announced,
          only subsequent changes. */}
      <Box
        aria-live="polite"
        position="absolute"
        w="1px"
        h="1px"
        overflow="hidden"
        clipPath="inset(50%)"
      >
        {summary}
      </Box>
    </>
  );
}
