'use client';

import { useMemo, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Box, Heading, Text, VStack, HStack, useToast } from '@chakra-ui/react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { InsightsFilters } from './InsightsFilters';
import { InsightsList } from './InsightsList';
import { EmptyInsightsState } from './EmptyInsightsState';
import { RefreshInsightsButton } from './RefreshInsightsButton';
import { InsightsPagination } from './InsightsPagination';
import { FinancialDisclaimer } from '@/components/ai/FinancialDisclaimer';
import { trackInsightsPageViewed, trackInsightDismissed } from '@/lib/services/analyticsService';
import { setAppBadge } from '@/lib/utils/appBadge';
import type { Insight } from '@/types/database.types';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

// API response type
interface InsightsResponse {
  insights: Insight[];
  total: number;
}

// Fetcher for SWR
const fetcher = async (url: string): Promise<InsightsResponse> => {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Failed to fetch insights');
  }
  const data = await res.json();
  return {
    insights: data.insights || [],
    total: data.total || 0,
  };
};

/**
 * `embedded`: inside /insights/all (17-4), whose SubPageShell gives the page its title and the
 * way back to Анализи, so the feed does not render a second H1. The subscriptions block moved
 * to /insights/subscriptions.
 */
export function InsightsPageContent({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const errorText = useErrorText();
  const t = useTranslations('insights');

  // Extract filters from URL
  const filters = useMemo(
    () => ({
      type: searchParams.get('type') || 'all',
      dismissed: searchParams.get('dismissed') === 'true',
      search: searchParams.get('search') || '',
      page: parseInt(searchParams.get('page') || '1', 10),
    }),
    [searchParams]
  );

  // Pagination configuration
  const INSIGHTS_PER_PAGE = 20;

  // Build query string for API
  const queryString = useMemo(() => {
    const params = new URLSearchParams();

    // Pagination params
    params.append('limit', INSIGHTS_PER_PAGE.toString());
    params.append('offset', ((filters.page - 1) * INSIGHTS_PER_PAGE).toString());

    if (filters.type !== 'all') {
      params.append('type', filters.type);
    }

    params.append('dismissed', filters.dismissed.toString());

    if (filters.search) {
      params.append('search', filters.search);
    }

    return params.toString();
  }, [filters]);

  // Fetch insights with SWR
  const { data, error, isLoading, mutate } = useSWR<InsightsResponse>(
    `/api/insights?${queryString}`,
    fetcher,
    {
      refreshInterval: 300000, // 5 minutes
      dedupingInterval: 60000, // 1 minute
      revalidateOnFocus: true,
    }
  );

  const insights = data?.insights || [];
  const totalInsights = data?.total || 0;

  // Track page view once on mount (AC-9.4.3)
  const hasTrackedPageView = useRef(false);
  useEffect(() => {
    if (!hasTrackedPageView.current) {
      hasTrackedPageView.current = true;
      trackInsightsPageViewed(filters.type, filters.page);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Empty dependency array - track once on mount, not on filter changes

  // Update app badge with undismissed insights count (AC-10.7.8)
  useEffect(() => {
    if (!filters.dismissed && totalInsights > 0) {
      setAppBadge(totalInsights);
    }
  }, [totalInsights, filters.dismissed]);

  // Handle filter changes (reset to page 1 when filters change)
  const handleFilterChange = (newFilters: Partial<typeof filters>) => {
    const updatedFilters = { ...filters, ...newFilters, page: 1 };
    const params = new URLSearchParams();

    // Always include type in URL to ensure proper state tracking
    params.append('type', updatedFilters.type);

    if (updatedFilters.dismissed) {
      params.append('dismissed', 'true');
    }

    if (updatedFilters.search) {
      params.append('search', updatedFilters.search);
    }

    if (updatedFilters.page > 1) {
      params.append('page', updatedFilters.page.toString());
    }

    const newUrl = `/insights/all?${params.toString()}`;
    router.replace(newUrl); // Use replace instead of push to avoid navigation history bloat
  };

  // Handle page changes
  const handlePageChange = (newPage: number) => {
    const updatedFilters = { ...filters, page: newPage };
    const params = new URLSearchParams();

    // Always include type in URL to ensure proper state tracking
    params.append('type', updatedFilters.type);

    if (updatedFilters.dismissed) {
      params.append('dismissed', 'true');
    }

    if (updatedFilters.search) {
      params.append('search', updatedFilters.search);
    }

    if (updatedFilters.page > 1) {
      params.append('page', updatedFilters.page.toString());
    }

    const newUrl = `/insights/all?${params.toString()}`;
    router.replace(newUrl); // Use replace instead of push
  };

  // Handle dismiss insight
  const handleDismiss = async (id: string) => {
    if (!data) return;

    // Find the insight to get its type for analytics
    const insight = data.insights.find((i) => i.id === id);

    // Optimistic update
    const optimisticData: InsightsResponse = {
      insights: data.insights.map((i) => (i.id === id ? { ...i, is_dismissed: true } : i)),
      total: data.total,
    };
    mutate(optimisticData, false);

    try {
      const res = await fetch(`/api/insights/${id}/dismiss`, {
        method: 'PUT',
      });

      if (!res.ok) {
        throw await apiErrorFrom(res);
      }

      // Track dismissal event (AC-9.4.5)
      if (insight) {
        trackInsightDismissed(id, insight.type);
      }

      // Revalidate
      await mutate();

      toast({
        title: t('dismissed'),
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      // Revert on error
      mutate();

      toast({
        title: t('failedToDismiss'),
        description: errorText(error),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    }
  };

  // Handle undismiss insight
  const handleUndismiss = async (id: string) => {
    if (!data) return;

    // Optimistic update
    const optimisticData: InsightsResponse = {
      insights: data.insights.map((insight) =>
        insight.id === id ? { ...insight, is_dismissed: false } : insight
      ),
      total: data.total,
    };
    mutate(optimisticData, false);

    try {
      const res = await fetch(`/api/insights/${id}/undismiss`, {
        method: 'PUT',
      });

      if (!res.ok) {
        throw await apiErrorFrom(res);
      }

      // Revalidate
      await mutate();

      toast({
        title: t('restored'),
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      // Revert on error
      mutate();

      toast({
        title: t('failedToRestore'),
        description: errorText(error),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    }
  };

  // Determine if there are active filters
  const hasActiveFilters = filters.type !== 'all' || filters.search !== '';

  // Determine empty state message
  const getEmptyMessage = () => {
    if (hasActiveFilters) {
      return t('noMatchingInsights');
    }
    return t('noInsightsYet');
  };

  return (
    <Box maxW="1200px" mx="auto" p={{ base: 4, md: 6 }}>
      <VStack align="start" spacing={6} w="full">
        {/* Header with Refresh Button */}
        <Box w="full">
          <HStack
            justify="space-between"
            align={{ base: 'start', md: 'center' }}
            flexDirection={{ base: 'column', md: 'row' }}
            spacing={{ base: 3, md: 4 }}
            w="full"
          >
            <Box flex="1">
              {!embedded && (
                <Heading
                  as="h1"
                  size={{ base: 'xl', md: '2xl' }}
                  mb={2}
                  color="fg"
                  fontFamily="heading"
                  letterSpacing="tight"
                >
                  {t('pageTitle')}
                </Heading>
              )}
              <Text color="fg.muted" fontSize={{ base: 'md', md: 'lg' }} mb={2}>
                {t('pageSubtitle')}
              </Text>
              {/* FR39: Financial advice disclaimer */}
              <FinancialDisclaimer />
            </Box>
            {/* Refresh Button - positioned right on desktop, full-width on mobile */}
            <Box w={{ base: 'full', md: 'auto' }}>
              <RefreshInsightsButton size="md" variant="solid" />
            </Box>
          </HStack>
        </Box>

        {/* Filters */}
        <InsightsFilters filters={filters} onFilterChange={handleFilterChange} />

        {/* Error State */}
        {error && (
          <EmptyInsightsState message={t('failedToLoad')} isError onRetry={() => mutate()} />
        )}

        {/* Insights List or Empty State */}
        {!error && (
          <>
            {!isLoading && insights && insights.length === 0 ? (
              <EmptyInsightsState message={getEmptyMessage()} hasFilters={hasActiveFilters} />
            ) : (
              <>
                <InsightsList
                  insights={insights || []}
                  onDismiss={handleDismiss}
                  onUndismiss={handleUndismiss}
                  isLoading={isLoading}
                  // "Start here" only makes sense for the top of the real
                  // ranking: page 1 of the live (non-dismissed) list.
                  showLead={filters.page === 1 && !filters.dismissed}
                />
                {/* Pagination Controls */}
                <InsightsPagination
                  currentPage={filters.page}
                  totalInsights={totalInsights}
                  insightsPerPage={INSIGHTS_PER_PAGE}
                  onPageChange={handlePageChange}
                  isLoading={isLoading}
                />
              </>
            )}
          </>
        )}
      </VStack>
    </Box>
  );
}
