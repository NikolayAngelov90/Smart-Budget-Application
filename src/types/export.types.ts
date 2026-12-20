/**
 * Export Types
 * Story 8.2: Export Financial Report to PDF
 *
 * Type definitions for export functionality
 */

/**
 * PDF Monthly Report Data Structure
 * AC-8.2.4-8.2.7: Report includes month, summary, categories, and top transactions
 */
export interface PDFReportData {
  /** Month in YYYY-MM format */
  month: string;

  /** Currencies step 4: the currency every amount below is in. */
  baseCurrency: string;

  /** The entry currencies of the month's transactions, sorted (the T7 line). */
  currencies: string[];

  /** The month's transactions with no stored amount in `baseCurrency` yet (T10). */
  pendingCount: number;

  /** Financial summary for the month */
  summary: {
    totalIncome: number;
    totalExpenses: number;
    netBalance: number;
  };

  /** Category breakdown with amounts and percentages */
  categories: Array<{
    name: string;
    total: number;
    percentage: number;
    color: string;
  }>;

  /** Top 5 highest expense transactions */
  topTransactions: Array<{
    date: string;
    category: string;
    /** The stored amount, in `baseCurrency`. */
    base_amount: number;
    notes: string;
  }>;
}
