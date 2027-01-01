'use client';

import { useState, useEffect } from 'react';
import { Box, Flex, useBreakpointValue } from '@chakra-ui/react';
// Scoped mutate — the global `import { mutate } from 'swr'` binds to SWR's
// default cache and NEVER reaches hooks under the app's localStorage provider
// (proven in the 15-1 review; this file was one of the inert callers).
import { useSWRConfig } from 'swr';
import { STREAK_KEY } from '@/lib/hooks/useStreak';
import { SCORE_KEY } from '@/lib/hooks/useBudgetScore';
import { COMEBACK_KEY } from '@/lib/hooks/useComeback';
import { BUDGETS_KEY } from '@/lib/hooks/useBudgets';
import { ATTENTION_KEY } from '@/lib/attention/types';
import { useGamification } from '@/lib/hooks/useGamification';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import FloatingActionButton from '@/components/common/FloatingActionButton';
import { BottomNav } from './BottomNav';
import TransactionEntryModal from '@/components/transactions/TransactionEntryModal';
import { OfflineBanner } from '@/components/shared/OfflineBanner';
import { PWAInstallPrompt } from '@/components/pwa/PWAInstallPrompt';

interface AppLayoutProps {
  children: React.ReactNode;
}

const SIDEBAR_COLLAPSE_KEY = 'sidebar-collapsed';

export function AppLayout({ children }: AppLayoutProps) {
  const { mutate } = useSWRConfig();
  // Story 15.6: gate the gamification revalidations below on the opt-out pref
  const { enabled: gamificationEnabled } = useGamification();
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Responsive default: collapsed on tablet (md), expanded on desktop (lg)
  const defaultCollapsed = useBreakpointValue({ base: false, md: true, lg: false }) ?? false;

  // Sidebar collapse state with localStorage persistence
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(defaultCollapsed);
  const [isInitialized, setIsInitialized] = useState(false);

  // Load saved preference from localStorage on mount
  useEffect(() => {
    const savedCollapsed = localStorage.getItem(SIDEBAR_COLLAPSE_KEY);
    if (savedCollapsed !== null) {
      setIsSidebarCollapsed(savedCollapsed === 'true');
    } else {
      setIsSidebarCollapsed(defaultCollapsed);
    }
    setIsInitialized(true);
  }, [defaultCollapsed]);

  // Update localStorage when collapse state changes
  const toggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const newValue = !prev;
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(newValue));
      return newValue;
    });
  };

  const handleOpenModal = () => setIsModalOpen(true);
  const handleCloseModal = () => setIsModalOpen(false);
  const handleSuccess = async () => {
    console.log('[AppLayout] Transaction success callback triggered - refreshing dashboard...');

    // Small delay to ensure database transaction is committed
    await new Promise((resolve) => setTimeout(resolve, 100));

    console.log('[AppLayout] Triggering SWR revalidation for dashboard data...');

    // Force immediate revalidation of dashboard stats (bypasses deduplication)
    await mutate('/api/dashboard/stats', undefined, { revalidate: true });

    // Force immediate revalidation of spending by category
    // PREFIX match: these keys now carry the client's local `?today=`,
    // so an exact-key mutate no longer matches and would go stale.
    mutate(
      (key) => typeof key === 'string' && key.startsWith('/api/dashboard/spending-by-category'),
      undefined,
      { revalidate: true }
    );

    // Force immediate revalidation of spending trends
    await mutate('/api/dashboard/trends', undefined, { revalidate: true });

    // Also trigger revalidation with all possible query params
    await mutate(
      (key) =>
        typeof key === 'string' &&
        (key.startsWith('/api/dashboard/stats') ||
          key.startsWith('/api/dashboard/spending-by-category') ||
          key.startsWith('/api/dashboard/trends')),
      undefined,
      { revalidate: true }
    );

    // The slim home (17-6): the attention slot (a first transaction leaves it), and the
    // Бюджети and Прогноза tiles. PREFIX matches: the budget keys carry `?today=`.
    await mutate(
      (key) =>
        typeof key === 'string' &&
        (key === ATTENTION_KEY ||
          key.startsWith(BUDGETS_KEY) ||
          key.startsWith('/api/dashboard/budget-forecast')),
      undefined,
      { revalidate: true }
    );

    // Gamification keys (15-1/15-2): the quick-add is the primary mobile
    // entry point — streak + score must update after each transaction too.
    // Story 15.6: skip for opted-out users — the null-key hooks don't
    // subscribe and firing these triggers the score/comeback GETs (server
    // achievement eval / create-on-read) from an opted-out browser.
    if (gamificationEnabled) {
      await Promise.all([
        mutate(STREAK_KEY, undefined, { revalidate: true }),
        // PREFIX match: these keys now carry the client's local `?today=`,
        // so an exact-key mutate no longer matches and would go stale.
        mutate((key) => typeof key === 'string' && key.startsWith(SCORE_KEY), undefined, {
          revalidate: true,
        }),
        mutate(COMEBACK_KEY, undefined, { revalidate: true }),
      ]);
    }

    console.log('[AppLayout] Dashboard data refresh complete!');
  };

  return (
    <Flex
      direction="column"
      overflow="hidden"
      // Story UX-1: 100dvh with a 100vh fallback for iOS < 15.4 (PRD targets iOS 14+),
      // where the dvh unit is unsupported.
      sx={{ height: '100vh', '@supports (height: 100dvh)': { height: '100dvh' } }}
    >
      <Header />
      <OfflineBanner />
      <Flex flex={1} overflow="hidden">
        <Box display={{ base: 'none', md: 'block' }}>
          {isInitialized && (
            <Sidebar isCollapsed={isSidebarCollapsed} onToggleCollapse={toggleSidebarCollapse} />
          )}
        </Box>
        <Box
          flex={1}
          p={{ base: 4, md: 6 }}
          // Clear the fixed bottom tab bar + iOS home-indicator area, plus breathing
          // room — so the last row is never hidden behind the nav (standalone or browser).
          pb={{ base: 'calc(80px + env(safe-area-inset-bottom))', md: 6 }}
          overflowY="auto"
          overflowX="hidden"
          w="full"
          data-scroll-container="true"
        >
          {children}
        </Box>
      </Flex>

      {/* Bottom Navigation Bar - Mobile only; sole primary nav (Story UX-1) */}
      <BottomNav onAddClick={handleOpenModal} />

      {/* Floating Action Button - Tablet/Desktop only (AC-10.8.2: hidden on mobile where BottomNav Add tab takes over) */}
      <Box display={{ base: 'none', md: 'block' }}>
        <FloatingActionButton onClick={handleOpenModal} />
      </Box>

      {/* Transaction Entry Modal */}
      <TransactionEntryModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        onSuccess={handleSuccess}
      />

      {/* PWA Install Prompt (Story 10-7: AC-10.7.4) */}
      <PWAInstallPrompt />
    </Flex>
  );
}
