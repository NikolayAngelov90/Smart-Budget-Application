/**
 * Nudge Engine Tests — Story 12.3
 * Pure unit tests — no mocks needed.
 */

import { evaluateNudge } from '../nudgeEngine';
import { asStoredName } from '@/lib/categories/categoryName';

const BASE = {
  userId: 'u1',
  categoryId: 'cat-dining',
  categoryName: asStoredName('Dining'),
  affectedGoalName: null,
  currency: 'USD',
  isRegularBill: false,
  pendingCount: 0,
};

describe('evaluateNudge', () => {
  describe('guard cases', () => {
    it('returns null when historicalAvg is 0 (new category)', () => {
      expect(evaluateNudge({ ...BASE, currentMonthTotal: 500, historicalAvg: 0 })).toBeNull();
    });

    it('returns null when pctOfAvg < 80', () => {
      // 79% — just below threshold
      expect(evaluateNudge({ ...BASE, currentMonthTotal: 79, historicalAvg: 100 })).toBeNull();
    });

    it('returns null at exactly 79%', () => {
      expect(evaluateNudge({ ...BASE, currentMonthTotal: 79, historicalAvg: 100 })).toBeNull();
    });
  });

  describe('a regular bill (Niki, 2027-01-01)', () => {
    it.each(['explicit', 'historical_average'] as const)(
      'says nothing up to its baseline (%s), and speaks above it',
      (budgetSource) => {
        const bill = { ...BASE, isRegularBill: true, historicalAvg: 100, budgetSource };
        expect(evaluateNudge({ ...bill, currentMonthTotal: 80 })).toBeNull();
        expect(evaluateNudge({ ...bill, currentMonthTotal: 100 })).toBeNull();
        expect(evaluateNudge({ ...bill, currentMonthTotal: 100.01 })).not.toBeNull();
      }
    );
  });

  describe('approaching threshold (80% to exactly 100%)', () => {
    it('triggers at exactly 80%', () => {
      const result = evaluateNudge({ ...BASE, currentMonthTotal: 80, historicalAvg: 100 });
      expect(result).not.toBeNull();
      expect(result!.severity).toBe('approaching');
      expect(result!.pctOfAvg).toBe(80);
    });

    it('triggers at 85%', () => {
      const result = evaluateNudge({ ...BASE, currentMonthTotal: 85, historicalAvg: 100 });
      expect(result!.severity).toBe('approaching');
      expect(result!.pctOfAvg).toBe(85);
    });
  });

  describe('exceeded: over the baseline', () => {
    it.each([
      [100, 'approaching', 100], // exactly on it is not over it
      [99.6, 'approaching', 99], // not "100%" either
      [100.01, 'exceeded', 100],
    ])('%d of 100 is %s, at %d%%', (currentMonthTotal, severity, pctOfAvg) => {
      const result = evaluateNudge({ ...BASE, currentMonthTotal, historicalAvg: 100 });
      expect(result).toMatchObject({ severity, pctOfAvg });
    });

    it('a baseline with fractions of a cent is compared as the amounts are shown', () => {
      const result = evaluateNudge({ ...BASE, currentMonthTotal: 33.33, historicalAvg: 100 / 3 });
      expect(result).toMatchObject({
        severity: 'approaching',
        pctOfAvg: 100,
        historicalAvg: 33.33,
      });
    });

    it('triggers above 100%', () => {
      const result = evaluateNudge({ ...BASE, currentMonthTotal: 150, historicalAvg: 100 });
      expect(result!.severity).toBe('exceeded');
      expect(result!.pctOfAvg).toBe(150);
    });
  });

  describe('payload fields', () => {
    it('returns correct payload shape', () => {
      const result = evaluateNudge({ ...BASE, currentMonthTotal: 80, historicalAvg: 100 });
      expect(result).toMatchObject({
        categoryId: 'cat-dining',
        categoryName: 'Dining',
        currentMonthTotal: 80,
        historicalAvg: 100,
        pctOfAvg: 80,
        budgetSource: 'historical_average',
        affectedGoalName: null,
        currency: 'USD',
        pendingCount: 0,
      });
      // Text is written by nudgeText, in the reader's language.
      expect(result).not.toHaveProperty('title');
      expect(result).not.toHaveProperty('body');
    });
  });

  // ADR-025: the baseline may be an explicit user-set budget — copy must be honest
  describe('explicit budget source (ADR-025)', () => {
    it('says which baseline it was', () => {
      expect(
        evaluateNudge({
          ...BASE,
          currentMonthTotal: 120,
          historicalAvg: 100,
          budgetSource: 'explicit',
        })
      ).toMatchObject({ severity: 'exceeded', budgetSource: 'explicit' });
    });

    it('still returns null below 80% with an explicit budget', () => {
      expect(
        evaluateNudge({
          ...BASE,
          currentMonthTotal: 79,
          historicalAvg: 100,
          budgetSource: 'explicit',
        })
      ).toBeNull();
    });

    it('returns null for a zero baseline regardless of source', () => {
      expect(
        evaluateNudge({
          ...BASE,
          currentMonthTotal: 50,
          historicalAvg: 0,
          budgetSource: 'explicit',
        })
      ).toBeNull();
    });
  });
});
