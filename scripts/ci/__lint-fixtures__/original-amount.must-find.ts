// no-original-amount-arithmetic must-find: 12 reports, one per numbered line.
type Row = { amount: number; rate: number; base_amount: number };
declare const rows: Row[];
declare const t: Row;
declare const maybe: Row | undefined;
declare function mean(list: number[]): number;

export function wrong(): number {
  let sum = 0;
  sum = sum + t.amount; // 1
  sum += t.amount; // 2
  sum -= Number(t.amount); // 3
  sum = t.amount - t.base_amount; // 4
  sum = sum + (maybe?.amount ?? 0); // 5
  sum = sum + t['amount'] * t.rate; // 6: converting while adding is still adding
  sum = rows.reduce((acc, row) => acc + row.amount, 0); // 7
  sum = rows.reduce((acc, { amount }) => acc + amount, 0); // 8
  sum = 1 + 2 + t.amount + 3; // 9: one report for the whole sum
  sum = mean(rows.map((row) => row?.amount)); // 10
  sum = mean(rows.map(({ amount: paid }) => paid)); // 11
  sum += t.amount; // original-amount-ok: fine
  return sum;
}
