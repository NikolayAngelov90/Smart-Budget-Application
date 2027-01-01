import { format } from 'date-fns';

/**
 * `n` calendar days before `from`, at the same local time, as an ISO timestamp.
 *
 * Not `Date.now() - n × 24 h`: across a clock change that is n - 1 calendar days, and
 * `differenceInDays` (the subscriptions' overdue rule) counts calendar days, so a test of a limit
 * would test the day before it.
 */
export function calendarDaysAgo(n: number, from: Date = new Date()): string {
  const date = new Date(from);
  date.setDate(date.getDate() - n);
  return date.toISOString();
}

/** The local day (yyyy-MM-dd) `n` calendar days ago: a DATE column's value, never the UTC day. */
export function localDayAgo(n: number): string {
  return format(new Date(calendarDaysAgo(n)), 'yyyy-MM-dd');
}
