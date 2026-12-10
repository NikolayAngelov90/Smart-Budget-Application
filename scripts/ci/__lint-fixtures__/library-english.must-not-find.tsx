// MUST-NOT-FIND for the "Library English" selectors: the fixed forms, and our own
// components that happen to take isLoading. Requires 0 hits in every product
// directory. Not product code: never imported.
import { Button, CloseButton, IconButton, ModalCloseButton, Spinner } from '@chakra-ui/react';
import { LocalizedSpinner } from '@/components/common/LocalizedSpinner';

const OwnCard = ({ isLoading }: { isLoading: boolean }) => <p hidden={isLoading} />;

export function Fixture({ busy, name }: { busy: boolean; name: string }) {
  return (
    <div>
      <Spinner label={name} />
      <LocalizedSpinner size="xl" />
      <Button type="submit" />
      <Button isLoading={busy} spinner={<LocalizedSpinner />} />
      <IconButton isLoading={busy} spinner={<LocalizedSpinner />} aria-label={name} />
      <CloseButton aria-label={name} />
      <ModalCloseButton aria-label={name} />
      <OwnCard isLoading={busy} />
    </div>
  );
}
