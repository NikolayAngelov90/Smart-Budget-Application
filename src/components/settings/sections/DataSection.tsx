'use client';

/**
 * Data & export — Story 16.8
 *
 * CSV / PDF export plus the sync-status readout. Export handlers moved verbatim
 * from the old settings page.
 */

import { useState } from 'react';
import {
  Alert,
  AlertIcon,
  Button,
  Card,
  CardBody,
  Divider,
  Heading,
  FormControl,
  FormLabel,
  HStack,
  Select,
  Text,
  VStack,
  useToast,
} from '@chakra-ui/react';
import { DownloadIcon } from '@chakra-ui/icons';
import { format, subMonths } from 'date-fns';
import { useTranslations } from 'next-intl';
import { exportMonthlyReportToPDF, exportTransactionsToCSV } from '@/lib/services/exportService';
import { SyncStatusIndicator } from '@/components/shared/SyncStatusIndicator';
import { useSettingsProfile } from '@/lib/hooks/useSettingsProfile';
import { SettingsSectionGate } from '@/components/settings/SettingsSectionGate';
import type { PDFReportData } from '@/types/export.types';
import { useAppLocale } from '@/i18n/useAppLocale';
import { getDateLocale } from '@/lib/utils/dateFormatter';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import {
  categoryName,
  uniqueCategories,
  type StoredCategoryName,
} from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

/** Local shape used by the export handlers (the joined row, not the DB row). */
interface Transaction {
  id: string;
  amount: number;
  type: 'income' | 'expense';
  date: string;
  notes: string | null;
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

export function DataSection() {
  const locale = useAppLocale();
  const t = useTranslations('settings');
  const toast = useToast();
  const { status, reload, currencyFormat } = useSettingsProfile();

  const tExports = useTranslations('exports');
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  const [isExportingCSV, setIsExportingCSV] = useState(false);

  // AC-8.2.2: Generate last 12 months for selector
  const monthOptions = Array.from({ length: 12 }, (_, i) => {
    const date = subMonths(new Date(), i);
    return {
      value: format(date, 'yyyy-MM'),
      label: format(date, 'MMMM yyyy', { locale: getDateLocale(locale) }),
    };
  });

  const handleExportPDF = async () => {
    setIsExportingPDF(true);
    try {
      const [year = '', month = ''] = selectedMonth.split('-');
      const startDate = `${year}-${month}-01`;
      const lastDay = new Date(parseInt(year), parseInt(month), 0).getDate();
      const endDate = `${year}-${month}-${lastDay}`;

      const response = await fetch(
        `/api/transactions?startDate=${startDate}&endDate=${endDate}&all=true`
      );

      if (!response.ok) throw new Error('Failed to fetch transactions');

      const data = await response.json();
      const transactions: Transaction[] = data.data;

      const totalIncome = transactions
        .filter((t) => t.type === 'income')
        .reduce((sum, t) => sum + t.amount, 0);

      const totalExpenses = transactions
        .filter((t) => t.type === 'expense')
        .reduce((sum, t) => sum + t.amount, 0);

      // By category, not by name: two categories can have one name.
      type ReportCategory = NonNullable<Transaction['category']>;
      const categoryMap = new Map<
        string | undefined,
        { category: ReportCategory | null; amount: number }
      >();
      const among = uniqueCategories(transactions);
      const nameOf = (category: ReportCategory | null) =>
        category ? categoryName(category, locale, among) : tExports('unknownCategory');
      transactions
        .filter((t) => t.type === 'expense')
        .forEach((t) => {
          const amount = (categoryMap.get(t.category?.id)?.amount ?? 0) + t.amount;
          categoryMap.set(t.category?.id, { category: t.category, amount });
        });

      const categories = Array.from(categoryMap.values())
        .map(({ category, amount }) => ({
          name: nameOf(category),
          amount,
          percentage: totalExpenses > 0 ? (amount / totalExpenses) * 100 : 0,
          color: category?.color || '#gray',
        }))
        .sort((a, b) => b.amount - a.amount);

      const topTransactions = transactions
        .filter((t) => t.type === 'expense')
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5)
        .map((t) => ({
          date: t.date,
          category: nameOf(t.category),
          amount: t.amount,
          notes: t.notes || '',
        }));

      const reportData: PDFReportData = {
        month: selectedMonth,
        summary: { totalIncome, totalExpenses, netBalance: totalIncome - totalExpenses },
        categories,
        topTransactions,
      };

      await exportMonthlyReportToPDF(reportData, currencyFormat, locale, tExports);

      toast({
        title: t('pdfDownloaded'),
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      console.error('Error exporting PDF:', error);
      toast({
        title: t('pdfFailed'),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsExportingPDF(false);
    }
  };

  const handleExportCSV = async () => {
    setIsExportingCSV(true);
    try {
      const response = await fetch('/api/transactions?all=true');
      if (!response.ok) throw new Error('Failed to fetch transactions');

      const data = await response.json();
      const transactions: Transaction[] = data.data;

      await exportTransactionsToCSV(transactions, undefined, currencyFormat, locale, tExports);

      toast({
        title: t('csvDownloaded'),
        status: 'success',
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      console.error('Error exporting CSV:', error);
      toast({
        title: t('csvFailed'),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    } finally {
      setIsExportingCSV(false);
    }
  };
  return (
    // Gated like every other section, and here it is not only about
    // hydration: the export buttons read `currencyFormat`, which starts at
    // the hardcoded 'EUR' until the profile lands. Ungated, a user on USD
    // who exported during that window got a report with € symbols over USD
    // amounts and spurious conversion columns computed against EUR.
    <SettingsSectionGate status={status} onRetry={reload}>
      <VStack spacing={6} align="stretch">
        <Card>
          <CardBody>
            <VStack spacing={6} align="stretch">
              <Text color="fg.muted">{t('exportDescription')}</Text>

              <Divider />

              <FormControl>
                <FormLabel>{t('selectMonth')}</FormLabel>
                <Select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  isDisabled={isExportingPDF}
                >
                  {monthOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </FormControl>

              <HStack spacing={4} flexWrap="wrap">
                <Button
                  leftIcon={<DownloadIcon />}
                  colorScheme="brand"
                  onClick={handleExportPDF}
                  isLoading={isExportingPDF}
                  spinner={<LocalizedSpinner />}
                  loadingText={t('generatingPdf')}
                  flex={{ base: 'none', sm: '1' }}
                  w={{ base: 'full', sm: 'auto' }}
                  minW={{ base: 0, sm: '200px' }}
                  whiteSpace="normal"
                  h="auto"
                  py={2}
                >
                  {t('exportMonthlyReport')}
                </Button>

                <Button
                  leftIcon={<DownloadIcon />}
                  // Was colorScheme="green" — raw green.500, 3.25:1 on white.
                  // CSV is the secondary export next to the PDF button.
                  colorScheme="brand"
                  variant="outline"
                  onClick={handleExportCSV}
                  isLoading={isExportingCSV}
                  spinner={<LocalizedSpinner />}
                  loadingText={t('generatingCsv')}
                  flex={{ base: 'none', sm: '1' }}
                  w={{ base: 'full', sm: 'auto' }}
                  minW={{ base: 0, sm: '200px' }}
                  whiteSpace="normal"
                  h="auto"
                  py={2}
                >
                  {t('exportAllTransactions')}
                </Button>
              </HStack>
            </VStack>
          </CardBody>
        </Card>

        {/* Story 8.4: Data Sync Status — AC-8.4.2 */}
        <Card>
          <CardBody>
            <VStack spacing={4} align="stretch">
              <Heading as="h2" size="md" color="fg">
                {t('dataSyncStatus')}
              </Heading>
              <Text fontSize="sm" color="fg.muted">
                {t('dataSyncDescription')}
              </Text>
              <SyncStatusIndicator />
              <Alert status="success" borderRadius="md">
                <AlertIcon />
                <Text fontSize="sm">{t('syncDescription')}</Text>
              </Alert>
            </VStack>
          </CardBody>
        </Card>
      </VStack>
    </SettingsSectionGate>
  );
}
