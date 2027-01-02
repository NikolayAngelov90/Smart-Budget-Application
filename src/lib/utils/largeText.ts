/**
 * The home page with enlarged text (Niki, 2027-01-02: usable up to 200 %).
 *
 * The page is a size container, and its parts move to their own lines when it is narrow in `rem`,
 * which grows with the text. At normal text no phone from 320 px up is that narrow, so nothing
 * changes there. A browser with no container queries (iOS before 16) keeps today's layout.
 */
export const PAGE_CONTAINER = { containerType: 'inline-size', containerName: 'page' } as const;

/** 320 px is 18 rem wide at normal text; 360 px is 16 rem at 125 % and 9 rem at 200 %. */
export const NARROW_PAGE = '@container page (max-width: 17.5rem)';

/** 360 px from 175 %: two amounts side by side no longer fit. */
export const TINY_PAGE = '@container page (max-width: 11rem)';

/** Too narrow for two columns. At normal text a desktop page (from 992 px) has at least 43 rem. */
export const ONE_COLUMN_PAGE = '@container page (max-width: 40rem)';

/** Where `fitAcross` may be used; elsewhere the plain font size stays. */
export const FITS_ACROSS = '@supports (width: 1cqi)';

/** Width of an amount in the heading font at 700 (`tighter`), in em: measured per character. */
const amountEm = (amount: string): number =>
  [...amount].reduce(
    (em, c) => em + (/\d/.test(c) ? 0.57 : /[\s.,]/.test(c) ? 0.25 : c === '-' ? 0.4 : 0.65),
    0
  );

/** The body font at 600 is this much wider. */
export const BODY_FONT = 1.2;

/**
 * The font size of an amount, which cannot wrap: `size`, or the largest that fits across the
 * nearest size container.
 */
export function fitAcross(amount: string, size: string, font = 1): string {
  return `min(${size}, calc(100cqi / ${(amountEm(amount) * font).toFixed(2)}))`;
}
