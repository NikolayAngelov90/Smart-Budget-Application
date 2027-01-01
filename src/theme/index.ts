import { extendTheme, type ThemeConfig } from '@chakra-ui/react';
import { colors } from './colors';

// ============================================================================
// QUIET LEDGER — Chakra theme (frontend redesign)
// ----------------------------------------------------------------------------
// One coherent design system, expressed as theme tokens + component variants so
// it cascades across every screen. Semantic tokens carry a full dark-mode set,
// so the system is dark-ready even though light ships as the default.
// ============================================================================

const config: ThemeConfig = {
  initialColorMode: 'light',
  useSystemColorMode: false,
};

// Font stacks. Space Grotesk leads for display/amounts; Onest is the Cyrillic-
// capable fallback (so Bulgarian headings degrade gracefully) and the body face.
const SANS = `var(--font-onest), -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif`;
const DISPLAY = `var(--font-space-grotesk), var(--font-onest), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

/** A touch screen: a coarse pointer. Targets there are at least 44 x 44 px (17-2). */
const TOUCH = '@media (pointer: coarse)';
const TOUCH_TARGET = { h: '44px', minW: '44px' };

const theme = extendTheme({
  config,

  colors,

  // ── Semantic tokens: single source of truth for surfaces, ink & lines. ────
  // Every value has a `_dark` counterpart, so the whole app is dark-ready.
  semanticTokens: {
    colors: {
      canvas: { default: 'canvas', _dark: 'paper.900' },
      surface: { default: 'paper.0', _dark: 'paper.850' },
      'surface.raised': { default: 'paper.0', _dark: 'paper.800' },
      'surface.sunken': { default: 'paper.100', _dark: 'paper.900' },
      'surface.hover': { default: 'paper.50', _dark: 'paper.800' },

      fg: { default: 'ink', _dark: 'paper.50' },
      'fg.muted': { default: 'paper.600', _dark: 'paper.400' },
      // Darkened from paper.500 so small "subtle" text (hero date, inactive
      // nav labels) clears WCAG AA 4.5:1 on the warm canvas (~5:1).
      'fg.subtle': { default: '#6E6A60', _dark: 'paper.400' },
      // Dark mode flips `accent` to the LIGHT evergreen.300, so white text on it
      // is only ~2.5:1 — the ink shade is what reads there.
      'fg.onAccent': { default: 'white', _dark: 'paper.900' },

      border: { default: 'paper.200', _dark: 'paper.800' },
      'border.strong': { default: 'paper.300', _dark: 'paper.700' },
      // Ring around a USER-CHOSEN colour (category swatches). It must separate
      // the swatch from the surface whichever colour the user picked, so it
      // inverts: dark ink over light surfaces, light over dark. A fixed
      // `border` value vanished for dark swatches on the dark card.
      'border.onColor': { default: 'rgba(26,28,26,0.25)', _dark: 'rgba(246,245,242,0.32)' },

      accent: { default: 'evergreen.500', _dark: 'evergreen.300' },
      'accent.emphasis': { default: 'evergreen.600', _dark: 'evergreen.400' },
      'accent.subtle': { default: 'evergreen.50', _dark: 'rgba(11,94,74,0.22)' },

      // Finance semantics.
      income: { default: 'evergreen.500', _dark: 'evergreen.300' },
      'income.subtle': { default: 'evergreen.50', _dark: 'rgba(11,94,74,0.22)' },
      // clay.600 (not .500) so expense amount TEXT at body sizes clears AA 4.5:1
      // on white (~5.4:1); clay.500 was ~4.3:1. Affects transaction rows + the
      // dashboard "Out" figure.
      expense: { default: 'clay.600', _dark: 'clay.300' },
      'expense.subtle': { default: 'clay.50', _dark: 'rgba(196,89,58,0.20)' },
      // Destructive text — red.600 is only ~3.2:1 on the dark canvas.
      'danger.fg': { default: 'red.600', _dark: 'red.300' },
      'danger.subtle': { default: 'red.50', _dark: 'rgba(229,62,62,0.18)' },
      // amber.700 (not .600): amber.600 on amber.50 is only 3.85:1, which fails
      // AA for the small uppercase labels that use this pair (insight priority
      // badges). amber.700 gives ~5.7:1.
      'warning.fg': { default: 'amber.700', _dark: 'amber.300' },
      'warning.subtle': { default: 'amber.50', _dark: 'rgba(201,134,42,0.18)' },

      // Translucent chrome for the blurred header / bottom nav (Story 16.5).
      // These were hardcoded rgba WHITE / light-paper, so in dark mode the bars
      // stayed bright while their text turned light — invisible. rgba can't be
      // expressed with the paper ramp, hence dedicated tokens.
      'surface.veil': { default: 'rgba(246,245,242,0.82)', _dark: 'rgba(27,26,22,0.82)' },
      'surface.veilStrong': { default: 'rgba(255,255,255,0.85)', _dark: 'rgba(27,26,22,0.9)' },

      // Achievement "unlocked" highlight — was a fixed yellow.50 card that made
      // light text unreadable in dark mode.
      'achievement.surface': { default: 'yellow.50', _dark: 'rgba(214,158,46,0.16)' },

      // Spending-heatmap intensity ramp (Story 16.5). Tokens, not hex, so the
      // scale inverts for dark mode — the old constants were still the
      // PRE-REDESIGN Trust Blue (#2b6cb0) and were invisible on a dark canvas.
      // The dark ramp must CLIMB monotonically: an earlier version put heat.0 on
      // paper.800 and heat.1 on evergreen.900, which are 1.06:1 apart — "no
      // spending" and "low spending" rendered as the same black square.
      'heat.0': { default: 'paper.100', _dark: 'paper.850' },
      'heat.1': { default: 'evergreen.100', _dark: 'evergreen.800' },
      'heat.2': { default: 'evergreen.200', _dark: 'evergreen.600' },
      'heat.3': { default: 'evergreen.400', _dark: 'evergreen.400' },
      'heat.4': { default: 'evergreen.600', _dark: 'evergreen.200' },
    },
  },

  fonts: {
    heading: DISPLAY,
    body: SANS,
    mono: `"Space Grotesk", ui-monospace, SFMono-Regular, Menlo, monospace`,
  },

  // Type scale — deliberate steps, not a wall of bold.
  fontSizes: {
    '2xs': '0.6875rem', // 11px — metadata / eyebrow
    xs: '0.75rem', // 12px
    sm: '0.8125rem', // 13px
    md: '0.9375rem', // 15px — base body
    lg: '1.0625rem', // 17px
    xl: '1.25rem', // 20px — section title
    '2xl': '1.5rem', // 24px
    '3xl': '1.875rem', // 30px
    '4xl': '2.375rem', // 38px
    '5xl': '3rem', // 48px — hero amount (mobile)
    '6xl': '3.75rem', // 60px — hero amount (desktop)
  },

  fontWeights: {
    normal: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  },

  letterSpacings: {
    tighter: '-0.03em',
    tight: '-0.02em',
    normal: '0',
    wide: '0.02em',
    wider: '0.08em', // eyebrow labels
  },

  radii: {
    // Considered, not "everything is a pill". Cards get a calm 16–20px.
    none: '0',
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '20px',
    '2xl': '26px',
    full: '9999px',
  },

  shadows: {
    // Soft, low, wide — depth without drama.
    xs: '0 1px 2px rgba(26,28,26,0.04)',
    sm: '0 1px 3px rgba(26,28,26,0.05), 0 1px 2px rgba(26,28,26,0.04)',
    md: '0 4px 16px -6px rgba(26,28,26,0.10), 0 2px 6px -3px rgba(26,28,26,0.06)',
    lg: '0 12px 32px -12px rgba(26,28,26,0.14), 0 4px 12px -6px rgba(26,28,26,0.08)',
    xl: '0 24px 56px -20px rgba(26,28,26,0.20)',
    accent: '0 8px 24px -8px rgba(11,94,74,0.45)',
    focus: '0 0 0 3px rgba(11,94,74,0.30)',
  },

  // ── Global styles ─────────────────────────────────────────────────────────
  styles: {
    global: {
      'html, body': {
        bg: 'canvas',
        color: 'fg',
      },
      body: {
        fontFamily: 'body',
        fontSize: 'md',
        lineHeight: 1.55,
        WebkitFontSmoothing: 'antialiased',
        textRendering: 'optimizeLegibility',
      },
      // Financial figures: tabular, lining, so columns of money align.
      '.tnum': {
        fontFeatureSettings: '"tnum" 1, "lnum" 1',
        fontVariantNumeric: 'tabular-nums lining-nums',
      },
      '::selection': {
        background: 'rgba(11,94,74,0.18)',
      },
      // Toasts at the bottom of a phone (17-6, the achievement toasts) sit above the bottom
      // navigation: its 56 px bar, the raised add button above it, a small gap, and the iPhone's
      // home indicator. Once, on the whole bottom area: per toast it would space a stack apart.
      '@media (max-width: 47.99em)': {
        '#chakra-toast-manager-bottom': {
          paddingBottom: 'calc(88px + env(safe-area-inset-bottom, 0px)) !important',
        },
      },
      // Quiet, consistent scrollbars.
      '*::-webkit-scrollbar': { width: '10px', height: '10px' },
      '*::-webkit-scrollbar-thumb': {
        background: 'rgba(26,28,26,0.16)',
        borderRadius: '9999px',
        border: '2px solid transparent',
        backgroundClip: 'padding-box',
      },
    },
  },

  // ── Component variants ────────────────────────────────────────────────────
  components: {
    Heading: {
      baseStyle: {
        fontFamily: 'heading',
        fontWeight: 600,
        letterSpacing: 'tight',
        color: 'fg',
      },
    },

    Text: {
      baseStyle: { color: 'fg' },
    },

    // The reusable surface. `<Card>` (Chakra multipart) — we set part styles.
    Card: {
      baseStyle: {
        container: {
          bg: 'surface',
          borderRadius: 'xl',
          borderWidth: '1px',
          borderColor: 'border',
          boxShadow: 'sm',
        },
      },
      variants: {
        // The default look used across the app.
        elevated: {
          container: { boxShadow: 'md', borderColor: 'transparent' },
        },
        outline: {
          container: { boxShadow: 'none', borderColor: 'border' },
        },
        // Quietly tinted panel for AI / highlighted content.
        accent: {
          container: {
            bg: 'accent.subtle',
            borderColor: 'transparent',
            boxShadow: 'none',
          },
        },
      },
      defaultProps: { variant: 'outline' },
    },

    Button: {
      baseStyle: {
        fontFamily: 'body',
        fontWeight: 600,
        borderRadius: 'lg',
        letterSpacing: '-0.01em',
        _focusVisible: { boxShadow: 'focus' },
      },
      sizes: {
        lg: { h: '52px', minW: '52px', fontSize: 'md', px: 6 },
        md: { h: '44px', minW: '44px', fontSize: 'md', px: 5 },
        // Smaller where a mouse points; 44 px on a touch screen (17-2: touch targets).
        sm: { h: '38px', minW: '38px', fontSize: 'sm', px: 4, [TOUCH]: TOUCH_TARGET },
        xs: { [TOUCH]: TOUCH_TARGET },
      },
      variants: {
        // Primary evergreen action.
        solid: (props: { colorScheme?: string }) => {
          if (
            props.colorScheme &&
            props.colorScheme !== 'gray' &&
            props.colorScheme !== 'brand' &&
            props.colorScheme !== 'trustBlue'
          ) {
            // Red, green, orange and the rest (destructive actions, the type choice): Chakra
            // puts white text on the 500 shade, 3.3 to 4.3:1 (17-2's gate, the category
            // modal's "Разход"). The 600 shade clears 4.5:1 with white for every one of them
            // (red 5.47, green 4.54, orange 4.57, blue 5.42, teal 5.03, purple 6.42, pink
            // 5.52). Cyan and yellow keep Chakra's dark text; dark mode keeps Chakra's.
            const c = props.colorScheme;
            if (c === 'cyan' || c === 'yellow') return {};
            return {
              bg: `${c}.600`,
              color: 'white',
              _hover: { bg: `${c}.700`, _disabled: { bg: `${c}.600` } },
              _active: { bg: `${c}.800` },
              _dark: {
                bg: `${c}.200`,
                color: 'gray.800',
                _hover: { bg: `${c}.300`, _disabled: { bg: `${c}.200` } },
                _active: { bg: `${c}.400` },
              },
            };
          }
          return {
            bg: 'accent',
            color: 'fg.onAccent',
            _hover: { bg: 'accent.emphasis', _disabled: { bg: 'accent' } },
            _active: { bg: 'accent.emphasis' },
          };
        },
        outline: {
          borderColor: 'border.strong',
          color: 'fg',
          _hover: { bg: 'surface.hover' },
        },
        ghost: {
          color: 'fg.muted',
          _hover: { bg: 'surface.hover', color: 'fg' },
        },
        // Soft evergreen fill — secondary emphasis.
        soft: {
          bg: 'accent.subtle',
          color: 'accent.emphasis',
          _hover: { bg: 'accent.subtle' },
          _active: { bg: 'accent.subtle' },
        },
      },
      defaultProps: { colorScheme: 'brand' },
    },

    Input: {
      defaultProps: { focusBorderColor: 'accent' },
      sizes: {
        // The element (an icon inside the field) follows the field, or it sits off-centre.
        md: {
          field: { [TOUCH]: { h: '44px' } },
          addon: { [TOUCH]: { h: '44px' } },
          element: { [TOUCH]: { h: '44px' } },
        },
        sm: {
          field: { [TOUCH]: { h: '44px' } },
          addon: { [TOUCH]: { h: '44px' } },
          element: { [TOUCH]: { h: '44px' } },
        },
      },
    },
    Textarea: {
      defaultProps: { focusBorderColor: 'accent' },
    },
    Select: {
      defaultProps: { focusBorderColor: 'accent' },
      sizes: {
        md: { field: { [TOUCH]: { h: '44px' } } },
        sm: { field: { [TOUCH]: { h: '44px' } } },
      },
    },
    NumberInput: {
      sizes: {
        md: { field: { [TOUCH]: { h: '44px' } } },
        sm: { field: { [TOUCH]: { h: '44px' } } },
      },
    },
    Tabs: {
      baseStyle: { tab: { [TOUCH]: { minH: '44px' } } },
    },
    // A tag's remove button: 20 px by default, 44 px on a touch screen (the tag grows with it).
    Tag: {
      baseStyle: { closeButton: { [TOUCH]: { boxSize: '44px', me: '-8px' } } },
    },
    // A modal's or a drawer's close (x): 32 px by default.
    CloseButton: {
      baseStyle: { [TOUCH]: { minW: '44px', minH: '44px' } },
    },
    // The label is what a finger taps (the box itself is 16 px): 44 px tall on touch.
    Checkbox: {
      baseStyle: { container: { [TOUCH]: { minH: '44px' } } },
    },
    Radio: {
      baseStyle: { container: { [TOUCH]: { minH: '44px' } } },
    },
    Menu: {
      baseStyle: { item: { [TOUCH]: { minH: '44px' } } },
    },
    Switch: {
      baseStyle: {
        container: {
          [TOUCH]: {
            minH: '44px',
            minW: '44px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          },
        },
      },
    },

    Link: {
      baseStyle: {
        color: 'accent',
        _hover: { textDecoration: 'none', color: 'accent.emphasis' },
      },
    },

    Divider: {
      baseStyle: { borderColor: 'border', opacity: 1 },
    },

    Tooltip: {
      baseStyle: {
        bg: 'ink',
        color: 'white',
        borderRadius: 'md',
        px: 3,
        py: 2,
        fontSize: 'sm',
        boxShadow: 'lg',
      },
    },
  },
});

export default theme;
