/**
 * The home page and the header with enlarged text (Niki, 2027-01-02: usable up to 200 %).
 *
 * Each is a size container, and its parts move to their own lines when the text is enlarged. A
 * browser with no container queries (iOS before 16) does not rearrange anything.
 */
export const PAGE_CONTAINER = { containerType: 'inline-size', containerName: 'page' } as const;
export const HEADER_CONTAINER = { containerType: 'inline-size', containerName: 'header' } as const;

/**
 * True when the page is narrower in `rem` than it can be at normal text, where a width of `px` is
 * px / 16 rem. Several steps, so a wide phone with enlarged text is told from a small phone
 * without. Below the first step any width counts.
 */
function enlarged(steps: number[]): string {
  const tests = steps.map((px, i) => {
    const below = `(max-width: ${px / 16 - 0.1}rem)`;
    return i === 0 ? below : `((min-width: ${px}px) and ${below})`;
  });
  return `@container page ${tests.join(' or ')}`;
}

/** The page is 288 px wide on a 320 px phone and 328 px on a 360 px one. */
export const NARROW_PAGE = enlarged([288, 308, 328]);

/** The same on any screen: for a row that a long name or amount can fill. */
export const ENLARGED_PAGE = enlarged([288, 308, 328, 400, 480, 560, 640, 720, 800, 900]);

/** 360 px from 175 %: two amounts side by side no longer fit. */
export const TINY_PAGE = '@container page (max-width: 11rem)';

/** Too narrow for two columns. At normal text a desktop page (from 992 px) has at least 43.7 rem. */
export const ONE_COLUMN_PAGE = '@container page (max-width: 43.5rem)';

/** At normal text the header's row is 28 rem wide from 480 px, where it also says whether all is
 *  synced. On a narrower phone nothing in it changes at normal text. */
export const NARROW_HEADER = '@container header (max-width: 27.9rem)';

/** Where `fitAcross` may be used; elsewhere the plain font size stays. */
export const FITS_ACROSS = '@supports (width: 1cqi)';

/** In em, per character, a little over what was measured. A zero is the widest digit. */
function characterEm(c: string): number {
  if (c === '0') return 0.63;
  if (/\d/.test(c)) return 0.57;
  if (/[\s.,/]/.test(c)) return 0.25;
  return /[-+~]/.test(c) ? 0.42 : 0.7;
}

/** The body font at 600 is this much wider than the heading font at 700. */
export const BODY_FONT = 1.2;

/** How wide a text in digits is, in em. */
function textEm(text: string, font: number): number {
  return [...text].reduce((sum, c) => sum + characterEm(c), 0) * font;
}

/**
 * The nearest size container leaves no useful room beside `amounts` (15 px at normal text). The
 * estimate is over the real width by 34 px or more: just above this limit, and a gap of 4 px, one
 * to three letters of a shortened name are seen.
 */
export function noRoomBeside(amounts: string, font = 1): string {
  return `@container (max-width: ${textEm(amounts, font).toFixed(1)}rem)`;
}

/**
 * The font size of an amount, which cannot wrap: `size`, or the largest that fits across the
 * nearest size container.
 */
export function fitAcross(amount: string, size: string, font = 1): string {
  return `min(${size}, calc(100cqi / ${textEm(amount, font).toFixed(2)}))`;
}
