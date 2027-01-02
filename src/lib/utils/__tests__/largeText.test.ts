/**
 * The font size of an amount with enlarged text (largeText.ts). The widths were measured in the
 * browser with the app's own fonts (2027-01-02), in em. Too small an estimate cuts the amount
 * off; too large a one makes it smaller than it has to be.
 */
import {
  BODY_FONT,
  HEADER_CONTAINER,
  NARROW_HEADER,
  NARROW_PAGE,
  ENLARGED_PAGE,
  fitAcross,
  noRoomBeside,
} from '../largeText';

const NBSP = ' ';
const estimate = (amount: string, font?: number) =>
  Number(/100cqi \/ ([\d.]+)/.exec(fitAcross(amount.replace(/ /g, NBSP), '3rem', font))![1]);

describe.each([
  [
    'the heading font',
    1,
    {
      '1475,00 €': 4.5,
      '-1475,00 €': 4.88,
      '12 475,00 €': 5.27,
      '€12,475.00': 5.11,
      '4 444 888,88 €': 6.61,
      '-€4,444,888.88': 6.88,
      '$4,444,888.88': 6.42,
      '9 000 000,00 €': 7.1,
      '2000,00 щ.д.': 5.79,
      '12 475,00 щ.д.': 6.56,
    },
  ],
  [
    'the body font',
    BODY_FONT,
    {
      '1475,00 €': 5.34,
      '12 475,00 €': 6.29,
      '€12,475.00': 6.04,
      '4 444 888,88 €': 7.91,
      '€4,444,888.88': 7.7,
    },
  ],
] as [string, number, Record<string, number>][])('%s', (_name, font, measured) => {
  // The last letter's ink passes its box by up to 0.1 em.
  it.each(Object.entries(measured))('%s: all of it, at most 13 %% more', (amount, em) => {
    expect(estimate(amount, font)).toBeGreaterThanOrEqual(em + 0.1);
    expect(estimate(amount, font)).toBeLessThanOrEqual(em * 1.13);
  });
});

it('never larger than the size asked for', () => {
  expect(fitAcross('1,00', '1rem')).toMatch(/^min\(1rem, calc\(100cqi \/ [\d.]+\)\)$/);
});

/** Does `query` hold for a container `px` wide with the text at `percent`? */
function holds(query: string, px: number, percent: number): boolean {
  const rem = (16 * percent) / 100;
  return query
    .replace(/^@container \w+ /, '')
    .split(' or ')
    .some((step) =>
      [...step.matchAll(/\((min|max)-width: ([\d.]+)(px|rem)\)/g)].every(([, end, n, unit]) => {
        const limit = Number(n) * (unit === 'rem' ? rem : 1);
        return end === 'min' ? px >= limit : px <= limit;
      })
    );
}

describe('enlarged text is told from a small phone', () => {
  // The margins: 1 rem, and on the home page at most 5 % of the screen.
  const page = (screen: number, percent: number) =>
    screen - 2 * Math.min((16 * percent) / 100, screen * 0.05);

  it.each([320, 360, 375, 393, 412, 430])('a %s px phone at normal text: as it was', (screen) => {
    expect(holds(NARROW_PAGE, page(screen, 100), 100)).toBe(false);
  });

  it.each([
    [320, 110],
    [360, 110],
    [375, 125],
    [393, 125],
    [412, 125],
    [430, 150],
    [430, 200],
    [600, 200],
  ])('a %s px screen at %s %%: rearranged', (screen, percent) => {
    expect(holds(NARROW_PAGE, page(screen, percent), percent)).toBe(true);
  });

  it('on any screen', () => {
    for (let width = 288; width <= 1120; width += 1) {
      expect(holds(ENLARGED_PAGE, width, 100)).toBe(false);
    }
    for (const width of [328, 393, 552, 720, 940]) {
      expect(holds(ENLARGED_PAGE, width, 200)).toBe(true);
    }
    // 1280 px beside the sidebar.
    expect(holds(ENLARGED_PAGE, 950, 125)).toBe(true);
  });

  it('the header, from 480 px where it names the sync state', () => {
    for (const screen of [480, 500, 560, 768, 1280]) {
      expect(holds(NARROW_HEADER, page(screen, 100), 100)).toBe(false);
    }
    const large: [number, number][] = [
      [500, 150],
      [500, 200],
      [600, 150],
      [768, 200],
    ];
    for (const [screen, percent] of large) {
      expect(holds(NARROW_HEADER, page(screen, percent), percent)).toBe(true);
    }
    expect(NARROW_HEADER).toContain(`@container ${HEADER_CONTAINER.containerName} `);
  });
});

describe('the category beside the amounts of its budget', () => {
  // Measured in the card, in px: the amounts at normal text.
  it.each([
    ['240,00 € от 200,00 €', 164.6],
    ['1475,50 € от 1000,00 €', 184.8],
    ['12 475,00 € от 10 000,00 €', 213.3],
    ['123 475,00 € от 100 000,00 €', 233.5],
    ['111 111,11 € от 111 111,00 €', 233.5],
    ['€240.00 of €200.00', 154.2],
    ['€1,475.50 of €1,000.00', 183.8],
    ['€123,475.00 of €100,000.00', 224.1],
  ])('%s: at least 34 px are left just above the limit, and at most 60', (amounts, real) => {
    const limit = Number(/max-width: ([\d.]+)rem/.exec(noRoomBeside(amounts, BODY_FONT))![1]) * 16;
    expect(limit - real).toBeGreaterThanOrEqual(34);
    expect(limit - real).toBeLessThanOrEqual(60);
  });

  const ownLine = (amounts: string, px: number) => {
    const limit = Number(/max-width: ([\d.]+)rem/.exec(noRoomBeside(amounts, BODY_FONT))![1]);
    return px <= limit * 16;
  };
  // The widths inside the card, measured in the browser: 230 px on a 320 px phone, 270 on 360,
  // 216 in the side column of a 992 px window.
  it.each([
    ['240,00 € от 200,00 €', 230, false],
    ['240,00 € от 200,00 €', 216, false],
    ['1475,50 € от 1000,00 €', 216, true],
    ['1475,50 € от 1000,00 €', 270, false],
    ['12 475,00 € от 10 000,00 €', 270, false],
    ['123 475,00 € от 100 000,00 €', 270, true],
    ['1 234 807,89 € от 1 000 000,00 €', 270, true],
    ['1 234 807,89 € от 1 000 000,00 €', 400, false],
  ])('%s in %s px: a line of its own: %s', (amounts, px, expected) => {
    expect(ownLine(amounts, px)).toBe(expected);
  });
});
