/**
 * householdInsightEngine tests — Story 13.10 (pure, deterministic)
 */

import {
  detectHouseholdCategoryChanges,
  detectHouseholdSpendChange,
  generateHouseholdInsights,
} from '@/lib/ai/householdInsightEngine';
import type { HouseholdPeriodTotal } from '@/types/database.types';
import { asStoredName } from '@/lib/categories/categoryName';

function cat(id: string, name: string, total: number, pending_count = 0): HouseholdPeriodTotal {
  return {
    category_id: id,
    category_name: asStoredName(name),
    total,
    currency: 'CHF',
    pending_count,
  };
}
/** These categories already had shared spending before last month, so they can be compared. */
const sharedBefore = (...ids: string[]) => ids.map((id) => cat(id, id, 50));

describe('detectHouseholdCategoryChanges', () => {
  it('gives an increase as a positive percentage, with both amounts', () => {
    const insights = detectHouseholdCategoryChanges({
      current: [cat('c1', 'Groceries', 120)],
      previous: [cat('c1', 'Groceries', 100)],
      earlier: sharedBefore('c1'),
    });
    expect(insights).toHaveLength(1);
    expect(insights[0]!.metadata).toMatchObject({
      category_name: 'Groceries',
      current_amount: 120,
      previous_amount: 100,
      currency: 'CHF',
      percent_change: 20,
    });
  });

  it('gives a decrease as a negative percentage', () => {
    const insights = detectHouseholdCategoryChanges({
      current: [cat('c1', 'Dining', 70)],
      previous: [cat('c1', 'Dining', 100)],
      earlier: sharedBefore('c1'),
    });
    expect(insights[0]!.metadata.percent_change).toBe(-30);
  });

  it('suppresses changes below the 15% threshold', () => {
    const insights = detectHouseholdCategoryChanges({
      current: [cat('c1', 'Groceries', 105)],
      previous: [cat('c1', 'Groceries', 100)],
      earlier: sharedBefore('c1'),
    });
    expect(insights).toEqual([]);
  });

  it('suppresses categories below the baseline floor (avoids noise / divide-by-near-zero)', () => {
    const insights = detectHouseholdCategoryChanges({
      current: [cat('c1', 'Tiny', 50)],
      previous: [cat('c1', 'Tiny', 5)],
      earlier: sharedBefore('c1'), // below BASELINE_FLOOR (20)
    });
    expect(insights).toEqual([]);
  });

  it('does not divide by zero when previous is absent', () => {
    const insights = detectHouseholdCategoryChanges({
      current: [cat('c1', 'New', 200)],
      previous: [],
      earlier: sharedBefore('c1'),
    });
    expect(insights).toEqual([]);
  });

  it('caps at 3 and sorts by largest swing first', () => {
    const insights = detectHouseholdCategoryChanges({
      current: [cat('a', 'A', 200), cat('b', 'B', 300), cat('c', 'C', 130), cat('d', 'D', 125)],
      previous: [cat('a', 'A', 100), cat('b', 'B', 100), cat('c', 'C', 100), cat('d', 'D', 100)],
      earlier: sharedBefore('a', 'b', 'c', 'd'),
    });
    expect(insights).toHaveLength(3);
    expect(insights[0]!.metadata.category_name).toBe('B'); // +200% biggest
  });
});

describe('detectHouseholdSpendChange', () => {
  it('reports overall higher spend', () => {
    const insights = detectHouseholdSpendChange({
      current: [cat('a', 'A', 150), cat('b', 'B', 150)],
      previous: [cat('a', 'A', 100), cat('b', 'B', 100)],
      earlier: sharedBefore('a', 'b'),
    });
    expect(insights).toHaveLength(1);
    expect(insights[0]!.metadata.percent_change).toBe(50);
  });

  it('returns nothing below threshold', () => {
    expect(
      detectHouseholdSpendChange({
        current: [cat('a', 'A', 105)],
        previous: [cat('a', 'A', 100)],
        earlier: sharedBefore('a'),
      })
    ).toEqual([]);
  });
});

describe('a category with no shared spending from before last month', () => {
  // Shared halfway through last month: its total then is only a part of what was spent.
  const recentlyShared = {
    current: [cat('old', 'Groceries', 240), cat('new', 'Fuel', 240)],
    previous: [cat('old', 'Groceries', 100), cat('new', 'Fuel', 40)],
  };

  it('is not compared, and the others still are', () => {
    const insights = detectHouseholdCategoryChanges({
      ...recentlyShared,
      earlier: [cat('old', 'Groceries', 50), cat('new', 'Fuel', 0)],
    });
    expect(insights.map((i) => i.metadata.category_name)).toEqual(['Groceries']);
  });

  it('keeps the overall comparison out, because that names all shared spending', () => {
    expect(detectHouseholdSpendChange({ ...recentlyShared, earlier: sharedBefore('old') })).toEqual(
      []
    );
    expect(
      detectHouseholdSpendChange({ ...recentlyShared, earlier: sharedBefore('old', 'new') })
    ).toHaveLength(1);
  });

  it('also when its only spending was last month', () => {
    expect(
      detectHouseholdSpendChange({
        current: [cat('old', 'Groceries', 240), cat('new', 'Fuel', 0)],
        previous: [cat('old', 'Groceries', 100), cat('new', 'Fuel', 40)],
        earlier: sharedBefore('old'),
      })
    ).toEqual([]);
  });

  it('does not matter while nothing was spent in it in either month', () => {
    expect(
      detectHouseholdSpendChange({
        current: [cat('old', 'Groceries', 240), cat('new', 'Fuel', 0)],
        previous: [cat('old', 'Groceries', 100), cat('new', 'Fuel', 0)],
        earlier: sharedBefore('old'),
      })
    ).toHaveLength(1);
  });
});

describe('an amount still waiting for its rate', () => {
  const both = {
    current: [cat('a', 'A', 200), cat('b', 'B', 200)],
    earlier: sharedBefore('a', 'b'),
  };
  const previous = [cat('a', 'A', 100), cat('b', 'B', 100)];

  it.each([
    ['this month', { ...both, current: [cat('a', 'A', 200, 1), both.current[1]!], previous }],
    ['last month', { ...both, previous: [cat('a', 'A', 100, 1), previous[1]!] }],
  ])('%s: that category is not compared, and neither is the whole', (_when, input) => {
    expect(detectHouseholdCategoryChanges(input).map((i) => i.metadata.category_name)).toEqual([
      'B',
    ]);
    expect(detectHouseholdSpendChange(input)).toEqual([]);
  });

  it('before last month: it still proves the category was shared', () => {
    const earlier = [cat('a', 'A', 0, 1), cat('b', 'B', 50)];
    expect(detectHouseholdCategoryChanges({ ...both, previous, earlier })).toHaveLength(2);
    expect(detectHouseholdSpendChange({ ...both, previous, earlier })[0]!.metadata).toMatchObject({
      current_amount: 400,
      currency: 'CHF',
    });
  });
});

describe('generateHouseholdInsights', () => {
  it('returns [] for empty inputs', () => {
    expect(generateHouseholdInsights({ current: [], previous: [], earlier: [] })).toEqual([]);
  });

  it('combines overall + per-category insights (overall first)', () => {
    const insights = generateHouseholdInsights({
      current: [cat('c1', 'Groceries', 200)],
      previous: [cat('c1', 'Groceries', 100)],
      earlier: sharedBefore('c1'),
    });
    expect(insights[0]!.type).toBe('household_spend_change');
    expect(insights.some((i) => i.type === 'household_category_change')).toBe(true);
  });
});
