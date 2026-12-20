// no-original-amount-arithmetic must-NOT-find: none of these may be reported.
type Row = { amount: number; base_amount: number; limit_amount: number; type: string };
declare const rows: Row[];
declare const t: Row;
declare function show(amount: number): string;

export function right(amount: number): number {
  let sum = 0;
  sum += t.base_amount;
  sum = sum + t.limit_amount - t.base_amount;
  sum = rows.reduce((acc, row) => acc + row.base_amount, 0);
  sum = rows.reduce((acc, { base_amount }) => acc + base_amount, 0);
  sum = sum + amount; // a number somebody passed in, not a row's amount
  const shown = t.type === 'expense' ? -t.amount : t.amount; // one amount, in its own currency
  const texts = rows.map((row) => show(row.amount));
  const copies = rows.map((row) => ({ amount: row.amount }));
  const ok = t.amount > 0 && Number(t.amount.toFixed(2)) === t.amount;
  sum = sum + rows.filter((row) => row.amount > 0).length;
  // original-amount-ok: every row here is in one currency, see the filter above
  sum += t.amount;
  sum += t.amount; // original-amount-ok: one currency only, checked by the caller
  return ok ? sum + shown + texts.length + copies.length : 0;
}
