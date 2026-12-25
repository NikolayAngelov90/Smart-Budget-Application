import type { BudgetSummary } from '@/types/database.types';

/**
 * Budget health on-brand (Quiet Ledger): evergreen (on track), amber (warning), clay (over).
 * Not banking-alarm green/orange/red. One map, so one budget has one colour on every page.
 */
export const BUDGET_STATUS_COLOR: Record<BudgetSummary['status'], string> = {
  ok: 'evergreen',
  warning: 'amber',
  over: 'clay',
};
