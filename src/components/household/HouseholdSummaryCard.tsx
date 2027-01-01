'use client';

/**
 * The household hub's small summary (17-7; wireframe 4): its name, your role, how many members it
 * has, and this month's shared total. The rows next to it open the details.
 *
 * A figure that is not known is left out, never shown as 0 (docs/api-conventions.md
 * #Error-Handling): a failed read, or no shared category at all (then there is nothing to add
 * up, and no currency to say it in). Amounts waiting for conversion are in no total, and the
 * line under it says how many, as on /household/spending (T10).
 */

import { Box, Card, CardBody, Flex, Skeleton, Text } from '@chakra-ui/react';
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useAppLocale } from '@/i18n/useAppLocale';
import { NotYetConverted } from '@/components/common/NotYetConverted';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { useHouseholdCategoryTotals } from '@/lib/hooks/useHouseholdCategoryTotals';
import { useHouseholdMembers } from '@/lib/hooks/useHouseholdMembers';
import { formatAmount } from '@/lib/utils/formatAmount';

const LOADING = <Skeleton as="span" display="block" height="18px" width="72px" my="3px" />;

/** One figure with its label. */
function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Box>
      <Text as="dt" fontSize="sm" color="fg.muted">
        {label}
      </Text>
      <Text as="dd" fontWeight="semibold" color="fg" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Text>
    </Box>
  );
}

export function HouseholdSummaryCard() {
  const t = useTranslations('householdDashboard');
  const tHousehold = useTranslations('household');
  const locale = useAppLocale();
  const { household } = useHousehold();
  const members = useHouseholdMembers();
  const shared = useHouseholdCategoryTotals();

  if (!household) return null;

  const total = shared.totals.reduce((sum, category) => sum + Number(category.total), 0);
  // Null: not known. A failed read is retried, and each retry is "loading" again: not shown.
  const memberCount =
    members.members.length > 0
      ? members.members.length
      : members.isLoading && !members.error
        ? LOADING
        : null;
  const sharedTotal =
    shared.totals.length > 0
      ? formatAmount(total, shared.baseCurrency, locale)
      : shared.isLoading && !shared.error
        ? LOADING
        : null;

  return (
    <Card>
      <CardBody>
        <Text fontWeight="semibold" fontSize="lg" color="fg" overflowWrap="anywhere">
          {household.name}
        </Text>
        <Text fontSize="sm" color="fg.muted">
          {household.role === 'admin' ? t('summaryAdmin') : t('summaryMember')}
        </Text>
        {(memberCount !== null || sharedTotal !== null) && (
          <Flex as="dl" wrap="wrap" justify="space-between" columnGap={6} rowGap={3} mt={4}>
            {memberCount !== null && (
              <Fact label={tHousehold('membersHeading')} value={memberCount} />
            )}
            {sharedTotal !== null && <Fact label={t('sharedThisMonth')} value={sharedTotal} />}
          </Flex>
        )}
        <NotYetConverted count={shared.pendingCount} />
      </CardBody>
    </Card>
  );
}
