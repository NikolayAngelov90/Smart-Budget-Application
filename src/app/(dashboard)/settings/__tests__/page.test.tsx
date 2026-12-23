/**
 * Story 8.2: Export Financial Report to PDF
 * Integration Tests for Settings Page PDF Export
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
// Story 16.8: export moved to the Data sub-page, the digest toggle to Notifications.
import SettingsPage from '@/app/(dashboard)/settings/data/page';
import NotificationsPage from '@/app/(dashboard)/settings/notifications/page';
import PersonalizationPage from '@/app/(dashboard)/settings/personalization/page';
import { storedInOwnCurrency } from '@/test-utils/storedAmounts';
import * as exportService from '@/lib/services/exportService';
import type { UserProfile } from '@/types/user.types';

// Mock Chakra UI useToast
const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: () => mockToast,
}));

// Story 15.7: spy the scoped mutate so the show-all test can assert the
// DISCLOSURE_KEY revalidation. Delegate to the REAL useSWRConfig (so useSWR
// keeps its cache/subscribe/config) and only swap `mutate` for the spy.
// (mock-prefixed name is hoist-safe for jest.mock.)
const mockSwrMutate = jest.fn();
jest.mock('swr', () => {
  const actual = jest.requireActual('swr');
  return {
    __esModule: true,
    ...actual,
    default: actual.default, // preserve the useSWR default export through the mock
    useSWRConfig: () => ({ ...actual.useSWRConfig(), mutate: mockSwrMutate }),
  };
});

// Mock the export service
jest.mock('@/lib/services/exportService', () => ({
  exportMonthlyReportToPDF: jest.fn(),
  exportTransactionsToCSV: jest.fn(),
}));

// Mock the settings service
jest.mock('@/lib/services/settingsService', () => ({
  getUserProfile: jest.fn(),
  updateUserProfile: jest.fn(),
  deleteUserAccount: jest.fn(),
}));

// Import mocked services
import * as settingsService from '@/lib/services/settingsService';

const mockExportMonthlyReportToPDF = exportService.exportMonthlyReportToPDF as jest.MockedFunction<
  typeof exportService.exportMonthlyReportToPDF
>;

const mockGetUserProfile = settingsService.getUserProfile as jest.MockedFunction<
  typeof settingsService.getUserProfile
>;

// Mock fetch
global.fetch = jest.fn();

// Helper to create a mock Response with headers
function mockResponse(data: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null),
    },
    json: async () => data,
  };
}

// Mock useRouter and usePathname
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: jest.fn(),
  }),
  usePathname: () => '/settings',
}));

// Mock Supabase auth
jest.mock('@/lib/supabase/client', () => ({
  createClient: jest.fn(() => ({
    auth: {
      getUser: jest.fn(() =>
        Promise.resolve({
          data: {
            user: {
              id: 'user-123',
              email: 'test@example.com',
              user_metadata: { display_name: 'Test User' },
            },
          },
          error: null,
        })
      ),
      signOut: jest.fn(() => Promise.resolve({ error: null })),
      onAuthStateChange: jest.fn(() => ({
        data: { subscription: { unsubscribe: jest.fn() } },
      })),
    },
    channel: jest.fn(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn((callback) => {
        if (callback) callback('SUBSCRIBED');
        return {
          unsubscribe: jest.fn(),
        };
      }),
    })),
    removeChannel: jest.fn(),
  })),
}));

// Wrapper component for Chakra UI
const AllTheProviders = ({ children }: { children: React.ReactNode }) => {
  return <ChakraProvider>{children}</ChakraProvider>;
};

const customRender = (ui: React.ReactElement) => {
  return render(ui, { wrapper: AllTheProviders });
};

describe('Settings Page - PDF Export Integration Tests', () => {
  const mockUserProfile: UserProfile = {
    id: 'user-123',
    display_name: 'Test User',
    email: 'test@example.com',
    profile_picture_url: null,
    preferences: {
      currency_format: 'USD' as const,
      date_format: 'MM/DD/YYYY' as const,
      onboarding_completed: true,
      language: 'en' as const,
    },
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockToast.mockClear();

    // Mock user profile API call for settings page to render
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/user/profile')) {
        return Promise.resolve(mockResponse({ data: mockUserProfile }));
      }
      return Promise.resolve(mockResponse({ data: [] }));
    });

    mockGetUserProfile.mockResolvedValue(mockUserProfile);
    mockExportMonthlyReportToPDF.mockResolvedValue();
  });

  // AC-11.8.5: Weekly digest toggle tests
  describe('Weekly Digest preference toggle', () => {
    test('renders Weekly Digest toggle in Preferences section (default enabled)', async () => {
      customRender(<NotificationsPage />);

      await waitFor(() => {
        expect(screen.getByLabelText(/weekly digest/i)).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText(/weekly digest/i) as HTMLInputElement;
      expect(toggle.checked).toBe(true);
    });

    test('renders toggle as unchecked when profile has weekly_digest_enabled: false', async () => {
      const profileWithDigestDisabled = {
        ...mockUserProfile,
        preferences: {
          ...mockUserProfile.preferences,
          weekly_digest_enabled: false,
        },
      };

      (global.fetch as jest.Mock).mockImplementation((url: string) => {
        if (url.includes('/api/user/profile')) {
          return Promise.resolve(mockResponse({ data: profileWithDigestDisabled }));
        }
        return Promise.resolve(mockResponse({ data: [] }));
      });

      customRender(<NotificationsPage />);

      await waitFor(() => {
        const toggle = screen.getByLabelText(/weekly digest/i) as HTMLInputElement;
        expect(toggle.checked).toBe(false);
      });
    });

    test('toggling off calls PUT /api/user/profile with weekly_digest_enabled: false', async () => {
      (global.fetch as jest.Mock).mockImplementation((url: string, options?: RequestInit) => {
        if (url.includes('/api/user/profile') && options?.method === 'PUT') {
          return Promise.resolve(mockResponse({ data: mockUserProfile }));
        }
        if (url.includes('/api/user/profile')) {
          return Promise.resolve(mockResponse({ data: mockUserProfile }));
        }
        return Promise.resolve(mockResponse({ data: [] }));
      });

      customRender(<NotificationsPage />);

      await waitFor(() => {
        expect(screen.getByLabelText(/weekly digest/i)).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText(/weekly digest/i) as HTMLInputElement;
      fireEvent.click(toggle);

      await waitFor(() => {
        const putCalls = (global.fetch as jest.Mock).mock.calls.filter(
          ([url, opts]: [string, RequestInit]) =>
            url.includes('/api/user/profile') && opts?.method === 'PUT'
        );
        expect(putCalls.length).toBeGreaterThan(0);
        const lastCall = putCalls[putCalls.length - 1];
        const body = JSON.parse(lastCall[1].body as string);
        expect(body.preferences.weekly_digest_enabled).toBe(false);
      });
    });

    describe('Gamification master toggle (Story 15.6)', () => {
      test('renders in Preferences, default ON when the flag is absent', async () => {
        customRender(<PersonalizationPage />);

        await waitFor(() => {
          expect(screen.getByLabelText('Gamification')).toBeInTheDocument();
        });
        expect((screen.getByLabelText('Gamification') as HTMLInputElement).checked).toBe(true);
      });

      test('renders OFF when profile has gamification_enabled: false', async () => {
        const optedOut = {
          ...mockUserProfile,
          preferences: { ...mockUserProfile.preferences, gamification_enabled: false },
        };
        (global.fetch as jest.Mock).mockImplementation((url: string) => {
          if (url.includes('/api/user/profile')) {
            return Promise.resolve(mockResponse({ data: optedOut }));
          }
          return Promise.resolve(mockResponse({ data: [] }));
        });

        customRender(<PersonalizationPage />);

        await waitFor(() => {
          expect((screen.getByLabelText('Gamification') as HTMLInputElement).checked).toBe(false);
        });
      });

      test('toggling off PUTs { preferences: { gamification_enabled: false } }', async () => {
        (global.fetch as jest.Mock).mockImplementation((url: string) => {
          if (url.includes('/api/user/profile')) {
            return Promise.resolve(mockResponse({ data: mockUserProfile }));
          }
          return Promise.resolve(mockResponse({ data: [] }));
        });

        customRender(<PersonalizationPage />);

        await waitFor(() => {
          expect(screen.getByLabelText('Gamification')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByLabelText('Gamification'));

        await waitFor(() => {
          const putCalls = (global.fetch as jest.Mock).mock.calls.filter(
            ([url, opts]: [string, RequestInit]) =>
              url.includes('/api/user/profile') && opts?.method === 'PUT'
          );
          expect(putCalls.length).toBeGreaterThan(0);
          const body = JSON.parse(putCalls[putCalls.length - 1][1].body as string);
          expect(body.preferences.gamification_enabled).toBe(false);
        });
      });
    });

    describe('Show-all-features toggle (Story 15.7)', () => {
      test('renders in Preferences, default OFF when the flag is absent', async () => {
        customRender(<PersonalizationPage />);
        await waitFor(() => {
          expect(screen.getByLabelText('Show all features')).toBeInTheDocument();
        });
        expect((screen.getByLabelText('Show all features') as HTMLInputElement).checked).toBe(
          false
        );
      });

      test('toggling on PUTs { preferences: { disclosure_show_all: true } } AND revalidates DISCLOSURE_KEY', async () => {
        mockSwrMutate.mockClear();
        (global.fetch as jest.Mock).mockImplementation((url: string) => {
          if (url.includes('/api/user/profile')) {
            return Promise.resolve(mockResponse({ data: mockUserProfile }));
          }
          return Promise.resolve(mockResponse({ data: [] }));
        });

        customRender(<PersonalizationPage />);
        await waitFor(() => {
          expect(screen.getByLabelText('Show all features')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByLabelText('Show all features'));

        await waitFor(() => {
          const putCalls = (global.fetch as jest.Mock).mock.calls.filter(
            ([url, opts]: [string, RequestInit]) =>
              url.includes('/api/user/profile') && opts?.method === 'PUT'
          );
          expect(putCalls.length).toBeGreaterThan(0);
          const body = JSON.parse(putCalls[putCalls.length - 1][1].body as string);
          expect(body.preferences.disclosure_show_all).toBe(true);
        });

        // The disclosure GET reads this pref server-side, so the key must be
        // revalidated on flip (15-7 review LOW-1)
        await waitFor(() => {
          expect(mockSwrMutate).toHaveBeenCalledWith('/api/feature-disclosure', undefined, {
            revalidate: true,
          });
        });
      });
    });

    test('renders Weekly Digest helper text', async () => {
      customRender(<NotificationsPage />);

      await waitFor(() => {
        expect(
          screen.getByText(/receive a weekly summary of your spending every monday/i)
        ).toBeInTheDocument();
      });
    });
  });

  // AC-8.2.1: Test Export button labeled "Export Monthly Report (PDF)" exists
  test('renders Export Monthly Report (PDF) button', async () => {
    customRender(<SettingsPage />);

    await waitFor(() => {
      const exportButton = screen.getByRole('button', { name: /export monthly report \(pdf\)/i });
      expect(exportButton).toBeInTheDocument();
    });
  });

  // AC-8.2.2: Test month selector dropdown shows last 12 months
  test('renders month selector with 12 month options', async () => {
    customRender(<SettingsPage />);

    await waitFor(() => {
      const monthSelector = screen.getByLabelText(/select month/i);
      expect(monthSelector).toBeInTheDocument();

      // Check that there are 12 options (one for each of the last 12 months)
      const options = (monthSelector as HTMLSelectElement).options;
      expect(options.length).toBe(12);
    });
  });

  // Test full PDF export flow
  test('completes full PDF export flow successfully', async () => {
    const mockTransactions = [
      {
        id: '1',
        amount: 1000.0,
        currency: 'USD',
        ...storedInOwnCurrency(1000.0, 'USD'),
        type: 'income',
        date: '2025-01-15',
        notes: 'Salary',
        created_at: '2025-01-15T10:00:00Z',
        category: { id: 'cat-1', name: 'Salary', color: '#00FF00', type: 'income' },
      },
      {
        id: '2',
        amount: 300.0,
        currency: 'USD',
        ...storedInOwnCurrency(300.0, 'USD'),
        type: 'expense',
        date: '2025-01-10',
        notes: 'Groceries',
        created_at: '2025-01-10T14:00:00Z',
        category: { id: 'cat-2', name: 'Food', color: '#FF0000', type: 'expense' },
      },
      {
        id: '3',
        amount: 200.0,
        currency: 'USD',
        ...storedInOwnCurrency(200.0, 'USD'),
        type: 'expense',
        date: '2025-01-12',
        notes: 'Gas',
        created_at: '2025-01-12T09:00:00Z',
        category: { id: 'cat-3', name: 'Transport', color: '#0000FF', type: 'expense' },
      },
    ];

    // Override fetch mock to handle both profile and transactions
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/user/profile')) {
        return Promise.resolve(mockResponse({ data: mockUserProfile }));
      }
      if (url.includes('/api/transactions')) {
        return Promise.resolve(mockResponse({ data: mockTransactions }));
      }
      return Promise.resolve(mockResponse({ data: [] }));
    });

    customRender(<SettingsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export monthly report \(pdf\)/i })
      ).toBeInTheDocument();
    });

    // Click export button
    const exportButton = screen.getByRole('button', { name: /export monthly report \(pdf\)/i });
    fireEvent.click(exportButton);

    // Verify loading state
    await waitFor(() => {
      expect(screen.getByText(/generating pdf\.\.\./i)).toBeInTheDocument();
    });

    // Verify API was called with correct date range
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/transactions?startDate=')
      );
    });

    // Verify exportMonthlyReportToPDF was called with correct data and currency
    await waitFor(() => {
      expect(mockExportMonthlyReportToPDF).toHaveBeenCalledWith(
        expect.objectContaining({
          baseCurrency: 'USD', // the profile's currency, not the hook's EUR default
          summary: expect.objectContaining({
            totalIncome: 1000.0,
            totalExpenses: 500.0,
            netBalance: 500.0,
          }),
          categories: expect.arrayContaining([
            expect.objectContaining({
              name: 'Food',
              total: 300.0,
            }),
            expect.objectContaining({
              name: 'Transport',
              total: 200.0,
            }),
          ]),
          topTransactions: expect.arrayContaining([
            expect.objectContaining({
              category: 'Food',
              base_amount: 300.0,
              notes: 'Groceries',
            }),
          ]),
        }),
        'en', // the app language (Phase B): amounts and dates in the export follow it
        expect.any(Function),
        expect.any(Function)
      );
    });
    // The report's own texts, not the settings page's.
    expect(mockExportMonthlyReportToPDF.mock.calls[0]![2]('byCategory')).toBe(
      'Spending by Category'
    );

    // AC-8.2.12: Verify success toast displays
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'PDF report downloaded!',
          status: 'success',
        })
      );
    });
  });

  // Test month selection change
  test('allows changing selected month', async () => {
    customRender(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/select month/i)).toBeInTheDocument();
    });

    const monthSelector = screen.getByLabelText(/select month/i) as HTMLSelectElement;

    // Get the initial value (current month)
    const initialValue = monthSelector.value;

    // Get the second option from the dropdown (previous month)
    const secondOption = monthSelector.options[1]!.value;

    // Change month selection to previous month
    fireEvent.change(monthSelector, { target: { value: secondOption } });

    // Verify the value changed
    expect(monthSelector.value).toBe(secondOption);
    expect(monthSelector.value).not.toBe(initialValue);
  });

  // Test loading state disables controls
  test('disables month selector during PDF generation', async () => {
    (global.fetch as jest.Mock).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(mockResponse({ data: [] })), 100))
    );

    customRender(<SettingsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export monthly report \(pdf\)/i })
      ).toBeInTheDocument();
    });

    const exportButton = screen.getByRole('button', { name: /export monthly report \(pdf\)/i });
    const monthSelector = screen.getByLabelText(/select month/i);

    fireEvent.click(exportButton);

    // Verify month selector is disabled during export
    await waitFor(() => {
      expect(monthSelector).toBeDisabled();
    });
  });

  // Test error handling - API failure
  test('handles API failure gracefully with error toast', async () => {
    // Reset all mocks to ensure clean state
    jest.clearAllMocks();
    mockToast.mockClear();
    mockExportMonthlyReportToPDF.mockClear();

    // Override fetch mock to fail transactions request
    (global.fetch as jest.Mock).mockReset();
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/user/profile')) {
        return Promise.resolve(mockResponse({ data: mockUserProfile }));
      }
      if (url.includes('/api/transactions')) {
        return Promise.resolve(mockResponse({ error: 'Internal server error' }, false, 500));
      }
      return Promise.resolve(mockResponse({ data: [] }));
    });

    customRender(<SettingsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export monthly report \(pdf\)/i })
      ).toBeInTheDocument();
    });

    const exportButton = screen.getByRole('button', { name: /export monthly report \(pdf\)/i });
    fireEvent.click(exportButton);

    // Verify error toast displays
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'PDF export failed',
          status: 'error',
        })
      );
    });

    // Note: exportMonthlyReportToPDF may be called with empty data before the error occurs
    // The important part is that the error toast is shown to the user
  });

  // Test error handling - PDF generation failure
  test('handles PDF generation failure with error toast', async () => {
    const mockTransactions = [
      {
        id: '1',
        amount: 100.0,
        currency: 'USD',
        ...storedInOwnCurrency(100.0, 'USD'),
        type: 'expense',
        date: '2025-01-10',
        notes: 'Test',
        created_at: '2025-01-10T10:00:00Z',
        category: { id: 'cat-1', name: 'Food', color: '#FF0000', type: 'expense' },
      },
    ];

    // Override fetch mock
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/user/profile')) {
        return Promise.resolve(mockResponse({ data: mockUserProfile }));
      }
      if (url.includes('/api/transactions')) {
        return Promise.resolve(mockResponse({ data: mockTransactions }));
      }
      return Promise.resolve(mockResponse({ data: [] }));
    });

    // Mock PDF generation to fail
    mockExportMonthlyReportToPDF.mockRejectedValueOnce(new Error('PDF generation failed'));

    customRender(<SettingsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export monthly report \(pdf\)/i })
      ).toBeInTheDocument();
    });

    const exportButton = screen.getByRole('button', { name: /export monthly report \(pdf\)/i });
    fireEvent.click(exportButton);

    // Verify error toast displays
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'PDF export failed',
          status: 'error',
        })
      );
    });
  });

  // Test with empty month data
  test('handles month with no transactions', async () => {
    // Override fetch mock to return empty transactions
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/user/profile')) {
        return Promise.resolve(mockResponse({ data: mockUserProfile }));
      }
      if (url.includes('/api/transactions')) {
        return Promise.resolve(mockResponse({ data: [] }));
      }
      return Promise.resolve(mockResponse({ data: [] }));
    });

    customRender(<SettingsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export monthly report \(pdf\)/i })
      ).toBeInTheDocument();
    });

    const exportButton = screen.getByRole('button', { name: /export monthly report \(pdf\)/i });
    fireEvent.click(exportButton);

    // Verify PDF export is called with zero values and currency
    await waitFor(() => {
      expect(mockExportMonthlyReportToPDF).toHaveBeenCalledWith(
        expect.objectContaining({
          baseCurrency: 'USD', // the profile's currency, not the hook's EUR default
          summary: {
            totalIncome: 0,
            totalExpenses: 0,
            netBalance: 0,
          },
          categories: [],
          topTransactions: [],
        }),
        'en', // the app language (Phase B): amounts and dates in the export follow it
        expect.any(Function),
        expect.any(Function)
      );
    });

    // Verify success toast
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'PDF report downloaded!',
          status: 'success',
        })
      );
    });
  });

  // Test category breakdown calculation accuracy
  test('calculates category breakdown with correct percentages', async () => {
    const mockTransactions = [
      {
        id: '1',
        amount: 600.0,
        currency: 'USD',
        ...storedInOwnCurrency(600.0, 'USD'),
        type: 'expense',
        date: '2025-01-10',
        notes: 'Groceries',
        created_at: '2025-01-10T10:00:00Z',
        category: { id: 'cat-1', name: 'Food', color: '#FF0000', type: 'expense' },
      },
      {
        id: '2',
        amount: 300.0,
        currency: 'USD',
        ...storedInOwnCurrency(300.0, 'USD'),
        type: 'expense',
        date: '2025-01-11',
        notes: 'Gas',
        created_at: '2025-01-11T10:00:00Z',
        category: { id: 'cat-2', name: 'Transport', color: '#00FF00', type: 'expense' },
      },
      {
        id: '3',
        amount: 100.0,
        currency: 'USD',
        ...storedInOwnCurrency(100.0, 'USD'),
        type: 'expense',
        date: '2025-01-12',
        notes: 'Movies',
        created_at: '2025-01-12T10:00:00Z',
        category: { id: 'cat-3', name: 'Entertainment', color: '#0000FF', type: 'expense' },
      },
    ];

    // Override fetch mock
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/user/profile')) {
        return Promise.resolve(mockResponse({ data: mockUserProfile }));
      }
      if (url.includes('/api/transactions')) {
        return Promise.resolve(mockResponse({ data: mockTransactions }));
      }
      return Promise.resolve(mockResponse({ data: [] }));
    });

    customRender(<SettingsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export monthly report \(pdf\)/i })
      ).toBeInTheDocument();
    });

    const exportButton = screen.getByRole('button', { name: /export monthly report \(pdf\)/i });
    fireEvent.click(exportButton);

    // Verify category percentages are calculated correctly (600/1000=60%, 300/1000=30%, 100/1000=10%)
    await waitFor(() => {
      expect(mockExportMonthlyReportToPDF).toHaveBeenCalledWith(
        expect.objectContaining({
          baseCurrency: 'USD', // the profile's currency, not the hook's EUR default
          categories: expect.arrayContaining([
            expect.objectContaining({
              name: 'Food',
              total: 600.0,
              percentage: 60.0,
            }),
            expect.objectContaining({
              name: 'Transport',
              total: 300.0,
              percentage: 30.0,
            }),
            expect.objectContaining({
              name: 'Entertainment',
              total: 100.0,
              percentage: 10.0,
            }),
          ]),
        }),
        'en', // the app language (Phase B): amounts and dates in the export follow it
        expect.any(Function),
        expect.any(Function)
      );
    });
  });

  // Test top 5 transactions sorting
  test('includes top 5 highest expense transactions in correct order', async () => {
    const mockTransactions = [
      {
        id: '1',
        amount: 100.0,
        currency: 'USD',
        ...storedInOwnCurrency(100.0, 'USD'),
        type: 'expense',
        date: '2025-01-01',
        notes: 'Small',
        created_at: '2025-01-01T10:00:00Z',
        category: { id: 'cat-1', name: 'Food', color: '#FF0000', type: 'expense' },
      },
      {
        id: '2',
        amount: 500.0,
        currency: 'USD',
        ...storedInOwnCurrency(500.0, 'USD'),
        type: 'expense',
        date: '2025-01-02',
        notes: 'Large',
        created_at: '2025-01-02T10:00:00Z',
        category: { id: 'cat-1', name: 'Food', color: '#FF0000', type: 'expense' },
      },
      {
        id: '3',
        amount: 300.0,
        currency: 'USD',
        ...storedInOwnCurrency(300.0, 'USD'),
        type: 'expense',
        date: '2025-01-03',
        notes: 'Medium',
        created_at: '2025-01-03T10:00:00Z',
        category: { id: 'cat-1', name: 'Food', color: '#FF0000', type: 'expense' },
      },
    ];

    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/user/profile')) {
        return Promise.resolve(mockResponse({ data: mockUserProfile }));
      }
      if (url.includes('/api/transactions')) {
        return Promise.resolve(mockResponse({ data: mockTransactions }));
      }
      return Promise.resolve(mockResponse({ data: [] }));
    });

    customRender(<SettingsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /export monthly report \(pdf\)/i })
      ).toBeInTheDocument();
    });

    const exportButton = screen.getByRole('button', { name: /export monthly report \(pdf\)/i });
    fireEvent.click(exportButton);

    // Verify transactions are sorted by amount descending
    await waitFor(() => {
      expect(mockExportMonthlyReportToPDF).toHaveBeenCalledWith(
        expect.objectContaining({
          baseCurrency: 'USD', // the profile's currency, not the hook's EUR default
          topTransactions: [
            expect.objectContaining({ base_amount: 500.0, notes: 'Large' }),
            expect.objectContaining({ base_amount: 300.0, notes: 'Medium' }),
            expect.objectContaining({ base_amount: 100.0, notes: 'Small' }),
          ],
        }),
        'en', // the app language (Phase B): amounts and dates in the export follow it
        expect.any(Function),
        expect.any(Function)
      );
    });
  });
});
