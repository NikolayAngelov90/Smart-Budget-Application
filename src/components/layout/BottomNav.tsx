'use client';

/**
 * BottomNav: the phone's bottom bar (below `md`; wider, the sidebar). Story 10-8, redone in 17-12
 * (Niki, 2027-01-01): Табло, Транзакции, + Добави, Цели, Домакинство. Since 17-6 the home page shows
 * Анализи, Бюджети, Категории and Прогноза itself, so the bar no longer repeats them and the „Още“
 * sheet is gone. Where each of its places went: 17-12-phone-bottom-bar.md.
 *
 * LIT is not the same as HERE. A tab is lit for its own pages and for those that open from it, so
 * Табло also for /insights and /budgets. `aria-current="page"` is only on the exact page. On
 * /categories and /settings nothing is lit.
 */

import { Box, Flex, IconButton, Text } from '@chakra-ui/react';
import { AddIcon } from '@chakra-ui/icons';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ComponentType } from 'react';
import { GoalIcon } from '@/components/icons/GoalIcon';
import { HomeIcon } from '@/components/icons/HomeIcon';
import { HouseholdIcon } from '@/components/icons/HouseholdIcon';
import { ListIcon } from '@/components/icons/ListIcon';

interface NavTab {
  key: 'dashboard' | 'transactions' | 'goals' | 'household';
  href: string;
  icon: ComponentType;
  /** Pages with no tab of their own that open from this one. */
  opens?: string[];
}

/** Two on each side of the centre "Add". */
const LEFT: NavTab[] = [
  { key: 'dashboard', href: '/dashboard', icon: HomeIcon, opens: ['/insights', '/budgets'] },
  { key: 'transactions', href: '/transactions', icon: ListIcon },
];
const RIGHT: NavTab[] = [
  { key: 'goals', href: '/goals', icon: GoalIcon },
  { key: 'household', href: '/household', icon: HouseholdIcon },
];

/**
 * The label grows with the reader's text size, up to what fits: at 360 px about 12 px, where
 * "Dashboard" and "Transactions" still have a gap. A cut word says less than a small one.
 */
const LABEL_SIZE = 'min(var(--chakra-fontSizes-2xs), 3.4vw)';

interface BottomNavProps {
  /** Called when the center "Add" tab is tapped — opens the transaction modal. */
  onAddClick: () => void;
}

export function BottomNav({ onAddClick }: BottomNavProps) {
  const pathname = usePathname();
  const t = useTranslations('navigation');

  const renderTab = ({ key, href, icon, opens = [] }: NavTab) => {
    const isLit = [href, ...opens].some((p) => pathname === p || pathname.startsWith(p + '/'));
    return (
      <Flex
        key={href}
        as={Link}
        href={href}
        direction="column"
        align="center"
        justify="center"
        gap={1}
        minH="48px"
        minW="48px"
        color={isLit ? 'accent' : 'fg.subtle'}
        _hover={{ color: 'accent' }}
        _focusVisible={{ boxShadow: 'focus', outline: 'none', borderRadius: 'md' }}
        aria-current={pathname === href ? 'page' : undefined}
        data-active={isLit || undefined}
        aria-label={t(key)}
      >
        <Box as={icon} boxSize={5} />
        <Text
          fontSize={LABEL_SIZE}
          fontWeight={isLit ? 'semibold' : 'medium'}
          lineHeight={1.1}
          letterSpacing="tight"
          whiteSpace="nowrap"
        >
          {t(key)}
        </Text>
      </Flex>
    );
  };

  return (
    <Box
      as="nav"
      aria-label={t('mobileNavigation')}
      display={{ base: 'flex', md: 'none' }}
      position="fixed"
      bottom={0}
      left={0}
      right={0}
      zIndex={100}
      // Story UX-1: translucent blurred bar for a native iOS feel; solid-surface
      // fallback where backdrop-filter is unsupported (DESIGN.md).
      bg="surface.veilStrong"
      sx={{
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        '@supports not ((backdrop-filter: blur(16px)) or (-webkit-backdrop-filter: blur(16px)))': {
          backgroundColor: 'surface',
        },
      }}
      borderTopWidth="1px"
      borderTopColor="border"
      boxShadow="0 -8px 24px -12px rgba(26,28,26,0.12)"
      // iOS safe areas. In standalone (Home Screen) mode the bottom inset is ~34px,
      // which lifts the icons noticeably; reclaim most of it while keeping clearance
      // above the home-indicator pill. Browser mode (inset 0) keeps a small 4px gap.
      // (landscape notch left/right unchanged)
      paddingBottom="max(calc(env(safe-area-inset-bottom) - 16px), 4px)"
      paddingLeft="env(safe-area-inset-left)"
      paddingRight="env(safe-area-inset-right)"
    >
      {/* Five places of equal width (Niki, 2027-01-02), so the + is in the middle too. At the usual
          text size „Домакинство“ just fits at 360 px; a label enlarged past that widens its place. */}
      <Box
        display="grid"
        gridTemplateColumns="repeat(5, minmax(max-content, 1fr))"
        w="full"
        minH="56px"
        alignItems="center"
        px={1}
      >
        {LEFT.map(renderTab)}

        {/* Center "Add" elevated tab */}
        <Flex
          direction="column"
          align="center"
          justify="center"
          minW="48px"
          // Pull the button upward above the nav bar
          mt="-24px"
        >
          <IconButton
            aria-label={t('addTransaction')}
            icon={<AddIcon boxSize={4} />}
            onClick={onAddClick}
            // A soft evergreen squircle — the app's signature action, distinct
            // from a generic round FAB.
            borderRadius="18px"
            w="54px"
            h="54px"
            minW="54px"
            minH="54px"
            bg="accent"
            color="fg.onAccent"
            boxShadow="accent"
            _hover={{ bg: 'accent.emphasis', transform: 'translateY(-1px) scale(1.04)' }}
            _active={{ bg: 'accent.emphasis', transform: 'scale(0.96)' }}
            transition="all 0.16s cubic-bezier(0.4, 0, 0.2, 1)"
          />
          <Text
            fontSize={LABEL_SIZE}
            color="accent"
            fontWeight="semibold"
            mt="3px"
            lineHeight={1}
            letterSpacing="tight"
            whiteSpace="nowrap"
          >
            {t('add')}
          </Text>
        </Flex>

        {RIGHT.map(renderTab)}
      </Box>
    </Box>
  );
}
