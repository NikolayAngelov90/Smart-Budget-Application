'use client';

/**
 * GoalCard Component
 * Story 11.5: Savings Goals
 * Story 11.6: Goal Milestone Celebrations
 *
 * Card displaying a single savings goal with progress, actions (edit, delete,
 * contribute), milestone detection, and an accessible AlertDialog for delete.
 */

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Badge,
  Button,
  Card,
  CardBody,
  Flex,
  Heading,
  HStack,
  IconButton,
  Text,
  useDisclosure,
  useToast,
} from '@chakra-ui/react';
import { DeleteIcon, EditIcon } from '@chakra-ui/icons';
import { useTranslations } from 'next-intl';
import type { Goal } from '@/types/database.types';
import { GoalProgress } from './GoalProgress';
import { GoalForm } from './GoalForm';
import { ContributionModal } from './ContributionModal';
import { logger } from '@/lib/utils/logger';
// M1: lazy-load per ADR-020 (gamification components must not inflate initial bundle)
const MilestoneOverlay = dynamic(
  () => import('./MilestoneOverlay').then((m) => ({ default: m.MilestoneOverlay })),
  { ssr: false }
);

interface GoalCardProps {
  goal: Goal;
  currency: string;
  /** Called after any mutation so the parent can re-fetch the goals list */
  onMutate: () => void;
}

export function GoalCard({ goal, currency, onMutate }: GoalCardProps) {
  // A goal is shown in ITS currency, fixed at creation; `currency` (the person's
  // base) is what they pay contributions in.
  const goalCurrency = goal.currency;
  const t = useTranslations('goals');
  const tCommon = useTranslations('common');
  const toast = useToast();

  const { isOpen: isEditOpen, onOpen: onEditOpen, onClose: onEditClose } = useDisclosure();

  const { isOpen: isContribOpen, onOpen: onContribOpen, onClose: onContribClose } = useDisclosure();

  const { isOpen: isDeleteOpen, onOpen: onDeleteOpen, onClose: onDeleteClose } = useDisclosure();

  const {
    isOpen: isMilestoneOpen,
    onOpen: onMilestoneOpen,
    onClose: onMilestoneClose,
  } = useDisclosure();

  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const prevPercentageRef = useRef<number | null>(null);
  const justTriggeredRef = useRef<Set<number>>(new Set());
  // L3: use ref to read latest milestones_celebrated without it being a dep —
  // avoids unnecessary effect re-runs on every SWR poll (array identity changes)
  const celebratedRef = useRef<number[]>(goal.milestones_celebrated ?? []);
  celebratedRef.current = goal.milestones_celebrated ?? [];

  const [activeMilestone, setActiveMilestone] = useState<number | null>(null);

  const currentPercentage =
    goal.target_amount > 0
      ? Math.min(100, Math.round((Number(goal.current_amount) / Number(goal.target_amount)) * 100))
      : 0;

  useEffect(() => {
    const MILESTONES = [25, 50, 75, 100] as const;
    const prevPct = prevPercentageRef.current;

    if (prevPct !== null && prevPct !== currentPercentage) {
      for (const threshold of MILESTONES) {
        if (
          currentPercentage >= threshold &&
          prevPct < threshold &&
          !celebratedRef.current.includes(threshold) &&
          !justTriggeredRef.current.has(threshold)
        ) {
          justTriggeredRef.current.add(threshold);
          setActiveMilestone(threshold);
          onMilestoneOpen();
          // M3: persist to DB then revalidate; call onMutate on both success and failure
          void fetch(`/api/goals/${goal.id}/celebrate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ threshold }),
          })
            .then((response) => {
              if (!response.ok) {
                logger.warn(
                  'Goals',
                  `[GOAL_MILESTONE_SAVE_FAILED] goal ${goal.id} ${threshold}%: status ${response.status}`
                );
              }
              onMutate();
            })
            .catch((error: unknown) => {
              logger.warn(
                'Goals',
                `[GOAL_MILESTONE_SAVE_FAILED] goal ${goal.id} ${threshold}%`,
                error
              );
              onMutate();
            });
          break; // Only one milestone at a time
        }
      }
    }

    prevPercentageRef.current = currentPercentage;
  }, [currentPercentage, goal.id, onMilestoneOpen, onMutate]);

  async function handleDelete() {
    try {
      const response = await fetch(`/api/goals/${goal.id}`, { method: 'DELETE' });
      if (!response.ok) {
        throw new Error('Delete failed');
      }
      toast({
        title: t('deleteSuccess'),
        status: 'success',
        duration: 5000,
        isClosable: true,
      });
      onDeleteClose();
      onMutate();
    } catch {
      toast({
        title: tCommon('somethingWentWrong'),
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
      onDeleteClose();
    }
  }

  const celebratedMilestones = goal.milestones_celebrated ?? [];
  const highestMilestone =
    celebratedMilestones.length > 0 ? Math.max(...celebratedMilestones) : null;

  return (
    <>
      <Card data-testid={`goal-card-${goal.id}`}>
        {/* Compact (17-8): the name, the progress, the deadline, then the three actions in one
            row. With enlarged text each takes the lines it needs. */}
        <CardBody p={4} display="flex" flexDirection="column">
          <Heading as="h2" size="sm" mb={2} overflowWrap="anywhere">
            {goal.name}
          </Heading>

          <GoalProgress
            currentAmount={Number(goal.current_amount)}
            targetAmount={Number(goal.target_amount)}
            currency={goalCurrency}
            label={goal.name}
          />

          <Flex justify="space-between" align="center" flexWrap="wrap" columnGap={3} mt={1}>
            <Text fontSize="xs" color="fg.subtle">
              {goal.deadline ? `${t('deadline')}: ${goal.deadline}` : t('noDeadline')}
            </Text>
            {highestMilestone !== null && (
              <Badge colorScheme="amber" whiteSpace="normal" data-testid="milestone-badge">
                {t('milestoneBadge', { percentage: highestMilestone })}
              </Badge>
            )}
          </Flex>

          <Flex justify="space-between" align="center" flexWrap="wrap" gap={1} mt="auto" pt={2}>
            <Button size="sm" colorScheme="brand" variant="outline" onClick={onContribOpen}>
              {t('addContribution')}
            </Button>
            <HStack spacing={1}>
              <IconButton
                aria-label={t('editGoal')}
                icon={<EditIcon />}
                size="sm"
                variant="ghost"
                onClick={onEditOpen}
              />
              <IconButton
                aria-label={t('deleteGoal')}
                icon={<DeleteIcon />}
                size="sm"
                variant="ghost"
                colorScheme="red"
                onClick={onDeleteOpen}
              />
            </HStack>
          </Flex>
        </CardBody>
      </Card>

      {/* Edit modal */}
      <GoalForm
        isOpen={isEditOpen}
        onClose={onEditClose}
        existingGoal={goal}
        currency={goalCurrency}
        onSuccess={() => {
          onEditClose();
          onMutate();
        }}
      />

      {/* Contribution modal */}
      <ContributionModal
        isOpen={isContribOpen}
        onClose={onContribClose}
        goalId={goal.id}
        goalName={goal.name}
        goalCurrency={goalCurrency}
        contributorCurrency={currency}
        onSuccess={() => {
          onContribClose();
          onMutate();
        }}
      />

      {/* Delete confirmation AlertDialog */}
      <AlertDialog
        isOpen={isDeleteOpen}
        leastDestructiveRef={cancelDeleteRef}
        onClose={onDeleteClose}
        isCentered
      >
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              {t('deleteGoal')}
            </AlertDialogHeader>
            <AlertDialogBody>{t('deleteConfirm')}</AlertDialogBody>
            <AlertDialogFooter gap={3}>
              <Button ref={cancelDeleteRef} onClick={onDeleteClose}>
                {t('cancel')}
              </Button>
              <Button colorScheme="red" onClick={handleDelete} data-testid="confirm-delete-button">
                {t('deleteGoal')}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>

      {/* H1: always mounted so its aria-live region pre-exists in DOM before isOpen fires */}
      <MilestoneOverlay
        isOpen={isMilestoneOpen}
        onClose={onMilestoneClose}
        milestone={activeMilestone ?? 25}
        goalName={goal.name}
        currentAmount={Number(goal.current_amount)}
        currency={goalCurrency}
      />
    </>
  );
}
