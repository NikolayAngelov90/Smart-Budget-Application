import { formatNumber, formatPercent } from '@/lib/utils/formatAmount';

test.each([
  [4.12, {}, '4.1%', '4,1%'],
  [25, { sign: true }, '+25.0%', '+25,0%'],
  [-15, { sign: true }, '-15.0%', '-15,0%'],
  [0, { sign: true }, '0.0%', '0,0%'],
  [33.6, { digits: 0 }, '34%', '34%'],
])('%s with %j', (value, options, en, bg) => {
  expect([formatPercent(value, 'en', options), formatPercent(value, 'bg', options)]).toEqual([
    en,
    bg,
  ]);
});

test('always the number of decimals asked for', () => {
  expect([formatNumber(2, 'en', 2), formatNumber(2, 'bg', 2)]).toEqual(['2.00', '2,00']);
});
