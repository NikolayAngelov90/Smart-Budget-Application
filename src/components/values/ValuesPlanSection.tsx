'use client';

/**
 * ValuesPlanSection — Story 14.1: Values-Based Spending Plan
 *
 * Settings section for a personal values-based spending plan: a priority-ordered list
 * of values, each with assigned budget categories. Create / rename / reorder / reassign
 * categories / delete. Purely personal (owner-only API).
 */

import { useState } from 'react';
import {
  Card,
  CardBody,
  VStack,
  HStack,
  Heading,
  Text,
  Input,
  Button,
  IconButton,
  Badge,
  Wrap,
  WrapItem,
  Tag,
  TagLabel,
  TagCloseButton,
  Box,
  Divider,
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  useToast,
} from '@chakra-ui/react';
import {
  ChevronUpIcon,
  ChevronDownIcon,
  AddIcon,
  CheckIcon,
  CloseIcon,
  DeleteIcon,
  EditIcon,
} from '@chakra-ui/icons';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { checkName, normalizeName } from '@/lib/validation/names';
import { useNameMessage } from '@/lib/validation/useNameMessage';
import { useValues } from '@/lib/hooks/useValues';
import type { ValueWithCategories } from '@/types/database.types';
import type { Category } from '@/types/category.types';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';
import { apiErrorFrom } from '@/lib/errors/clientErrors';
import { useErrorText } from '@/lib/errors/useErrorText';
import { useCategoryName } from '@/lib/hooks/useCategoryName';
import { sortByCategoryName } from '@/lib/categories/categoryName';
import { useAppLocale } from '@/i18n/useAppLocale';

const categoriesFetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch categories');
  return res.json();
};

export function ValuesPlanSection() {
  const t = useTranslations('values');
  const nameMessage = useNameMessage();
  const toast = useToast();
  const errorText = useErrorText();
  const { values, isLoading, mutate } = useValues();
  const { data: categoriesData } = useSWR('/api/categories', categoriesFetcher);
  const categories: Category[] = categoriesData?.data ?? [];
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const [newName, setNewName] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const fail = (msg?: string) =>
    toast({ title: msg || t('saveFailed'), status: 'error', duration: 5000, isClosable: true });
  const ok = (msg: string) =>
    toast({ title: msg, status: 'success', duration: 2500, isClosable: true });

  const handleAdd = async () => {
    if (!newName.trim()) return;
    // The shared name rule (spec-cyrillic-names): any script, normalised.
    const check = checkName(newName, 'value');
    if (!check.ok) {
      fail(nameMessage(check.problem, 'value'));
      return;
    }
    const name = check.name;
    setIsAdding(true);
    try {
      const res = await fetch('/api/values', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) throw await apiErrorFrom(res);
      setNewName('');
      await mutate();
      ok(t('created'));
    } catch (e) {
      fail(errorText(e));
    } finally {
      setIsAdding(false);
    }
  };

  /** True once saved; false if refused or failed, so the editor stays open with what was typed. */
  const handleRename = async (id: string, rawName: string): Promise<boolean> => {
    const check = checkName(rawName, 'value');
    if (!check.ok) {
      fail(nameMessage(check.problem, 'value'));
      return false;
    }
    const name = check.name;
    try {
      const res = await fetch(`/api/values/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) throw await apiErrorFrom(res);
      await mutate();
      ok(t('updated'));
      return true;
    } catch (e) {
      fail(errorText(e));
      return false;
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/values/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      await mutate();
      ok(t('deleted'));
    } catch {
      fail();
    }
  };

  const handleReorder = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= values.length) return;
    const orderedIds = values.map((v) => v.id);
    const a = orderedIds[index];
    const b = orderedIds[target];
    if (a === undefined || b === undefined) return;
    orderedIds[index] = b;
    orderedIds[target] = a;
    // Optimistic
    const byId = new Map(values.map((v) => [v.id, v]));
    const reordered = orderedIds
      .map((id) => byId.get(id))
      .filter((v): v is ValueWithCategories => v !== undefined);
    await mutate({ data: reordered }, false);
    try {
      const res = await fetch('/api/values/reorder', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds }),
      });
      if (!res.ok) throw new Error();
      await mutate();
    } catch {
      await mutate();
      fail();
    }
  };

  const handleSetCategories = async (id: string, categoryIds: string[]) => {
    try {
      const res = await fetch(`/api/values/${id}/categories`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoryIds }),
      });
      if (!res.ok) throw new Error();
      await mutate();
    } catch {
      fail();
    }
  };

  return (
    <Card>
      <CardBody>
        <VStack spacing={6} align="stretch">
          <Box>
            <Heading as="h2" size="md" color="fg">
              {t('heading')}
            </Heading>
            <Text fontSize="sm" color="fg.muted" mt={1}>
              {t('subtitle')}
            </Text>
          </Box>

          {/* Add value */}
          <HStack>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAdd();
              }}
              placeholder={t('namePlaceholder')}
            />
            <Button
              leftIcon={<AddIcon />}
              colorScheme="brand"
              onClick={handleAdd}
              isLoading={isAdding}
              spinner={<LocalizedSpinner />}
              isDisabled={!newName.trim()}
              flexShrink={0}
            >
              {t('addValue')}
            </Button>
          </HStack>

          <Divider />

          {isLoading ? (
            <HStack justify="center" py={4}>
              <LocalizedSpinner size="sm" />
              <Text color="fg.subtle">{t('loading')}</Text>
            </HStack>
          ) : values.length === 0 ? (
            <Text color="fg.subtle" fontSize="sm" textAlign="center" py={4}>
              {t('empty')}
            </Text>
          ) : (
            <VStack spacing={4} align="stretch">
              {values.map((value, index) => (
                <ValueRow
                  key={value.id}
                  value={value}
                  index={index}
                  total={values.length}
                  categories={categories}
                  categoryById={categoryById}
                  onRename={handleRename}
                  onDelete={handleDelete}
                  onReorder={handleReorder}
                  onSetCategories={handleSetCategories}
                />
              ))}
            </VStack>
          )}
        </VStack>
      </CardBody>
    </Card>
  );
}

interface ValueRowProps {
  value: ValueWithCategories;
  index: number;
  total: number;
  categories: Category[];
  categoryById: Map<string, Category>;
  onRename: (id: string, name: string) => Promise<boolean>;
  onDelete: (id: string) => void;
  onReorder: (index: number, direction: -1 | 1) => void;
  onSetCategories: (id: string, categoryIds: string[]) => void;
}

function ValueRow({
  value,
  index,
  total,
  categories,
  categoryById,
  onRename,
  onDelete,
  onReorder,
  onSetCategories,
}: ValueRowProps) {
  const shownName = useCategoryName();
  const locale = useAppLocale();
  const t = useTranslations('values');
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(value.name);

  const assigned = new Set(value.category_ids);
  const unassigned = categories.filter((c) => !assigned.has(c.id));

  const removeCategory = (categoryId: string) =>
    onSetCategories(
      value.id,
      value.category_ids.filter((id) => id !== categoryId)
    );
  const addCategory = (categoryId: string) =>
    onSetCategories(value.id, [...value.category_ids, categoryId]);

  return (
    <Box borderWidth="1px" borderColor="border" borderRadius="md" p={4}>
      <HStack justify="space-between" align="flex-start">
        <HStack flex={1} minW={0}>
          <Badge colorScheme="brand" borderRadius="full" px={2}>
            #{index + 1}
          </Badge>
          {isEditing ? (
            <HStack flex={1}>
              <Input
                size="sm"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                autoFocus
              />
              <IconButton
                aria-label={t('save')}
                icon={<CheckIcon />}
                size="sm"
                colorScheme="green"
                onClick={async () => {
                  // Nothing to save (empty, or the same name once normalised): close.
                  const next = normalizeName(editName);
                  if (!next || next === value.name) {
                    setEditName(value.name);
                    setIsEditing(false);
                    return;
                  }
                  // A refused or failed rename keeps the editor open with what was typed.
                  if (await onRename(value.id, editName)) setIsEditing(false);
                }}
              />
              <IconButton
                aria-label={t('cancel')}
                icon={<CloseIcon />}
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditName(value.name);
                  setIsEditing(false);
                }}
              />
            </HStack>
          ) : (
            <Text fontWeight="semibold" color="fg" noOfLines={1}>
              {value.name}
            </Text>
          )}
        </HStack>

        {!isEditing && (
          <HStack spacing={1} flexShrink={0}>
            <IconButton
              aria-label={t('moveUp')}
              icon={<ChevronUpIcon />}
              size="sm"
              variant="ghost"
              isDisabled={index === 0}
              onClick={() => onReorder(index, -1)}
            />
            <IconButton
              aria-label={t('moveDown')}
              icon={<ChevronDownIcon />}
              size="sm"
              variant="ghost"
              isDisabled={index === total - 1}
              onClick={() => onReorder(index, 1)}
            />
            <IconButton
              aria-label={t('edit')}
              icon={<EditIcon />}
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditName(value.name);
                setIsEditing(true);
              }}
            />
            <IconButton
              aria-label={t('delete')}
              icon={<DeleteIcon />}
              size="sm"
              variant="ghost"
              colorScheme="red"
              onClick={() => onDelete(value.id)}
            />
          </HStack>
        )}
      </HStack>

      {/* Assigned categories */}
      <Box mt={3}>
        <Text fontSize="xs" color="fg.subtle" mb={2}>
          {t('assignCategories')}
        </Text>
        <Wrap spacing={2}>
          {value.category_ids.map((categoryId) => {
            const cat = categoryById.get(categoryId);
            return (
              <WrapItem key={categoryId}>
                <Tag borderRadius="full" variant="subtle" colorScheme="gray">
                  {cat && <Box w={2} h={2} borderRadius="full" bg={cat.color} mr={2} />}
                  <TagLabel>{cat ? shownName(cat, categories) : '—'}</TagLabel>
                  <TagCloseButton
                    onClick={() => removeCategory(categoryId)}
                    aria-label={t('removeCategory', {
                      name: cat ? shownName(cat, categories) : '—',
                    })}
                  />
                </Tag>
              </WrapItem>
            );
          })}
          <WrapItem>
            <Menu>
              <MenuButton
                as={Button}
                size="xs"
                variant="outline"
                leftIcon={<AddIcon />}
                isDisabled={unassigned.length === 0}
              >
                {value.category_ids.length === 0 ? t('assignFirst') : t('addCategory')}
              </MenuButton>
              <MenuList maxH="240px" overflowY="auto">
                {sortByCategoryName(unassigned, locale).map((cat) => (
                  <MenuItem key={cat.id} onClick={() => addCategory(cat.id)}>
                    <Box w={2.5} h={2.5} borderRadius="full" bg={cat.color} mr={2} />
                    {shownName(cat, categories)}
                  </MenuItem>
                ))}
              </MenuList>
            </Menu>
          </WrapItem>
        </Wrap>
        {value.category_ids.length === 0 && (
          <Text fontSize="xs" color="fg.subtle" mt={2}>
            {t('none')}
          </Text>
        )}
      </Box>
    </Box>
  );
}
