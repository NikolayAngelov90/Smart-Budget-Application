'use client';

/**
 * Домакинство, the hub (17-7; spec-epic-17-one-topic-per-page.md section 3, wireframe 4): a small
 * summary, then five rows, each one tap from its page. On a phone the summary comes first and the
 * rows are a title and a live value; on desktop the rows are on the left, with their
 * descriptions, and the summary is on the right.
 *
 * No primary action here: each thing you come to do is on its row's page. Member removal is
 * destructive and is on /household/members, not here.
 *
 * Realtime revalidation is in `layout.tsx` (HouseholdRealtimeProvider), so it works on whichever
 * page is open.
 */

import {
  Box,
  Card,
  CardBody,
  Container,
  Grid,
  Heading,
  Skeleton,
  Text,
  VStack,
} from '@chakra-ui/react';
import { CalendarIcon, LockIcon, StarIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import { useAppLocale } from '@/i18n/useAppLocale';
import { HouseholdCreateCard } from '@/components/household/HouseholdCreateCard';
import { HouseholdSummaryCard } from '@/components/household/HouseholdSummaryCard';
import { ChartIcon } from '@/components/icons/ChartIcon';
import { HouseholdIcon } from '@/components/icons/HouseholdIcon';
import { HubRow, HubRowGroup, type HubRowProps } from '@/components/layout/HubRow';
import { useAllowance } from '@/lib/hooks/useAllowance';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { useHouseholdGoals } from '@/lib/hooks/useHouseholdGoals';
import { useHouseholdMembers } from '@/lib/hooks/useHouseholdMembers';
import { formatAmount, formatEstimate } from '@/lib/utils/formatAmount';
import type { HouseholdPreset, HouseholdWithRole } from '@/types/database.types';

/**
 * The five rows. Order: what you come to look at, who is in the household, what the others see
 * of your spending, the money arrangements, the shared goals. A value that is not known (a failed
 * read) or not there (no preset, no allowance, no goal) is left out: the row still opens its page.
 * A failed read is retried, and each retry says "loading" again: that is not shown.
 */
function useHouseholdRows(household: HouseholdWithRole): HubRowProps[] {
  const t = useTranslations('householdDashboard');
  const tHousehold = useTranslations('household');
  const locale = useAppLocale();
  const members = useHouseholdMembers();
  const allowance = useAllowance();
  const goals = useHouseholdGoals();

  const presetName: Record<HouseholdPreset, string> = {
    newlyweds: t('presetNewlyweds'),
    roommates: t('presetRoommates'),
    partners: t('presetPartners'),
    custom: tHousehold('presetCustom'),
  };
  const saved = allowance.status?.allowance;
  // The browser's saved copy can still be the former household's for a moment after a move.
  const mine = saved?.household_id === household.id ? saved : null;
  // "150 €" as in the wireframe; an amount with cents keeps them.
  const mineAmount =
    mine &&
    (Number.isInteger(Number(mine.monthly_amount))
      ? formatEstimate(Number(mine.monthly_amount), mine.currency, locale)
      : formatAmount(Number(mine.monthly_amount), mine.currency, locale));

  return [
    {
      // No value: the summary already shows the month's shared total (Niki, 2026-12-23).
      href: '/household/spending',
      icon: ChartIcon,
      title: t('spendingTitle'),
      description: t('spendingSummary'),
    },
    {
      href: '/household/members',
      icon: HouseholdIcon,
      title: t('membersTitle'),
      description: t('membersSummary'),
      isLoading: members.isLoading && !members.error,
      value: members.members.length
        ? t('membersValue', { count: members.members.length })
        : undefined,
    },
    {
      href: '/household/sharing',
      icon: LockIcon,
      title: t('sharingTitle'),
      description: t('sharingSummary'),
      value: household.preset ? presetName[household.preset] : undefined,
    },
    {
      href: '/household/money',
      icon: CalendarIcon,
      title: t('moneyTitle'),
      description: t('moneySummary'),
      isLoading: allowance.isLoading && !allowance.error,
      value: mineAmount ? t('allowanceValue', { amount: mineAmount }) : undefined,
    },
    {
      href: '/household/goals',
      icon: StarIcon,
      title: t('goalsTitle'),
      description: t('goalsSummary'),
      isLoading: goals.isLoading && !goals.error,
      value: goals.goals.length ? t('goalsValue', { count: goals.goals.length }) : undefined,
    },
  ];
}

/** Mounted only for a member, so nobody else asks for a household's figures. */
function HouseholdHub({ household }: { household: HouseholdWithRole }) {
  const rows = useHouseholdRows(household);
  return (
    <Grid
      templateColumns={{ base: '1fr', lg: '2fr 1fr' }}
      gap={{ base: 4, md: 6 }}
      alignItems="start"
    >
      {/* First for a phone and a screen reader; on desktop it stands on the right. It holds
          nothing to focus, so the Tab order still follows what is seen. */}
      <Box order={{ base: 0, lg: 1 }} minW={0}>
        <HouseholdSummaryCard />
      </Box>
      <Box minW={0}>
        <HubRowGroup>
          {rows.map((row) => (
            // On a phone no description: it would not fit on one line (Niki, 2026-12-23).
            <HubRow key={row.href} {...row} descriptionOnPhone={false} valuePosition="wrap" />
          ))}
        </HubRowGroup>
      </Box>
    </Grid>
  );
}

export default function HouseholdPage() {
  const t = useTranslations('householdDashboard');
  const tHousehold = useTranslations('household');
  const { household, isKnown, isLoading, error } = useHousehold();
  // Nothing was ever read. A failed REFRESH is not this: someone known to be in no household keeps
  // the create form, and what they have typed in it.
  const unreadable = !!error && !isKnown && !household;
  const notIn = !household && !unreadable && !isLoading;

  return (
    <Container maxW="container.lg" px={{ base: 4, md: 6 }} py={{ base: 4, md: 8 }}>
      <Box mb={6}>
        <Heading as="h1" size="xl" color="fg" fontFamily="heading" letterSpacing="tight">
          {t('title')}
        </Heading>
        {notIn && (
          <Text fontSize="sm" color="fg.subtle" mt={1}>
            {t('subtitle')}
          </Text>
        )}
      </Box>

      {household ? (
        <HouseholdHub household={household} />
      ) : unreadable ? (
        /* NOT the create form: a member was offered to create a household. Before the loading
           state, which every retry enters again. */
        <Card>
          <CardBody>
            <Text color="fg.muted" role="alert">
              {tHousehold('loadError')}
            </Text>
          </CardBody>
        </Card>
      ) : isLoading ? (
        /* …and neither is "still loading" (17-1). */
        <VStack align="stretch" spacing={4}>
          <Skeleton height="120px" borderRadius="md" />
          <Skeleton height="320px" borderRadius="md" />
        </VStack>
      ) : (
        /* Not in a household: the create form and any pending invitation, and NO rows: they
           would lead to pages that cannot do anything yet. */
        <HouseholdCreateCard />
      )}
    </Container>
  );
}
