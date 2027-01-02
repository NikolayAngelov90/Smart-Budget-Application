'use client';

/**
 * HubTile: one topic of a hub as a tile, for the grids on desktop and the home page (17-3).
 *
 * The same data as a HubRow, in another layout (spec-epic-17-one-topic-per-page.md: on a
 * phone the Анализи topics are rows, on desktop tiles). A tile is never an empty link
 * (principle 4): it shows one live value, and under it a short description ("Храна · 240 €",
 * "най-много този месец"). The value is required by its type.
 *
 * States:
 * - loading: the value is a skeleton line; the tile itself is there at once;
 * - not yet (D4): greyed with muted colours (never opacity, which fails 4.5:1, 17-2), saying
 *   when it will appear.
 *
 * A real link whose name is what it shows; at least 96 px tall, so far above 44 px.
 */

import { Box, Flex, Icon, Skeleton, Text, VStack } from '@chakra-ui/react';
import { ChevronRightIcon } from '@chakra-ui/icons';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { isNotYet, type HubTopic } from './hubTopic';

/** A tile always has a value (principle 4: never an empty link); while it loads, isLoading. */
export interface HubTileProps extends HubTopic {
  value: ReactNode;
}

export function HubTile({
  href,
  title,
  icon,
  value,
  description,
  isLoading = false,
  notYet,
}: HubTileProps) {
  const t = useTranslations('hub');
  const dim = isNotYet(notYet);

  return (
    <Flex
      as={NextLink}
      href={href}
      direction="column"
      justify="space-between"
      gap={3}
      minH="96px"
      // On a phone the padding does not grow with enlarged text: the words need the room.
      p="min(1rem, 5vw)"
      bg="surface"
      borderWidth="1px"
      borderColor="border"
      borderRadius="xl"
      _hover={{ bg: 'surface.hover' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'accent', outlineOffset: '2px' }}
      data-hub-tile={href}
    >
      <Flex align="center" gap={2}>
        {icon ? (
          <Icon as={icon} boxSize={5} color={dim ? 'fg.subtle' : 'accent'} flexShrink={0} />
        ) : null}
        <Text fontWeight="semibold" color={dim ? 'fg.muted' : 'fg'} flex={1} noOfLines={2}>
          {title}
        </Text>
        <Icon as={ChevronRightIcon} boxSize={4} color="fg.subtle" flexShrink={0} />
      </Flex>
      {dim ? (
        <Text fontSize="sm" color="fg.muted">
          {t('tile.notYet', { condition: notYet })}
        </Text>
      ) : (
        <VStack align="start" spacing={0}>
          {isLoading ? (
            <Skeleton height="20px" width="70%" borderRadius="sm" />
          ) : value !== undefined && value !== null ? (
            <Box
              fontWeight="semibold"
              fontSize="md"
              color="fg"
              sx={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {value}
            </Box>
          ) : null}
          {description ? (
            // Wraps, never cut off (17-6: the score was cut at 360 px).
            <Text fontSize="xs" color="fg.muted">
              {description}
            </Text>
          ) : null}
        </VStack>
      )}
    </Flex>
  );
}
