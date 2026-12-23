/**
 * Readable text on a colour the person chose (17-2).
 *
 * WCAG 2.x contrast: relative luminance with the sRGB transfer function, and the ratio
 * (L1 + 0.05) / (L2 + 0.05). Small text needs 4.5:1 (success criterion 1.4.3).
 *
 * The category badge used a simplified brightness formula with a 0.5 cut-off, aiming for
 * 3:1 (the level for LARGE text): 7 of the 12 colours offered failed 4.5:1 with the text it
 * chose. Here the text is whichever of ink and white contrasts more; and a colour that
 * reaches 4.5:1 with neither (a mid grey, a bright red, both of which people have) gets its
 * background shaded, darker under white text or lighter under ink, only as far as needed.
 * Its hue stays, so the person still recognises their colour.
 */

export const INK = '#1A1C1A';
export const WHITE = '#FFFFFF';
export const MIN_TEXT_CONTRAST = 4.5;

type Rgb = [number, number, number];

function parse(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

const toHex = (rgb: Rgb) =>
  '#' +
  rgb
    .map((c) =>
      Math.round(Math.min(255, Math.max(0, c)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('');

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The WCAG contrast ratio of two colours, 1 to 21. NaN when either is not a hex colour. */
export function contrastRatio(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return NaN;
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The background and text colour for a badge in `color`, with at least 4.5:1 between them.
 * A value that is not a hex colour falls back to ink on the sunken paper of the theme.
 */
export function readableBadge(color: string): { background: string; color: string } {
  const rgb = parse(color);
  if (!rgb) return { background: '#EDECE7', color: INK };
  const text = contrastRatio(color, INK) >= contrastRatio(color, WHITE) ? INK : WHITE;
  if (contrastRatio(color, text) >= MIN_TEXT_CONTRAST)
    return { background: toHex(rgb), color: text };
  // Towards black under white text, towards white under ink, in small steps.
  const target = text === WHITE ? 0 : 255;
  for (let step = 1; step <= 20; step++) {
    const t = step / 20;
    const shaded = toHex(rgb.map((c) => c + (target - c) * t) as Rgb);
    if (contrastRatio(shaded, text) >= MIN_TEXT_CONTRAST)
      return { background: shaded, color: text };
  }
  return { background: text === WHITE ? '#000000' : '#FFFFFF', color: text };
}
