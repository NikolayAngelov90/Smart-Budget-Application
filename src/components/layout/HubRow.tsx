'use client';

/**
 * HubRow and HubRowGroup: one row of a hub, and the card that holds a hub's rows (17-3).
 *
 * A hub is a list of topics, each one tap away (spec-epic-17-one-topic-per-page.md,
 * principles 1, 3 and 4). A row is a real link whose name is what it shows: an icon, the
 * topic's title, an optional one-line description, and an optional live value at the right
 * ("2 члена"). Settings and Household were built this way by hand (16.8, 17.1); this is that
 * row, once.
 *
 * States:
 * - loading: the value is a skeleton line; the row itself is there at once;
 * - not yet (D4): a topic with no data yet is shown, greyed, saying when it will appear.
 *   Greyed with muted colours, not opacity: a faded row fails 4.5:1 (17-2).
 *
 * On a phone a description stays on one line or is not shown (`descriptionOnPhone`); Niki's
 * rule for the household hub (2026-12-24).
 */

import { Box, Card, CardBody, Flex, Icon, Skeleton, Text, VStack } from '@chakra-ui/react';
import { ChevronRightIcon } from '@chakra-ui/icons';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import type { ComponentType, ReactNode } from 'react';

export interface HubRowProps {
  href: string;
  icon: ComponentType;
  title: string;
  /** One line under the title. */
  description?: string;
  /** False: no description on a phone (it would not fit on one line). Default true. */
  descriptionOnPhone?: boolean;
  /** The live value at the right ("2 члена"). */
  value?: ReactNode;
  /** The value is still loading: a skeleton line in its place. */
  isLoading?: boolean;
  /** No data yet (D4): the condition, already translated ("първите разходи"). */
  notYet?: string;
}

export function HubRow({
  href,
  icon,
  title,
  description,
  descriptionOnPhone = true,
  value,
  isLoading = false,
  notYet,
}: HubRowProps) {
  const t = useTranslations('hub');
  const dim = notYet !== undefined;

  return (
    <Flex
      as={NextLink}
      href={href}
      align="center"
      gap={4}
      px={4}
      py={3}
      minH="64px"
      _hover={{ bg: 'surface.hover' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'accent', outlineOffset: '-2px' }}
      data-hub-row={href}
    >
      <Icon as={icon} boxSize={5} color={dim ? 'fg.subtle' : 'accent'} flexShrink={0} />
      <VStack align="start" spacing={0} flex={1} minW={0}>
        <Text fontWeight="semibold" color={dim ? 'fg.muted' : 'fg'} noOfLines={1}>
          {title}
        </Text>
        {dim ? (
          <Text fontSize="sm" color="fg.muted" noOfLines={1}>
            {t('tile.notYet', { condition: notYet })}
          </Text>
        ) : description ? (
          <Text
            fontSize="sm"
            color="fg.muted"
            noOfLines={1}
            display={descriptionOnPhone ? 'block' : { base: 'none', md: 'block' }}
          >
            {description}
          </Text>
        ) : null}
      </VStack>
      {!dim && isLoading ? (
        <Skeleton height="16px" width="64px" borderRadius="sm" flexShrink={0} />
      ) : !dim && value !== undefined && value !== null ? (
        <Box
          fontFamily="mono"
          fontWeight="semibold"
          fontSize="sm"
          color="fg"
          textAlign="right"
          flexShrink={0}
        >
          {value}
        </Box>
      ) : null}
      <Icon as={ChevronRightIcon} boxSize={5} color="fg.subtle" flexShrink={0} />
    </Flex>
  );
}

/** The card that holds a hub's rows, with a line between them. */
export function HubRowGroup({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardBody p={0}>
        <VStack
          align="stretch"
          spacing={0}
          sx={{ '& > * + *': { borderTopWidth: '1px', borderColor: 'border' } }}
        >
          {children}
        </VStack>
      </CardBody>
    </Card>
  );
}
