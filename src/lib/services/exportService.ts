/**
 * Export Service
 * Story 8.1: Export Transactions to CSV
 * Story 8.2: Export Financial Report to PDF
 * Story 9.5: Export Analytics Integration
 *
 * Client-side export functionality for transactions and reports.
 * Privacy-first design: All processing happens in the browser.
 */

import Papa from 'papaparse';
import { format } from 'date-fns';
import { logger } from '@/lib/utils/logger';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { PDFReportData } from '@/types/export.types';
import { trackCSVExported, trackPDFExported } from './analyticsService';
import { APP_SHORT_NAME } from '@/lib/pwa/appName';
import { formatCurrency, intlLocale } from '@/lib/utils/currency';
import type { SupportedLocale } from '@/i18n/config';
import { getDateLocale } from '@/lib/utils/dateFormatter';
import {
  categoryName,
  uniqueCategories,
  type StoredCategoryName,
} from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';
import { storedBaseAmount } from '@/lib/money/periodTotals';

const CSV_UTF8_BOM = '\uFEFF';
const PDF_FONT_FAMILY = 'NotoSans';
const PDF_FONT_REGULAR_FILE = 'NotoSans-Regular.ttf';
const PDF_FONT_BOLD_FILE = 'NotoSans-Bold.ttf';

type FontStyle = 'normal' | 'bold';

interface FontDefinition {
  fileName: string;
  url: string;
  style: FontStyle;
}

interface JsPDFWithFontVfs {
  addFileToVFS(fileName: string, fileContent: string): void;
  addFont(fileName: string, fontName: string, fontStyle: FontStyle): string;
  existsFileInVFS?(fileName: string): boolean;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary);
}

async function registerPdfUnicodeFont(doc: jsPDF): Promise<string> {
  const fontDoc = doc as Partial<JsPDFWithFontVfs>;

  if (
    typeof window === 'undefined' ||
    typeof fetch === 'undefined' ||
    typeof fontDoc.addFileToVFS !== 'function' ||
    typeof fontDoc.addFont !== 'function'
  ) {
    return 'helvetica';
  }

  const fonts: FontDefinition[] = [
    { fileName: PDF_FONT_REGULAR_FILE, url: `/fonts/${PDF_FONT_REGULAR_FILE}`, style: 'normal' },
    { fileName: PDF_FONT_BOLD_FILE, url: `/fonts/${PDF_FONT_BOLD_FILE}`, style: 'bold' },
  ];
  const addFileToVFS = fontDoc.addFileToVFS.bind(fontDoc);
  const addFont = fontDoc.addFont.bind(fontDoc);

  try {
    await Promise.all(
      fonts.map(async ({ fileName, url, style }) => {
        const fontExists =
          typeof fontDoc.existsFileInVFS === 'function' && fontDoc.existsFileInVFS(fileName);

        if (!fontExists) {
          const response = await fetch(url);

          if (!response.ok) {
            throw new Error(`Failed to load PDF font: ${url}`);
          }

          const fontBase64 = arrayBufferToBase64(await response.arrayBuffer());
          addFileToVFS(fileName, fontBase64);
        }
        addFont(fileName, PDF_FONT_FAMILY, style);
      })
    );

    return PDF_FONT_FAMILY;
  } catch (error) {
    // No report rather than an unreadable one: the built-in font has no Cyrillic, so
    // Bulgarian labels and names would come out as random signs.
    logger.error('ExportService', 'Error loading Unicode PDF font:', error);
    throw error;
  }
}

/**
 * Transaction type with category information
 * Matches the structure returned by GET /api/transactions
 */
export interface TransactionWithCategory {
  id: string;
  amount: number;
  type: 'income' | 'expense';
  date: string;
  notes: string | null;
  currency?: string; // Story 10-6
  exchange_rate?: number | null; // Story 10-6
  /** Currencies step 4: what the database stored in the base currency. */
  conversion_status?: string | null;
  base_amount?: number | string | null;
  base_currency?: string | null;
  base_rate?: number | string | null;
  created_at: string;
  category: {
    id: string;
    name: StoredCategoryName;
    system_key?: SystemCategoryKey | null;
    isOwn?: boolean;
    color: string;
    type: 'income' | 'expense';
  } | null;
}

/**
 * The texts of both files come from the `exports` messages, in the app's language
 * (Phase B, PR 6): useTranslations('exports'). What people typed stays as it is.
 */
export type ExportTranslator = (key: string, values?: Record<string, string | number>) => string;

/** A transaction's calendar day. Never `new Date('2025-01-15')`: that is UTC midnight. */
function localDay(isoDate: string): Date {
  const [year = 0, month = 1, day = 1] = isoDate.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Export transactions to CSV file
 *
 * AC-8.1.1: Export button triggers CSV download
 * AC-8.1.2: Browser save dialog triggered
 * AC-8.1.3: Filename format transactions-YYYY-MM-DD.csv
 * AC-8.1.4: CSV columns - Date, Type, Category, Amount, Notes, Created At
 * AC-8.1.5: All transactions included, sorted by date (newest first)
 * AC-8.1.6: Special characters properly escaped
 * AC-8.1.7: Amount formatted as $123.45
 * AC-8.1.8: Date format YYYY-MM-DD (ISO 8601)
 * AC-8.1.9: Progress indicator for large datasets (>5,000 transactions)
 * AC-8.1.10: Client-side processing with papaparse
 *
 * @param transactions - Array of transactions with category information
 * @param onProgress - Optional callback for progress updates (0-100)
 * @param baseCurrency - The person's base currency: the stored amounts are in it
 * @param locale - The app's language
 * @param t - useTranslations('exports')
 * @returns Promise that resolves when download is triggered
 */
export async function exportTransactionsToCSV(
  transactions: TransactionWithCategory[],
  onProgress: ((progress: number) => void) | undefined,
  baseCurrency: string,
  locale: SupportedLocale,
  t: ExportTranslator
): Promise<void> {
  try {
    const csv = await buildTransactionsCsv(transactions, onProgress, baseCurrency, locale, t);

    // Create blob for download
    const blob = new Blob([CSV_UTF8_BOM + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    // AC-8.1.3: Filename format transactions-YYYY-MM-DD.csv
    const filename = `transactions-${format(new Date(), 'yyyy-MM-dd')}.csv`;

    // AC-8.1.2: Trigger browser download
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();

    // Clean up
    URL.revokeObjectURL(url);

    // Report completion
    onProgress?.(100);

    // AC-9.5.1, AC-9.5.5: Track CSV export (fire-and-forget, don't break export)
    trackCSVExported(transactions.length).catch(() => {
      // swallow-ok: the export already finished (file saved above); trackEvent logs
      // its own failures in analyticsService, and analytics must not fail an export.
    });
  } catch (error) {
    logger.error('ExportService', 'Error exporting transactions to CSV:', error);
    throw new Error('Failed to export transactions. Please try again.');
  }
}

/**
 * The CSV text, without the download. Currencies step 4: the "Converted Amount"
 * column is the amount the database STORED in the base currency, for every row
 * that has one (a row entered in the base currency too), and empty for a row not
 * converted yet. Summing that column for a month gives the dashboard's figures.
 */
export async function buildTransactionsCsv(
  transactions: TransactionWithCategory[],
  onProgress: ((progress: number) => void) | undefined,
  baseCurrency: string,
  locale: SupportedLocale,
  t: ExportTranslator
): Promise<string> {
  // AC-8.1.9: For large datasets, process in chunks to avoid freezing
  const CHUNK_SIZE = 1000;
  const totalTransactions = transactions.length;
  const among = uniqueCategories(transactions);
  const csvData: Record<string, string>[] = [];
  const rate = new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });

  // Report initial progress
  onProgress?.(0);

  // Process transactions in chunks
  for (let i = 0; i < totalTransactions; i += CHUNK_SIZE) {
    const chunk = transactions.slice(i, i + CHUNK_SIZE);

    // AC-8.1.4, 8.1.7, 8.1.8: Map chunk to CSV structure
    // AC-10.6.9: Include Currency, Exchange Rate, Converted Amount columns
    const chunkData = chunk.map((tx) => {
      // eslint-disable-next-line no-restricted-syntax
      const txCurrency = tx.currency || baseCurrency;
      const stored = storedBaseAmount(tx, baseCurrency);
      // The rate the database used, shown only where one was needed.
      const storedRate =
        stored !== null && txCurrency !== baseCurrency && tx.base_rate != null
          ? Number(tx.base_rate)
          : null;

      return {
        // AC-8.1.8: Date in YYYY-MM-DD format (ISO 8601)
        [t('date')]: tx.date.slice(0, 10),

        // Type: income or expense
        [t('type')]: t(tx.type),

        // The category can be one the person no longer sees
        [t('category')]: tx.category
          ? categoryName(tx.category, locale, among)
          : t('unknownCategory'),

        // AC-8.1.7: Amount formatted with transaction's currency
        [t('amount')]: formatCurrency(tx.amount, locale, txCurrency),

        // Story 10-6: Currency code
        [t('currency')]: txCurrency,

        // Story 10-6: Exchange rate (empty if same currency)
        [t('exchangeRate')]: storedRate !== null ? rate.format(storedRate) : '',

        // The stored amount in the base currency; empty while not converted
        [t('convertedAmount')]: stored !== null ? formatCurrency(stored, locale, baseCurrency) : '',

        // Notes: empty string if null (not "null")
        [t('notes')]: tx.notes || '',

        // Created At: Full timestamp
        [t('createdAt')]: format(new Date(tx.created_at), 'yyyy-MM-dd HH:mm:ss'),
      };
    });

    csvData.push(...chunkData);

    // Report progress after each chunk
    const progress = Math.floor(((i + chunk.length) / totalTransactions) * 90); // Reserve 10% for CSV generation
    onProgress?.(progress);

    // Yield to browser to prevent freezing
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  // AC-8.1.10: Use papaparse for CSV generation
  // AC-8.1.6: papaparse automatically handles special character escaping
  onProgress?.(95);
  return Papa.unparse(csvData);
}

/**
 * Export monthly financial report to PDF
 * Story 8.2: Export Financial Report to PDF
 *
 * AC-8.2.1: Export button labeled "Export Monthly Report (PDF)"
 * AC-8.2.2: Month selector shows last 12 months
 * AC-8.2.3: Filename format: budget-report-YYYY-MM.pdf
 * AC-8.2.4: PDF includes header with app title and month/year
 * AC-8.2.5: PDF includes summary (income, expenses, net balance)
 * AC-8.2.6: PDF includes category breakdown table with amounts and percentages
 * AC-8.2.7: PDF includes top 5 highest expense transactions
 * AC-8.2.8: Professional styling with consistent fonts, spacing, colors
 * AC-8.2.9: Generation completes in <5 seconds
 * AC-8.2.10: Client-side processing with jsPDF
 * AC-8.2.11: A4 paper size, readable on all devices
 * AC-8.2.12: Success toast displays "PDF report downloaded!"
 *
 * @param reportData - Built by buildMonthlyReport: every amount is in reportData.baseCurrency
 * @param locale - The app's language
 * @param t - useTranslations('exports')
 * @param tCommon - useTranslations('common'), for the not-yet-converted note (T10)
 * @returns Promise that resolves when PDF download is triggered
 */
export async function exportMonthlyReportToPDF(
  reportData: PDFReportData,
  locale: SupportedLocale,
  t: ExportTranslator,
  tCommon: ExportTranslator
): Promise<void> {
  try {
    // Currencies step 4: one currency for the whole report, the one its amounts are in.
    const currencyCode = reportData.baseCurrency;
    // AC-8.2.11: Create PDF with A4 format (210x297mm)
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });
    const pdfFontFamily = await registerPdfUnicodeFont(doc);
    const percent = new Intl.NumberFormat(intlLocale(locale), {
      style: 'percent',
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    const day = new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: 'medium' });

    // AC-8.2.8: Professional styling - colors and fonts
    const primaryColor: [number, number, number] = [36, 76, 125]; // Trust Blue
    const textColor: [number, number, number] = [45, 55, 72]; // Gray 800
    const lightGray: [number, number, number] = [247, 250, 252]; // Gray 50

    let yPosition = 20;

    // AC-8.2.4: Header with app title and month/year
    doc.setFontSize(22);
    doc.setTextColor(...primaryColor);
    doc.setFont(pdfFontFamily, 'bold');
    doc.text(APP_SHORT_NAME, 105, yPosition, { align: 'center' });

    yPosition += 10;
    doc.setFontSize(16);
    doc.setTextColor(...textColor);
    doc.setFont(pdfFontFamily, 'normal');
    const monthYear = format(localDay(`${reportData.month}-01`), 'MMMM yyyy', {
      locale: getDateLocale(locale),
    });
    doc.text(t('reportTitle', { month: monthYear }), 105, yPosition, { align: 'center' });

    yPosition += 15;

    // AC-8.2.5: Summary section (income, expenses, net balance)
    doc.setFontSize(14);
    doc.setFont(pdfFontFamily, 'bold');
    doc.setTextColor(...primaryColor);
    doc.text(t('summary'), 20, yPosition);

    yPosition += 10;

    // Summary table
    autoTable(doc, {
      startY: yPosition,
      head: [[t('metric'), t('amount')]],
      body: [
        [t('totalIncome'), formatCurrency(reportData.summary.totalIncome, locale, currencyCode)],
        [
          t('totalExpenses'),
          formatCurrency(reportData.summary.totalExpenses, locale, currencyCode),
        ],
        [t('netBalance'), formatCurrency(reportData.summary.netBalance, locale, currencyCode)],
      ],
      theme: 'grid',
      headStyles: {
        fillColor: primaryColor,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 11,
      },
      bodyStyles: {
        fontSize: 10,
        textColor: textColor,
      },
      alternateRowStyles: {
        fillColor: lightGray,
      },
      margin: { left: 20, right: 20 },
      styles: {
        font: pdfFontFamily,
        cellPadding: 5,
        lineColor: [200, 200, 200],
        lineWidth: 0.1,
      },
    });

    // @ts-expect-error - autoTable modifies doc but TypeScript doesn't know
    yPosition = doc.lastAutoTable.finalY + 8;

    // Currencies step 4: which currencies the month holds and what the amounts are
    // in (T7), and how many are not in the figures yet (T10).
    doc.setFontSize(9);
    doc.setFont(pdfFontFamily, 'normal');
    doc.setTextColor(...textColor);
    for (const line of reportNotes(reportData, t, tCommon)) {
      const wrapped: string[] = doc.splitTextToSize(line, 170);
      doc.text(wrapped, 20, yPosition);
      yPosition += wrapped.length * 4.5;
    }
    yPosition += 8;

    // AC-8.2.6: Category breakdown with amounts and percentages
    if (reportData.categories.length > 0) {
      doc.setFontSize(14);
      doc.setFont(pdfFontFamily, 'bold');
      doc.setTextColor(...primaryColor);
      doc.text(t('byCategory'), 20, yPosition);

      yPosition += 10;

      autoTable(doc, {
        startY: yPosition,
        head: [[t('category'), t('amount'), t('percentage')]],
        body: reportData.categories.map((cat) => [
          cat.name,
          formatCurrency(cat.amount, locale, currencyCode),
          percent.format(cat.percentage / 100),
        ]),
        theme: 'grid',
        headStyles: {
          fillColor: primaryColor,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 11,
        },
        bodyStyles: {
          fontSize: 10,
          textColor: textColor,
        },
        alternateRowStyles: {
          fillColor: lightGray,
        },
        margin: { left: 20, right: 20 },
        styles: {
          font: pdfFontFamily,
          cellPadding: 5,
          lineColor: [200, 200, 200],
          lineWidth: 0.1,
        },
      });

      // @ts-expect-error - autoTable modifies doc but TypeScript doesn't know
      yPosition = doc.lastAutoTable.finalY + 15;
    }

    // AC-8.2.7: Top 5 highest expense transactions
    if (reportData.topTransactions.length > 0) {
      // Check if we need a new page
      if (yPosition > 240) {
        doc.addPage();
        yPosition = 20;
      }

      doc.setFontSize(14);
      doc.setFont(pdfFontFamily, 'bold');
      doc.setTextColor(...primaryColor);
      doc.text(t('topExpenses'), 20, yPosition);

      yPosition += 10;

      autoTable(doc, {
        startY: yPosition,
        head: [[t('date'), t('category'), t('amount'), t('notes')]],
        body: reportData.topTransactions.map((tx) => [
          day.format(localDay(tx.date)),
          tx.category,
          formatCurrency(tx.amount, locale, currencyCode),
          tx.notes || '-',
        ]),
        theme: 'grid',
        headStyles: {
          fillColor: primaryColor,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 11,
        },
        bodyStyles: {
          fontSize: 10,
          textColor: textColor,
        },
        alternateRowStyles: {
          fillColor: lightGray,
        },
        margin: { left: 20, right: 20 },
        styles: {
          font: pdfFontFamily,
          cellPadding: 5,
          lineColor: [200, 200, 200],
          lineWidth: 0.1,
        },
        columnStyles: {
          3: { cellWidth: 60 }, // Notes column wider
        },
      });
    }

    // AC-8.2.3: Filename format budget-report-YYYY-MM.pdf
    const filename = `budget-report-${reportData.month}.pdf`;

    // Get page count before saving
    const pageCount = doc.getNumberOfPages();

    // AC-8.2.10: Trigger browser download (client-side)
    doc.save(filename);

    // AC-9.5.2, AC-9.5.5: Track PDF export (fire-and-forget, don't break export)
    trackPDFExported(reportData.month, pageCount).catch(() => {
      // swallow-ok: the export already finished (file saved above); trackEvent logs
      // its own failures in analyticsService, and analytics must not fail an export.
    });
  } catch (error) {
    logger.error('ExportService', 'Error generating PDF report:', error);
    throw new Error('Failed to generate PDF report. Please try again.');
  }
}

/** The report's notes under the summary: T7 always, T10 when a row is not converted. */
export function reportNotes(
  reportData: Pick<PDFReportData, 'baseCurrency' | 'currencies' | 'pendingCount'>,
  t: ExportTranslator,
  tCommon: ExportTranslator
): string[] {
  const currencies = reportData.currencies.length
    ? reportData.currencies
    : [reportData.baseCurrency];
  const notes = [
    t('currenciesLine', { currencies: currencies.join(', '), base: reportData.baseCurrency }),
  ];
  if (reportData.pendingCount > 0) {
    notes.push(tCommon('notYetConverted', { count: reportData.pendingCount }));
  }
  return notes;
}
