/**
 * The font size of an amount with enlarged text (largeText.ts). The widths were measured in the
 * browser with the app's own fonts (2027-01-02), in em. Too small an estimate cuts the amount
 * off; too large a one makes it smaller than now at normal text.
 */
import { BODY_FONT, fitAcross } from '../largeText';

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
  it.each(Object.entries(measured))('%s: as wide as it is, at most 6 %% more', (amount, em) => {
    // The spacing after the last letter is negative: 0.05 em of it is not ink that must fit.
    expect(estimate(amount, font)).toBeGreaterThanOrEqual(em - 0.05);
    expect(estimate(amount, font)).toBeLessThanOrEqual(em * 1.06);
  });
});

it('never larger than the size asked for', () => {
  expect(fitAcross('1,00', '1rem')).toMatch(/^min\(1rem, calc\(100cqi \/ [\d.]+\)\)$/);
});
