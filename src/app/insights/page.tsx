'use client';

/**
 * Анализи, the hub (17-4; spec section 3). The 3 newest insights, then the eleven topics in
 * four sections, each one tap from its page: on a phone as HubRows (title and live value), on
 * desktop as a grid of HubTiles. A topic with no data yet is shown, saying when it will appear
 * (D4). The full insight feed (filters, search, hidden, pages, refresh) is /insights/all.
 */

import useSWR from 'swr';
import {
  Box,
  Card,
  CardBody,
  Container,
  Flex,
  Heading,
  Link as ChakraLink,
  SimpleGrid,
  Skeleton,
  Text,
  VStack,
} from '@chakra-ui/react';
import { ChevronRightIcon } from '@chakra-ui/icons';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useAppLocale } from '@/i18n/useAppLocale';
import { BackLink } from '@/components/layout/BackLink';
import { HubRow, HubRowGroup } from '@/components/layout/HubRow';
import { HubTile } from '@/components/layout/HubTile';
import {
  SECTIONS,
  useInsightsTopics,
  type InsightsSection,
} from '@/lib/insightsHub/useInsightsTopics';
import { getLocalizedInsightText } from '@/lib/utils/insightText';
import { formatDay } from '@/lib/utils/dateFormatter';
import type { Insight } from '@/types/database.types';
import { FinancialDisclaimer } from '@/components/ai/FinancialDisclaimer';

const SECTION_KEY: Record<InsightsSection, string> = {
  thisMonth: 'insightsHub.sectionThisMonth',
  overTime: 'insightsHub.sectionOverTime',
  plans: 'insightsHub.sectionPlans',
  digest: 'insightsHub.sectionDigest',
};

async function fetchRecent(url: string): Promise<{ insights: Insight[] }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch insights');
  return res.json();
}

/** The 3 newest insights, each a row to the full feed. */
function LatestInsights() {
  const t = useTranslations();
  const tInsights = useTranslations('insights');
  const locale = useAppLocale();
  const { data, error, isLoading } = useSWR(
    '/api/insights?limit=3&dismissed=false&orderBy=created_at%20DESC',
    fetchRecent
  );
  const insights = data?.insights ?? [];

  return (
    <Box as="section">
      <Flex justify="space-between" align="baseline" mb={3}>
        <Heading as="h2" fontSize={{ base: '1.125rem', md: '1.25rem' }} color="fg">
          {t('insightsHub.recent')}
        </Heading>
        <ChakraLink
          as={NextLink}
          href="/insights/all"
          color="accent"
          fontWeight="medium"
          fontSize="sm"
          display="inline-flex"
          alignItems="center"
          minH="44px"
          minW="44px"
        >
          {t('insightsHub.all')}
          <ChevronRightIcon />
        </ChakraLink>
      </Flex>
      {isLoading ? (
        <VStack align="stretch" spacing={2} aria-busy="true" data-testid="latest-insights-loading">
          <Skeleton height="56px" borderRadius="md" />
          <Skeleton height="56px" borderRadius="md" />
          <Skeleton height="56px" borderRadius="md" />
        </VStack>
      ) : error && !data ? (
        // A failed fetch is not "no insights yet" (unknowable is not zero).
        <Card>
          <CardBody>
            <Text color="fg.muted" data-testid="latest-insights-error">
              {tInsights('failedToLoad')}
            </Text>
          </CardBody>
        </Card>
      ) : insights.length === 0 ? (
        <Card>
          <CardBody>
            <Text color="fg.muted">{tInsights('noInsightsYet')}</Text>
          </CardBody>
        </Card>
      ) : (
        <HubRowGroup>
          {insights.map((insight) => (
            <HubRow
              key={insight.id}
              href="/insights/all"
              title={getLocalizedInsightText(insight, tInsights, locale).title}
              description={formatDay(new Date(insight.created_at), locale)}
            />
          ))}
        </HubRowGroup>
      )}
      {/* FR39: the hub shows AI insights, so the financial-advice disclaimer is here too. */}
      <Box mt={3}>
        <FinancialDisclaimer />
      </Box>
    </Box>
  );
}

export default function InsightsHubPage() {
  const t = useTranslations();
  const topics = useInsightsTopics();

  return (
    <Container maxW="container.lg" py={{ base: 4, md: 8 }}>
      <VStack align="stretch" spacing={{ base: 6, md: 8 }}>
        <Box>
          <BackLink href="/dashboard" label={t('navigation.dashboard')} phoneOnly mb={3} />
          <Heading as="h1" size="xl" color="fg" fontFamily="heading" letterSpacing="tight">
            {t('navigation.insights')}
          </Heading>
        </Box>

        <LatestInsights />

        {SECTIONS.map(({ section }) => {
          const inSection = topics.filter((topic) => topic.section === section);
          return (
            <Box as="section" key={section} aria-labelledby={`insights-section-${section}`}>
              <Text
                as="h2"
                id={`insights-section-${section}`}
                fontSize="xs"
                letterSpacing="0.06em"
                textTransform="uppercase"
                fontWeight={700}
                color="accent"
                mb={2}
              >
                {t(SECTION_KEY[section])}
              </Text>
              {/* On a phone, rows (about 1.5 screens with the latest insights); on desktop, tiles. */}
              <Box display={{ base: 'block', md: 'none' }}>
                <HubRowGroup>
                  {inSection.map((topic) => (
                    <HubRow
                      key={topic.id}
                      href={topic.href}
                      title={topic.title}
                      value={topic.value ?? topic.emptyText}
                      isLoading={topic.isLoading}
                      notYet={topic.notYet ?? topic.valueNotYet}
                      valuePosition="below"
                    />
                  ))}
                </HubRowGroup>
              </Box>
              <SimpleGrid
                display={{ base: 'none', md: 'grid' }}
                columns={{ md: 2, lg: 4 }}
                spacing={4}
              >
                {inSection.map((topic) => (
                  <HubTile
                    key={topic.id}
                    href={topic.href}
                    title={topic.title}
                    value={topic.value ?? topic.emptyText}
                    isLoading={topic.isLoading}
                    notYet={topic.notYet ?? topic.valueNotYet}
                  />
                ))}
              </SimpleGrid>
            </Box>
          );
        })}
      </VStack>
    </Container>
  );
}
