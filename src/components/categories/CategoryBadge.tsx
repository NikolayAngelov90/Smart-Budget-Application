'use client';

/**
 * CategoryBadge Component
 * Story 4.4: Category Color-Coding and Visual Display
 *
 * Reusable component for displaying categories with color coding throughout the app.
 * Supports multiple variants for different use cases:
 * - 'dot': Color circle + category name (for dropdowns, transaction lists)
 * - 'badge': Colored background badge (for category management page)
 * - 'border': Left border accent (alternative styling)
 *
 * Features:
 * - WCAG AA compliant contrast (3:1 minimum)
 * - Mobile responsive (minimum 8px color indicators)
 * - Consistent visual treatment across all components
 * - TypeScript strict mode compatible
 *
 * Usage:
 * <CategoryBadge category={category} variant="dot" size="md" />
 */

import { Box, HStack, Text, Badge } from '@chakra-ui/react';
import { readableBadge } from '@/lib/utils/contrast';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { NO_CATEGORY_COLOR } from '@/lib/categories/noCategory';
import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

export type CategoryBadgeVariant = 'dot' | 'badge' | 'border';
export type CategoryBadgeSize = 'sm' | 'md' | 'lg';

interface Category {
  id: string;
  name: StoredCategoryName;
  system_key?: SystemCategoryKey | null;
  isOwn?: boolean;
  color: string; // Hex format: #RRGGBB
  type: 'income' | 'expense';
}

interface CategoryBadgeProps {
  /** Null: a transaction whose category the person cannot read, "No category". */
  category: Category | null;
  variant?: CategoryBadgeVariant;
  size?: CategoryBadgeSize;
  showType?: boolean; // Optional: display category type
  /** The categories it is shown next to, where the person chooses or compares. */
  among?: readonly Category[];
}

/**
 * Get size dimensions based on variant and size prop
 */
function getDotDimensions(size: CategoryBadgeSize) {
  const sizes = {
    sm: { dotSize: 2, fontSize: 'xs' as const }, // 8px dot
    md: { dotSize: 3, fontSize: 'sm' as const }, // 12px dot
    lg: { dotSize: 4, fontSize: 'md' as const }, // 16px dot
  };
  return sizes[size];
}

function getBadgeDimensions(size: CategoryBadgeSize) {
  const sizes = {
    sm: { fontSize: 'xs' as const, px: 2, py: 0.5 },
    md: { fontSize: 'sm' as const, px: 3, py: 1 },
    lg: { fontSize: 'md' as const, px: 4, py: 1.5 },
  };
  return sizes[size];
}

function getBorderDimensions(size: CategoryBadgeSize) {
  const sizes = {
    sm: { borderWidth: '3px', fontSize: 'xs' as const, px: 2, py: 1 },
    md: { borderWidth: '4px', fontSize: 'sm' as const, px: 3, py: 1.5 },
    lg: { borderWidth: '5px', fontSize: 'md' as const, px: 4, py: 2 },
  };
  return sizes[size];
}

export function CategoryBadge({
  category,
  variant = 'dot',
  size = 'md',
  showType = false,
  among,
}: CategoryBadgeProps) {
  const name = useCategoryName()(category, among);
  const color = category?.color ?? NO_CATEGORY_COLOR;
  const type = showType && category?.type;
  // Variant: Dot (color circle + name)
  if (variant === 'dot') {
    const dimensions = getDotDimensions(size);

    return (
      <HStack spacing={2} align="center">
        <Box
          w={dimensions.dotSize}
          h={dimensions.dotSize}
          borderRadius="full"
          bg={color}
          flexShrink={0}
          // Ring so the swatch stays visible whatever colour the user picked —
          // inverts with the mode (a fixed light ring vanished on dark cards).
          border="1px solid"
          borderColor="border.onColor"
          aria-hidden
        />
        <Text fontSize={dimensions.fontSize} fontWeight="normal" lineHeight="short">
          {name}
        </Text>
        {type && (
          <Text fontSize="xs" color="fg.subtle" fontStyle="italic">
            ({type})
          </Text>
        )}
      </HStack>
    );
  }

  // Variant: Badge (colored background)
  if (variant === 'badge') {
    const dimensions = getBadgeDimensions(size);
    const readable = readableBadge(color);

    return (
      <Badge
        bg={readable.background}
        color={readable.color}
        fontSize={dimensions.fontSize}
        px={dimensions.px}
        py={dimensions.py}
        borderRadius="md"
        fontWeight="medium"
        // Inverting ring — see the dot variant above.
        border="1px solid"
        borderColor="border.onColor"
      >
        {name}
        {type && ` (${type})`}
      </Badge>
    );
  }

  // Variant: Border (left border accent)
  if (variant === 'border') {
    const dimensions = getBorderDimensions(size);

    return (
      <Box
        borderLeft={dimensions.borderWidth}
        borderColor={color}
        pl={dimensions.px}
        py={dimensions.py}
      >
        <Text fontSize={dimensions.fontSize} fontWeight="medium">
          {name}
        </Text>
        {type && (
          <Text fontSize="xs" color="fg.muted" mt={0.5}>
            {type}
          </Text>
        )}
      </Box>
    );
  }

  return null;
}
