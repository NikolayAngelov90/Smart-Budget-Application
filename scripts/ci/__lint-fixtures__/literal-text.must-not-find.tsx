// MUST-NOT-FIND for the literal-text rule: the look-alikes that are not text a
// person reads. scripts/ci/lint.mjs requires 0 "Literal text" hits here, in
// every product directory. Not product code: never imported.
import { Badge, Button, Text, useToast } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';

type Status = 'pending' | 'done';

export function Fixture({ ok, status, label }: { ok: boolean; status: Status; label: string }) {
  const t = useTranslations('auth');
  const toast = useToast();
  toast({ title: t('signIn'), description: t('welcomeBackBody'), status: 'success' });
  return (
    <div className="page">
      <Text>{t('loginTitle')}</Text>
      <Text>{t('passwordStrength', { level: label })}</Text>
      {status === 'pending' && <Badge>{label}</Badge>}
      <Button
        variant={ok ? 'solid' : 'outline'}
        colorScheme={ok ? 'green' : 'gray'}
        aria-current={ok ? 'page' : undefined}
        aria-label={t('signIn')}
        type="submit"
      >
        {t('signIn')}
      </Button>
      <Text>{label || t('emailLabel')}</Text>
      {/* eslint-disable-next-line no-restricted-syntax -- the brand name, never translated */}
      {'Smart Budget'}
    </div>
  );
}

// A page's title from the message files (Phase B, PR 4).
declare const getTranslations: (ns: string) => Promise<(key: string) => string>;
export async function generateMetadata() {
  const tPage = await getTranslations('navigation');
  return { title: tPage('dashboard'), appleWebApp: { statusBarStyle: 'black-translucent' } };
}
