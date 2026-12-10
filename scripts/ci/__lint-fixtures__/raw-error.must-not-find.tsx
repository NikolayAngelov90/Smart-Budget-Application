// MUST-NOT-FIND fixture for the "Raw error text" selectors: 0 hits.
import { z } from 'zod';
declare const t: (key: string) => string;
declare const toast: (o: object) => void;
declare const setError: (s: string | null) => void;
declare const errorText: (e: unknown, fallback?: string) => string;
declare const error: Error;
declare const errors: { amount?: { message?: string } };
declare const swr: { data?: { items: string[] }; error?: Error };

export function shown() {
  toast({ title: errorText(error, t('failed')) });
  setError(errorText(error));
  setError('permissionDenied'); // a code, translated where it is shown
  setError(null);
  console.error('Request failed:', error);
  if (error.message === 'Invalid login credentials') setError(t('invalidCredentials'));
  if (error.message.includes('expired')) setError(t('expired'));
  return swr.error ? null : swr.data;
}
export function Field() {
  return <p>{errors.amount?.message}</p>; // the schema's message, already translated
}
export const schema = z.object({
  amount: z.number({ error: t('amountRequired') }).positive(t('amountPositive')),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, t('invalidColorFormat')),
  type: z.enum(['income', 'expense']),
});
