'use client';

/**
 * The shell of an Анализи topic page (17-4): back to Анализи, the topic's title, then the
 * topic's own component, moved as it is.
 *
 * A topic with no data yet (D4) says when it will appear, the same sentence as its row on the
 * hub, instead of the component (most of them render nothing without data or while locked: on
 * the dashboard that was progressive disclosure; on a page of their own it would be blank). A
 * topic with no data and nothing to wait for shows its state message (`emptyText`) instead.
 *
 * `AppLayout` comes from `src/app/insights/layout.tsx`.
 */

import { Card, CardBody, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { SubPageShell } from '@/components/layout/SubPageShell';
import { isNotYet } from '@/components/layout/hubTopic';
import type { InsightsTopic } from '@/lib/insightsHub/useInsightsTopics';

interface InsightsSubPageProps {
  /** The page's topic: its title, and whether it has data yet. */
  topic: InsightsTopic;
  children: React.ReactNode;
}

export function InsightsSubPage({ topic, children }: InsightsSubPageProps) {
  const t = useTranslations();
  const back = t('navigation.insights');
  return (
    <SubPageShell backHref="/insights" backLabel={back} backAriaLabel={back} title={topic.title}>
      {isNotYet(topic.notYet) ? (
        <Card>
          <CardBody>
            <Text color="fg.muted" data-testid="topic-not-yet">
              {t('hub.tile.notYet', { condition: topic.notYet })}
            </Text>
          </CardBody>
        </Card>
      ) : topic.emptyText ? (
        <Card>
          <CardBody>
            <Text color="fg.muted" data-testid="topic-empty">
              {topic.emptyText}
            </Text>
          </CardBody>
        </Card>
      ) : (
        children
      )}
    </SubPageShell>
  );
}
