// MUST-FIND for the "Library English" selectors (.eslintrc.json): words Chakra
// hard-codes. scripts/ci/lint.mjs requires exactly 8 hits here in every product
// directory. Not product code: never imported.
import {
  Button,
  CloseButton,
  DrawerCloseButton,
  IconButton,
  ModalCloseButton,
  PopoverCloseButton,
  Spinner,
  TagCloseButton,
} from '@chakra-ui/react';

export function Fixture({ busy, name }: { busy: boolean; name: string }) {
  return (
    <div>
      <Spinner size="xl" />
      <Button isLoading={busy} type="submit" />
      <IconButton isLoading aria-label={name} />
      <CloseButton size="sm" />
      <ModalCloseButton />
      <DrawerCloseButton />
      <PopoverCloseButton />
      <TagCloseButton onClick={() => undefined} />
    </div>
  );
}
