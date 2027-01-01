/**
 * The household sub-pages' gate with the REAL useHousehold (2027-01-02). sub-routes.test.tsx mocks
 * the hook, and its "a read is under way" is not what SWR gives inside an open app: there the first
 * render has the saved answer and nothing under way, and a member was sent back on it.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { SWRConfig, type Cache } from 'swr';
import bg from '../../../../messages/bg.json';
import { HouseholdSubPage } from '@/components/household/HouseholdSubPage';

jest.unmock('next-intl');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');
const mockReplace = jest.fn();
const mockRouter = { replace: mockReplace };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

const NONE = { data: null };
const MEMBER = { data: { id: 'h', name: 'Home', role: 'member' } };

/** Opens a sub-page with `saved` in the store; the server answers `answer` (null: it fails). */
function open(saved: object | undefined, answer: object | null) {
  const store = new Map();
  if (saved) store.set('/api/households', { data: saved, isLoading: false, isValidating: false });
  global.fetch = jest.fn(async () => ({ ok: !!answer, json: async () => answer })) as never;
  render(
    <NextIntlClientProvider locale="bg" messages={bg}>
      <ChakraProvider>
        <SWRConfig value={{ provider: () => store as Cache, shouldRetryOnError: false }}>
          <HouseholdSubPage titleKey="goalsTitle">
            <p>the page</p>
          </HouseholdSubPage>
        </SWRConfig>
      </ChakraProvider>
    </NextIntlClientProvider>
  );
}

beforeEach(() => jest.clearAllMocks());

it('the saved copy says "no household", but they joined on another device: stays, one read', async () => {
  open(NONE, MEMBER);
  expect(await screen.findByText('the page')).toBeInTheDocument();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

it.each([
  ['the saved copy and the server agree', NONE],
  ['nothing saved', undefined],
])('in no household (%s): sent back, after one read', async (_, saved) => {
  open(saved, NONE);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/household'));
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

it.each([
  ['nothing saved', undefined],
  ['saved "no household"', NONE],
])('the read fails (%s): says so in Bulgarian, and stays', async (_, saved) => {
  open(saved, null);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Домакинството не можа да се зареди. Моля, опреснете.'
  );
  expect(mockReplace).not.toHaveBeenCalled();
});
