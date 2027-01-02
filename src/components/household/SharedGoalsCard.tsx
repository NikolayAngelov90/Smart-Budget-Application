'use client';

import { parseDecimalInput } from '@/lib/utils/parseDecimalInput';

/**
 * SharedGoalsCard — Story 13.9 (fills the 13.8 seam)
 *
 * Shared household savings goals: list with total progress + per-member breakdown, a
 * contribute control, and a create form. Contributing also logs a "Savings" expense for
 * the contributor (handled server-side). Rendered in the household dashboard for members.
 */

import { useState } from 'react';
import {
  Card,
  CardBody,
  FormControl,
  FormErrorMessage,
  VStack,
  HStack,
  Heading,
  Stack,
  Text,
  Input,
  Button,
  Progress,
  Divider,
  Box,
  useToast,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useHouseholdGoals } from '@/lib/hooks/useHouseholdGoals';
import { useUserPreferences } from '@/lib/hooks/useUserPreferences';
import { formatAmount } from '@/lib/utils/formatAmount';
import { checkName, type NameProblem } from '@/lib/validation/names';
import { useNameMessage } from '@/lib/validation/useNameMessage';
import { useAppLocale } from '@/i18n/useAppLocale';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { ApiError, apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';

export function SharedGoalsCard() {
  const locale = useAppLocale();
  const t = useTranslations('householdGoals');
  const tGoals = useTranslations('goals');
  const tDashboard = useTranslations('dashboard');
  const toast = useToast();
  const errorText = useErrorText();
  const { goals, isLoading, error, mutate } = useHouseholdGoals();
  const { preferences } = useUserPreferences();
  const currency = preferences?.currency_format || 'EUR';

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [deadline, setDeadline] = useState('');
  const [busy, setBusy] = useState(false);
  const [contributeFor, setContributeFor] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [nameError, setNameError] = useState<NameProblem | undefined>();
  const nameMessage = useNameMessage();

  const handleCreate = async () => {
    // The shared name rule (spec-cyrillic-names): any script, normalised.
    const check = checkName(name, 'sharedGoal');
    if (!check.ok) {
      setNameError(check.problem);
      return;
    }
    setNameError(undefined);
    const targetNum = parseDecimalInput(target);
    if (targetNum === null || targetNum <= 0) {
      toast({ title: t('invalidTarget'), status: 'error', duration: 3000, isClosable: true });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/households/goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: check.name,
          target_amount: targetNum,
          deadline: deadline || null,
        }),
      });
      if (!res.ok) throw await apiErrorFrom(res);
      await mutate();
      setName('');
      setTarget('');
      setDeadline('');
      setCreating(false);
      toast({ title: t('created'), status: 'success', duration: 3000, isClosable: true });
    } catch (e) {
      toast({
        title: errorText(e, t('createFailed')),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleContribute = async (goalId: string, goalCurrency: string) => {
    const amt = parseDecimalInput(amount);
    if (amt === null || amt <= 0) {
      toast({ title: t('invalidAmount'), status: 'error', duration: 3000, isClosable: true });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/households/goals/${goalId}/contribute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: amt }),
      });
      if (!res.ok) throw await apiErrorFrom(res);
      await mutate();
      setContributeFor(null);
      setAmount('');
      toast({ title: t('contributed'), status: 'success', duration: 3000, isClosable: true });
    } catch (e) {
      toast({
        // No ECB rate today into the goal's currency: refused, nothing saved (T6).
        title:
          e instanceof ApiError && e.code === 'CONTRIBUTION_RATE_UNAVAILABLE'
            ? tGoals('contributionRateUnavailable', {
                fromCurrency: currency,
                toCurrency: goalCurrency,
              })
            : errorText(e, t('contributeFailed')),
        status: 'error',
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardBody>
        <VStack align="stretch" spacing={3}>
          <HStack justify="space-between" align="center">
            <Heading as="h2" size="md" color="fg">
              {t('heading')}
            </Heading>
            {!creating && (
              <Button
                size="sm"
                colorScheme="brand"
                variant="ghost"
                onClick={() => setCreating(true)}
                minH={{ base: '44px', sm: '32px' }}
              >
                {t('newGoal')}
              </Button>
            )}
          </HStack>

          {creating && (
            <VStack align="stretch" spacing={2} bg="surface.sunken" p={3} borderRadius="md">
              <FormControl isInvalid={!!nameError}>
                <Input
                  size="sm"
                  placeholder={t('name')}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameError(undefined);
                  }}
                  aria-label={t('name')}
                  minH={{ base: '44px', sm: '32px' }}
                />
                <FormErrorMessage>{nameMessage(nameError, 'sharedGoal')}</FormErrorMessage>
              </FormControl>
              <Stack direction={{ base: 'column', sm: 'row' }} spacing={2}>
                <Input
                  size="sm"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={t('target')}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  aria-label={t('target')}
                  minH={{ base: '44px', sm: '32px' }}
                />
                <Input
                  size="sm"
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  aria-label={t('deadline')}
                  minH={{ base: '44px', sm: '32px' }}
                />
              </Stack>
              <HStack justify="flex-end">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setCreating(false)}
                  isDisabled={busy}
                  minH={{ base: '44px', sm: '32px' }}
                >
                  {t('cancel')}
                </Button>
                <Button
                  size="sm"
                  colorScheme="brand"
                  onClick={handleCreate}
                  isLoading={busy}
                  spinner={<LocalizedSpinner />}
                  loadingText={t('create')}
                  minH={{ base: '44px', sm: '32px' }}
                >
                  {t('create')}
                </Button>
              </HStack>
            </VStack>
          )}

          {error && goals.length === 0 ? (
            // Not "none yet": that is not known.
            <Text fontSize="sm" color="fg.muted" role="alert">
              {tDashboard('failedToLoadDescription')}
            </Text>
          ) : isLoading ? null : goals.length === 0 ? (
            <Text fontSize="sm" color="fg.muted">
              {t('none')}
            </Text>
          ) : (
            goals.map(({ goal, breakdown }) => {
              const pct =
                goal.target_amount > 0
                  ? Math.min(100, (goal.current_amount / goal.target_amount) * 100)
                  : 0;
              return (
                <Box key={goal.id}>
                  <Divider mb={2} />
                  <HStack justify="space-between" mb={1}>
                    <Text fontSize="sm" fontWeight="semibold" color="fg">
                      {goal.name}
                    </Text>
                    <Text fontSize="xs" color="fg.subtle">
                      {formatAmount(goal.current_amount, goal.currency, locale)} /{' '}
                      {formatAmount(goal.target_amount, goal.currency, locale)}
                    </Text>
                  </HStack>
                  <Progress
                    value={pct}
                    size="sm"
                    borderRadius="full"
                    colorScheme="brand"
                    mb={2}
                    aria-label={goal.name}
                  />

                  {breakdown.length > 0 && (
                    <VStack align="stretch" spacing={0} mb={2}>
                      {breakdown.map((b) => (
                        <HStack key={b.user_id} justify="space-between">
                          <Text fontSize="xs" color="fg.subtle">
                            {b.email}
                          </Text>
                          <Text fontSize="xs" color="fg.subtle">
                            {formatAmount(Number(b.contributed), goal.currency, locale)}
                          </Text>
                        </HStack>
                      ))}
                    </VStack>
                  )}

                  {contributeFor === goal.id ? (
                    <Stack direction={{ base: 'column', sm: 'row' }} spacing={2}>
                      <Input
                        size="sm"
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder={t('contributeAmount')}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        aria-label={t('contributeAmount')}
                        maxW={{ base: 'full', sm: '140px' }}
                        minH={{ base: '44px', sm: '32px' }}
                      />
                      <Button
                        size="sm"
                        colorScheme="brand"
                        onClick={() => handleContribute(goal.id, goal.currency)}
                        isLoading={busy}
                        spinner={<LocalizedSpinner />}
                        loadingText={t('save')}
                        minH={{ base: '44px', sm: '32px' }}
                      >
                        {t('save')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setContributeFor(null)}
                        isDisabled={busy}
                        minH={{ base: '44px', sm: '32px' }}
                      >
                        {t('cancel')}
                      </Button>
                    </Stack>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setContributeFor(goal.id);
                        setAmount('');
                      }}
                      minH={{ base: '44px', sm: '32px' }}
                    >
                      {t('contribute')}
                    </Button>
                  )}
                </Box>
              );
            })
          )}
        </VStack>
      </CardBody>
    </Card>
  );
}
