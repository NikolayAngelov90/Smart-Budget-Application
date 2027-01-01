'use client';

/**
 * Shell + membership gate for a `/household/*` sub-page — Story 17.1.
 *
 * Wraps `SubPageShell` (shared with Settings) and adds the gate every sub-page
 * needs: someone who is not in a household must not be shown the chrome of a
 * page that cannot do anything. They are sent back to `/household`, which is the
 * only household route that has something to offer them — the create form.
 *
 * This is PRESENTATION ONLY. The real enforcement is server-side, in the
 * membership-gated RPCs behind these endpoints; a redirect is a courtesy, not a
 * security boundary, and nothing here weakens the former.
 *
 * `AppLayout` is deliberately absent: `src/app/household/layout.tsx` supplies it
 * for every route underneath, so adding it here would nest two app shells.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardBody, Skeleton, Text, VStack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useHousehold } from '@/lib/hooks/useHousehold';
import { SubPageShell } from '@/components/layout/SubPageShell';

interface HouseholdSubPageProps {
  /** i18n key (householdDashboard namespace) for the sub-page title. */
  titleKey: string;
  /** Optional one-line description under the title. */
  descriptionKey?: string;
  children: React.ReactNode;
}

export function HouseholdSubPage({ titleKey, descriptionKey, children }: HouseholdSubPageProps) {
  const t = useTranslations('householdDashboard');
  const router = useRouter();
  const tHousehold = useTranslations('household');
  const { household, isKnown, isValidating, error, mutate } = useHousehold();

  // Sent back only on an ANSWER that they are in no household. Not on a failed read (a member was
  // sent away), nor on this browser's saved copy while the real answer is on its way (someone who
  // joined on another device). Inside an open app SWR's first render gives that copy with nothing
  // under way yet, so unless a read was seen here, one is asked for first.
  const saysNone = isKnown && !household && !error && !isValidating;
  const [hasAsked, setHasAsked] = useState(false);
  useEffect(() => {
    if (isValidating) setHasAsked(true);
    else if (saysNone && hasAsked) router.replace('/household');
    else if (saysNone) void mutate();
  }, [saysNone, isValidating, hasAsked, mutate, router]);

  // While we do not yet know, and while the redirect is in flight, show the shell's skeleton rather
  // than a flash of an empty group; when it could not be read, say so.
  if (!household) {
    return (
      <SubPageShell
        backHref="/household"
        backLabel={t('title')}
        backAriaLabel={t('backToHousehold')}
        title={t(titleKey)}
      >
        {error ? (
          <Card>
            <CardBody>
              <Text color="fg.muted" role="alert">
                {tHousehold('loadError')}
              </Text>
            </CardBody>
          </Card>
        ) : (
          <VStack align="stretch" spacing={4}>
            <Skeleton height="80px" borderRadius="md" />
            <Skeleton height="120px" borderRadius="md" />
          </VStack>
        )}
      </SubPageShell>
    );
  }

  return (
    <SubPageShell
      backHref="/household"
      backLabel={t('title')}
      backAriaLabel={t('backToHousehold')}
      title={t(titleKey)}
      description={descriptionKey ? t(descriptionKey) : undefined}
    >
      {children}
    </SubPageShell>
  );
}
