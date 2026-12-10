// MUST-FIND fixture for the "Raw error text" selectors (Phase B, PR 3):
// 14 hits, one per marked line. Not product code; scripts/ci/lint.mjs lints it
// as if it lived in every product directory.
import { z } from 'zod';
declare const t: (key: string) => string;
declare const toast: (o: object) => void;
declare const setApiError: (s: string | undefined) => void;
declare const error: unknown;
declare const result: { error?: string };
declare const json: { error?: { message?: string } } | null;
declare const validation: { error?: string };
declare const editMode: boolean;

export function caught() {
  toast({ title: error instanceof Error ? error.message : t('failed') }); // 1
  setApiError(error instanceof Error ? error.message : undefined); // 2
  toast({ description: validation.error }); // 3
}
export function serverText() {
  throw new Error(json?.error?.message || t('failed')); // 4
}
export function serverFlatText() {
  throw new Error(result.error || t('failed')); // 5
}
export function literalState() {
  setApiError('Cannot modify predefined categories'); // 6
  setApiError(result.error || `Failed to ${editMode ? 'update' : 'create'} category`); // 7, 8
}
export function Shown({ error }: { error: Error }) {
  return <p>{error.message}</p>; // 9
}
export const schema = z
  .object({
    amount: z.number({ error: 'Amount is required' }).positive('Must be greater than 0'), // 10, 11
    date: z.string().min(1, 'Date is required'), // 12
    color: z.string().regex(/^#[0-9A-F]{6}$/, 'Invalid color format'), // 13
  })
  .refine((v) => v.amount > 0, { message: 'Deadline must be in the future' }); // 14
