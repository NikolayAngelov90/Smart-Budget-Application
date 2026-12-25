/**
 * useAchievementToast — Story 15.6 gating regression
 *
 * The toast callback is the single celebration point for BOTH call sites
 * (TransactionEntryModal + BudgetScoreRing). Opted-out users must get NO
 * achievement toasts; enabled users keep the existing behavior.
 */

import { renderHook } from '@testing-library/react';
import { useToast } from '@chakra-ui/react';
import { useAchievementToast } from '@/lib/hooks/useAchievementToast';
import { useGamification } from '@/lib/hooks/useGamification';

const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => ({
  ...jest.requireActual('@chakra-ui/react'),
  useToast: jest.fn(() => mockToast),
}));

jest.mock('@/lib/hooks/useGamification', () => ({
  useGamification: jest.fn(() => ({ enabled: true, isLoading: false })),
}));

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

const mockUseGamification = useGamification as jest.MockedFunction<typeof useGamification>;

describe('useAchievementToast — gamification gate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useToast as jest.Mock).mockReturnValue(mockToast);
  });

  it('fires a toast per key when gamification is enabled', () => {
    mockUseGamification.mockReturnValue({ enabled: true, isLoading: false });
    const { result } = renderHook(() => useAchievementToast());
    result.current(['week_streak', 'first_transaction'] as never);
    expect(mockToast).toHaveBeenCalledTimes(2);
  });

  it('no-ops entirely when gamification is opted out (Story 15.6)', () => {
    mockUseGamification.mockReturnValue({ enabled: false, isLoading: false });
    const { result } = renderHook(() => useAchievementToast());
    result.current(['week_streak', 'first_transaction'] as never);
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('still no-ops on empty/undefined keys when enabled (pre-existing contract)', () => {
    mockUseGamification.mockReturnValue({ enabled: true, isLoading: false });
    const { result } = renderHook(() => useAchievementToast());
    result.current(undefined);
    result.current([] as never);
    expect(mockToast).not.toHaveBeenCalled();
  });

  describe('placement (17-6: on a phone the toasts covered the title and „Задай бюджет“)', () => {
    const setPhone = (phone: boolean) => {
      window.matchMedia = jest.fn((query: string) => ({
        matches: phone && query.includes('max-width'),
        media: query,
      })) as never;
    };

    it.each([
      ['a phone', true, 'bottom'],
      ['a wider screen', false, 'top-right'],
    ])('on %s: %s', (_what, phone, position) => {
      setPhone(phone);
      mockUseGamification.mockReturnValue({ enabled: true, isLoading: false });
      const { result } = renderHook(() => useAchievementToast());
      // One key (a single toast) and four (the batch): both placed the same way.
      result.current(['week_streak'] as never);
      result.current(['a', 'b', 'c', 'd'] as never);
      expect(mockToast).toHaveBeenCalledTimes(2);
      for (const [options] of mockToast.mock.calls) {
        expect(options.position).toBe(position);
        // No per-toast margin: a stack of three would be spaced 88 px apart (the theme lifts
        // the bottom toast area once).
        expect(options.containerStyle).toBeUndefined();
      }
    });
  });

  it('the theme lifts the bottom toast area above the navigation bar, on a phone only', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const theme = require('@/theme').default as { styles: { global: Record<string, unknown> } };
    const phone = theme.styles.global['@media (max-width: 47.99em)'] as Record<
      string,
      { paddingBottom: string }
    >;
    expect(phone['#chakra-toast-manager-bottom']!.paddingBottom).toMatch(
      /88px.*safe-area-inset-bottom/
    );
  });
});
