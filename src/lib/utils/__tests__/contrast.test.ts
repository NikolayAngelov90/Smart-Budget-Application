/**
 * 17-2: badge text on a colour the person chose reaches WCAG AA (4.5:1) whatever the colour.
 */
import { contrastRatio, INK, readableBadge, WHITE } from '../contrast';
import { PRESET_COLORS } from '@/lib/categories/presetColors';

const ratioOf = (c: string) => {
  const b = readableBadge(c);
  return contrastRatio(b.background, b.color);
};

describe('contrastRatio: the WCAG formula', () => {
  it.each([
    ['#000000', '#FFFFFF', 21],
    ['#FFFFFF', '#FFFFFF', 1],
    ['#777777', '#FFFFFF', 4.48], // the classic just-fails grey
    ['#767676', '#FFFFFF', 4.54], // and the classic just-passes one
  ])('%s on %s is %s:1', (a, b, ratio) => {
    expect(contrastRatio(a, b)).toBeCloseTo(ratio, 2);
  });

  it('is not a number for something that is not a colour', () => {
    expect(contrastRatio('red', WHITE)).toBeNaN();
  });
});

describe('readableBadge', () => {
  it.each(PRESET_COLORS.map((c) => [c.key, c.value]))(
    'preset %s (%s): 4.5:1 without shading',
    (_key, color) => {
      const badge = readableBadge(color);
      expect(badge.background).toBe(color.toLowerCase());
      expect(contrastRatio(badge.background, badge.color)).toBeGreaterThanOrEqual(4.5);
    }
  );

  // Colours already stored on categories in production (read-only, 2026-12-23), and the
  // ones the audit saw failing. #e53e3e reaches 4.5:1 with neither ink nor white.
  it.each(['#e53e3e', '#718096', '#319795', '#d69e2e', '#38a169', '#dd6b20', '#4299e1'])(
    '%s: 4.5:1, shaded only if it must be',
    (color) => {
      const badge = readableBadge(color);
      expect(contrastRatio(badge.background, badge.color)).toBeGreaterThanOrEqual(4.5);
      const unshaded = Math.max(contrastRatio(color, INK), contrastRatio(color, WHITE));
      expect(badge.background === color).toBe(unshaded >= 4.5);
    }
  );

  it('keeps the hue when it shades: a red stays red', () => {
    const { background } = readableBadge('#e53e3e');
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(g! * 2);
    expect(r).toBeGreaterThan(b! * 2);
  });

  it('any colour at all: 2000 of them, every one at least 4.5:1', () => {
    let seed = 20261223;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31);
    for (let i = 0; i < 2000; i++) {
      const color = '#' + (next() % 0x1000000).toString(16).padStart(6, '0');
      expect([color, ratioOf(color) >= 4.5]).toEqual([color, true]);
    }
  });

  it('something that is not a colour: ink on paper, still readable', () => {
    expect(readableBadge('not a colour')).toEqual({ background: '#EDECE7', color: INK });
    expect(ratioOf('not a colour')).toBeGreaterThanOrEqual(4.5);
  });
});
