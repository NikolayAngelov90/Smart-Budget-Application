/**
 * CategoryModal — first tests for this component.
 *
 * It sat at 0% coverage while being one of only two modals in the app that go
 * full-bleed on mobile, and hp-11 changed its chrome: safe-area insets on the
 * content box, a 44px close button offset below the notch, and a header column
 * reserved for it.
 *
 * The source-level sweep (src/__tests__/modal-safe-area-sweep.test.ts) pins the
 * PROPS, because jsdom has no layout engine and cannot tell you where anything
 * rendered. These tests cover what jsdom CAN see: that the component renders in
 * both modes, that the close affordance exists and is reachable, and that
 * dismissal is wired. Between them the file stops being untested.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChakraProvider } from '@chakra-ui/react';
import { CategoryModal } from '../CategoryModal';
import { asStoredName } from '@/lib/categories/categoryName';

let mockLocale = 'en';
jest.mock('next-intl', () => ({
  useLocale: () => mockLocale,
  useTranslations: () => (key: string, params?: Record<string, unknown>) => {
    const t: Record<string, string> = {
      addCategory: 'Add Category',
      editCategory: 'Edit Category',
      categoryName: 'Name',
      cancel: 'Cancel',
      save: 'Save',
      // names namespace (the shared name rule, spec-cyrillic-names)
      empty: 'Enter a name.',
      invalidCharacters: 'Use only letters, digits, spaces and these signs',
      tooLong: 'Use at most {max} characters.',
    };
    return (t[key] ?? key).replace('{max}', String(params?.max ?? '{max}'));
  },
}));

jest.mock('@/lib/hooks/useHousehold', () => ({
  useHousehold: () => ({ household: null, isLoading: false, error: null }),
}));

const renderModal = (props: Partial<React.ComponentProps<typeof CategoryModal>> = {}) =>
  render(
    <ChakraProvider>
      <CategoryModal isOpen onClose={jest.fn()} {...props} />
    </ChakraProvider>
  );

describe('CategoryModal', () => {
  it('renders the add-mode title when not editing', () => {
    renderModal();
    expect(screen.getByText('Add Category')).toBeInTheDocument();
  });

  it('renders the edit-mode title when editing', () => {
    renderModal({
      editMode: true,
      category: {
        id: 'cat-1',
        user_id: 'user-1',
        name: 'Dining',
        color: '#ff0000',
        icon: null,
        is_default: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      } as never,
    });
    expect(screen.getByText('Edit Category')).toBeInTheDocument();
  });

  it('renders nothing when closed', () => {
    renderModal({ isOpen: false });
    expect(screen.queryByText('Add Category')).not.toBeInTheDocument();
  });

  it('exposes a close control and calls onClose when it is used', async () => {
    const onClose = jest.fn();
    renderModal({ onClose });

    // Chakra labels ModalCloseButton "Close" by default. hp-11 gave it explicit
    // 44px minimums and a safe-area offset; those are sizes jsdom cannot
    // measure, so this asserts the control is present and wired, and the sweep
    // asserts the props.
    const close = screen.getByRole('button', { name: /close/i });
    await userEvent.click(close);
    expect(onClose).toHaveBeenCalled();
  });
});

// spec-cyrillic-names: the form accepts names in any script and sends them
// normalised; what the shared rule refuses is shown, translated, and not sent.
describe('CategoryModal - names in any script', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ data: { id: 'c1', name: 'x', color: '#4299e1', type: 'expense' } }),
    });
    global.fetch = fetchMock as never;
  });

  const submit = async (name: string) => {
    const view = renderModal();
    fireEvent.change(screen.getByPlaceholderText('categoryNamePlaceholder'), {
      target: { value: name },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    return view;
  };
  const sentName = () => JSON.parse(fetchMock.mock.calls[0]![1].body).name;

  it.each(['Храна', 'Сметки за ток', 'Дрехи & обувки', 'Кафе (вкъщи)', 'Café Кафе 2'])(
    'accepts %s and sends it as typed',
    async (name) => {
      await submit(name);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(sentName()).toBe(name);
    }
  );

  it('sends the name NORMALISED: trimmed, spaces collapsed, NFC', async () => {
    const first = await submit('  Храна   за  дома ');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sentName()).toBe('Храна за дома');

    fetchMock.mockClear();
    first.unmount();
    await submit('Чай'.normalize('NFD'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sentName()).toBe('Чай');
  });

  it.each([
    ['a zero-width space', 'Хра\u200Bна', 'Use only letters, digits, spaces and these signs'],
    ['a control character', 'Хра\u0007на', 'Use only letters, digits, spaces and these signs'],
    ['only spaces', '   ', 'Enter a name.'],
    // The CATEGORY limit: a form wired to another field would show another number.
    ['a name past 100 characters', 'ж'.repeat(101), 'Use at most 100 characters.'],
  ])('refuses %s: the translated message, and nothing is sent', async (_label, name, message) => {
    await submit(name);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// The server refuses a non-admin's `name` and a non-owner's `visibility_level`
// whenever the field is PRESENT (shared-category-permissions.test.ts). The form
// used to send both every time, so an admin could not rename another member's
// shared category and a member could not recolour one.
describe('editing a shared category sends only what changed', () => {
  const SHARED = {
    id: 'cat-1',
    user_id: 'someone-else',
    household_id: 'hh-1',
    visibility_level: 'category_only',
    name: asStoredName('Groceries'),
    color: '#4299e1',
    type: 'expense',
    is_predefined: false,
    created_at: '2026-01-01',
  } as NonNullable<React.ComponentProps<typeof CategoryModal>['category']>;
  const sent = async () => {
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    return JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
  };
  beforeEach(() => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: SHARED }),
    })) as unknown as typeof fetch;
    renderModal({ editMode: true, category: SHARED });
  });

  it('a new colour: the colour alone', async () => {
    fireEvent.submit(document.querySelector('form')!);
    expect(await sent()).toEqual({ color: '#4299e1' });
  });

  it('a new name: no visibility with it', async () => {
    fireEvent.change(screen.getByDisplayValue('Groceries'), { target: { value: 'Food' } });
    fireEvent.submit(document.querySelector('form')!);
    expect(await sent()).toEqual({ color: '#4299e1', name: 'Food' });
  });

  it('a new visibility: no name with it', async () => {
    const select = [...document.querySelectorAll('select')].find(
      (s) => s.value === 'category_only'
    )!;
    fireEvent.change(select, { target: { value: 'private' } });
    fireEvent.submit(document.querySelector('form')!);
    expect(await sent()).toEqual({ color: '#4299e1', visibility_level: 'private' });
  });
});

// "Savings" that our code made is shown translated (Phase D). The form holds what the
// person sees; saving it untouched must not store the translation.
describe('editing a category whose name is shown translated', () => {
  const SAVINGS = {
    id: 'cat-2',
    user_id: 'me',
    name: asStoredName('Savings'),
    system_key: 'savings',
    color: '#4299e1',
    type: 'expense',
    is_predefined: false,
    created_at: '2026-01-01',
  } as NonNullable<React.ComponentProps<typeof CategoryModal>['category']>;
  beforeEach(() => {
    mockLocale = 'bg';
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: SAVINGS }),
    })) as unknown as typeof fetch;
    renderModal({ editMode: true, category: SAVINGS });
  });
  afterEach(() => {
    mockLocale = 'en';
  });

  it.each([
    ['only the colour is sent when the name is left alone', null, { color: '#4299e1' }],
    ['a name the person types is sent', 'Пенсия', { color: '#4299e1', name: 'Пенсия' }],
  ])('%s', async (_what, typed, expected) => {
    const field = screen.getByDisplayValue('Спестявания');
    if (typed) fireEvent.change(field, { target: { value: typed } });
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual(expected);
  });
});

describe('the colour picker says which colour is chosen (17-2)', () => {
  const swatches = () =>
    screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed'));

  it('one swatch of the 12 is pressed, and the press follows a click', () => {
    renderModal();
    expect(swatches()).toHaveLength(12);
    expect(swatches().filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    expect(swatches()[0]).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(swatches()[3]!);
    expect(swatches()[3]).toHaveAttribute('aria-pressed', 'true');
    expect(swatches()[0]).toHaveAttribute('aria-pressed', 'false');
  });

  it('a stored colour in capitals still marks its swatch', () => {
    renderModal({
      editMode: true,
      category: {
        id: 'cat-1',
        user_id: 'user-1',
        name: asStoredName('Dining'),
        color: '#F56565',
        icon: null,
        is_default: false,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      } as never,
    });
    const pressed = swatches().filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
    expect(swatches().indexOf(pressed[0]!)).toBe(1); // #f56565, the second preset
  });

  it('the preview of the chosen colour is an image with a name (a div may not carry one)', () => {
    renderModal();
    expect(screen.getByRole('img', { name: 'selectedColorPreview' })).toBeInTheDocument();
  });
});
