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
 * On a phone a description stays on one line, takes two (`valuePosition="wrap"`: the household hub
 * and Настройки) or is not shown (`descriptionOnPhone`). A row may be its title alone: the household's
 * spending row has no value (the total is in the card above) and, on a phone, no description.
 */

import { Box, Card, CardBody, Flex, Icon, Skeleton, Text, VStack } from '@chakra-ui/react';
import { Children } from 'react';
import { ChevronRightIcon } from '@chakra-ui/icons';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { isNotYet, type HubTopic } from './hubTopic';

export interface HubRowProps extends HubTopic {
  /** False: no description on a phone (it would not fit on one line). Default true. */
  descriptionOnPhone?: boolean;
  /**
   * 'end' (default): a short value at the right ("2 члена"). 'below': the value on its own line
   * under the title, for values that are sentences ("~1240 € разходи за целия месец"), which would
   * squeeze the title at 430 px (the Анализи hub on a phone, 17-4). 'wrap': at the right; on a
   * phone, when it does not fit next to the title, on a line under it (narrower than 430 px:
   * always). A long title or
   * description takes two lines, so nothing is cut off at 360 px or on a small desktop (17-7).
   */
  valuePosition?: 'end' | 'below' | 'wrap';
}

/**
 * For 'wrap', on a phone narrower than 430 px EVERY value is under its title: there some fit beside
 * it and some do not, and the list looked ragged (Niki, 2027-01-01). Not a theme breakpoint:
 * 430 px is the width Niki kept as it is, where only the longest row still wraps.
 */
const UNDER_ON_A_NARROW_PHONE = {
  '@media screen and (max-width: 429px)': { flexBasis: '100%', textAlign: 'left' },
} as const;

export function HubRow({
  href,
  icon,
  title,
  description,
  descriptionOnPhone = true,
  valuePosition = 'end',
  value,
  isLoading = false,
  notYet,
}: HubRowProps) {
  const t = useTranslations('hub');
  const dim = isNotYet(notYet);
  const hasValue = !dim && value !== undefined && value !== null;
  const valueBelow = valuePosition === 'below';
  const wraps = valuePosition === 'wrap';

  const text = (
    <VStack
      align="start"
      spacing={0}
      flex={wraps ? { base: '1 1 auto', md: 1 } : 1}
      minW={0}
      maxW="100%"
    >
      <Text fontWeight="semibold" color={dim ? 'fg.muted' : 'fg'} noOfLines={wraps ? 2 : 1}>
        {title}
      </Text>
      {dim ? (
        <Text fontSize="sm" color="fg.muted" noOfLines={1}>
          {t('tile.notYet', { condition: notYet })}
        </Text>
      ) : valueBelow && isLoading ? (
        <Skeleton height="14px" width="60%" borderRadius="sm" mt={1} />
      ) : valueBelow && hasValue ? (
        <Text fontSize="sm" color="fg" sx={{ fontVariantNumeric: 'tabular-nums' }} noOfLines={2}>
          {value}
        </Text>
      ) : description ? (
        <Text
          fontSize="sm"
          color="fg.muted"
          noOfLines={wraps ? 2 : 1}
          // -webkit-box, not block: the clamp (noOfLines) needs it.
          display={descriptionOnPhone ? '-webkit-box' : { base: 'none', md: '-webkit-box' }}
        >
          {description}
        </Text>
      ) : null}
    </VStack>
  );
  const valueAtEnd = valueBelow ? null : !dim && isLoading ? (
    <Box flexShrink={0} sx={wraps ? UNDER_ON_A_NARROW_PHONE : undefined}>
      <Skeleton height="16px" width="64px" borderRadius="sm" />
    </Box>
  ) : hasValue ? (
    <Box
      fontWeight="semibold"
      fontSize="sm"
      color="fg"
      textAlign="right"
      flexShrink={0}
      sx={{
        fontVariantNumeric: 'tabular-nums',
        ...(wraps ? UNDER_ON_A_NARROW_PHONE : {}),
      }}
    >
      {value}
    </Box>
  ) : null;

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
      {icon ? (
        <Icon as={icon} boxSize={5} color={dim ? 'fg.subtle' : 'accent'} flexShrink={0} />
      ) : null}
      {wraps ? (
        // A phone only: wider, the description is there, and its length would decide the line.
        <Flex flex={1} minW={0} wrap={{ base: 'wrap', md: 'nowrap' }} align="center" columnGap={4}>
          {text}
          {valueAtEnd}
        </Flex>
      ) : (
        <>
          {text}
          {valueAtEnd}
        </>
      )}
      <Icon as={ChevronRightIcon} boxSize={5} color="fg.subtle" flexShrink={0} />
    </Flex>
  );
}

/** The card that holds a hub's rows, with a line between them. */
export function HubRowGroup({ children }: { children: ReactNode }) {
  if (Children.toArray(children).length === 0) return null;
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
