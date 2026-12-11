// MUST-FIND for the literal-text rule (.eslintrc.json). scripts/ci/lint.mjs
// lints this file AS IF it lived in every product directory and requires
// exactly 14 "Literal text" hits plus 1 parseFloat hit: the parseFloat selector
// shares the same no-restricted-syntax list, so losing it would mean an
// override replaced the list. Not product code: never imported.
import { Button, Input, Text, useToast } from '@chakra-ui/react';

export function Fixture({ ok, err, n }: { ok: boolean; err: unknown; n: string }) {
  const toast = useToast();
  toast({ title: 'Saved' }); // 1: toast title
  toast({ title: 'x', description: `Saved ${n} items` }); // 2, 3: both text pieces of a template
  toast({ title: err instanceof Error ? err.message : 'Something went wrong' }); // 4: fallback
  const amount = parseFloat(n); // the parseFloat hit
  return (
    <div>
      <Text>Welcome back</Text>
      {/* 5 above: JSX text */}
      <Text>{'Sign in'}</Text>
      {/* 6 above: a literal child */}
      <Text>{ok ? 'Yes please' : 'No thanks'}</Text>
      {/* 7, 8 above: both branches of a conditional child */}
      <Input placeholder="Enter your password" />
      {/* 9 above: an attribute */}
      <Button aria-label={ok ? 'Hide password' : 'Show password'} />
      {/* 10, 11 above: both branches of a conditional attribute */}
      {amount}
    </div>
  );
}

// A page's title and description (Phase B, PR 4): 3 hits.
export const metadata = { title: 'Dashboard | Smart Budget', description: 'Your dashboard' };
export async function generateMetadata() {
  return { title: { default: 'Insights', template: '%s | x' } };
}
