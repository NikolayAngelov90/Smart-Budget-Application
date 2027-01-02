/**
 * BottomNav Component Tests
 * Story 10-8: Mobile-Optimized Touch UI
 * AC-10.8.11: Unit/component tests for bottom nav rendering, Add tab modal trigger, touch target sizes
 */

import { render, screen, fireEvent } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import * as nextNavigation from 'next/navigation';
import { BottomNav } from '../BottomNav';
import { Sidebar } from '../Sidebar';

// Mock next/navigation
jest.mock('next/navigation', () => ({
  usePathname: jest.fn(() => '/dashboard'),
}));

// Mock next/link — forward all props so Chakra can pass aria-current etc. to the DOM
jest.mock('next/link', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const MockLink = ({ children, href, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  );
  MockLink.displayName = 'MockLink';
  return MockLink;
});

const mockUsePathname = nextNavigation.usePathname as jest.Mock;

const renderWithChakra = (component: React.ReactElement) =>
  render(<ChakraProvider>{component}</ChakraProvider>);

describe('BottomNav', () => {
  const onAddClick = jest.fn();

  beforeEach(() => {
    onAddClick.mockClear();
    // Reset pathname to /dashboard
    mockUsePathname.mockReturnValue('/dashboard');
  });

  it('five places, in Niki’s order (17-12): Dashboard, Transactions, Add, Goals, Household', () => {
    renderWithChakra(<BottomNav onAddClick={onAddClick} />);
    const bar = screen.getByRole('navigation');
    expect([...bar.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'Dashboard',
      'Transactions',
      'Add',
      'Goals',
      'Household',
    ]);
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/dashboard',
      '/transactions',
      '/goals',
      '/household',
    ]);
    // The + is the only button: no "More", nothing that opens a sheet.
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  // page -> the lit tab, and whether that tab IS the page.
  it.each([
    ['/dashboard', '/dashboard', true],
    ['/transactions', '/transactions', true],
    ['/goals', '/goals', true],
    ['/goals/wishlist', '/goals', false],
    ['/goals/what-if', '/goals', false],
    ['/household', '/household', true],
    ['/household/members', '/household', false],
    ['/insights', '/dashboard', false],
    ['/insights/categories', '/dashboard', false],
    ['/budgets', '/dashboard', false],
    ['/categories', null, false],
    ['/settings', null, false],
    ['/settings/account', null, false],
    ['/goals-archive', null, false], // a longer name is not a page of Goals
  ])('%s: lit %s, aria-current %s', (page, lit, exact) => {
    mockUsePathname.mockReturnValue(page);
    renderWithChakra(<BottomNav onAddClick={onAddClick} />);
    const links = screen.getAllByRole('link');
    const hrefs = (attribute: string) =>
      links.filter((a) => a.hasAttribute(attribute)).map((a) => a.getAttribute('href'));
    expect(hrefs('data-active')).toEqual(lit ? [lit] : []);
    expect(hrefs('aria-current')).toEqual(exact ? [lit] : []);
  });

  it('five places of equal width, each a cell of its own (Niki, 2027-01-02)', () => {
    renderWithChakra(<BottomNav onAddClick={onAddClick} />);
    const cells = screen.getByRole('link', { name: 'Goals' }).parentElement!;
    expect(cells).toHaveStyle({ 'grid-template-columns': 'repeat(5, minmax(max-content, 1fr))' });
    expect(cells.children).toHaveLength(5);
  });

  it('a label grows with the text size only as far as it fits', () => {
    renderWithChakra(<BottomNav onAddClick={onAddClick} />);
    const css = [...document.styleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText));
    const label = screen.getByText('Household').className.split(' ').pop()!;
    expect(css.filter((rule) => rule.includes(label)).join()).toMatch(
      /font-size: min\(var\(--chakra-fontSizes-2xs\), 3\.4vw\)/
    );
  });

  it('touch targets of at least 48 px, and labels on one line', () => {
    renderWithChakra(<BottomNav onAddClick={onAddClick} />);
    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveStyle({ 'min-height': '48px', 'min-width': '48px' });
      expect(link.querySelector('p')).toHaveStyle({ 'white-space': 'nowrap' });
    }
    expect(screen.getByRole('button')).toHaveStyle({ 'min-height': '54px' });
  });

  it('calls onAddClick when the Add button is tapped', () => {
    renderWithChakra(<BottomNav onAddClick={onAddClick} />);

    const addButton = screen.getByRole('button', { name: /add transaction/i });
    fireEvent.click(addButton);

    expect(onAddClick).toHaveBeenCalledTimes(1);
  });

  it('renders the nav landmark with accessible label', () => {
    renderWithChakra(<BottomNav onAddClick={onAddClick} />);
    const nav = screen.getByRole('navigation', { name: /mobile navigation/i });
    expect(nav).toBeInTheDocument();
  });

  it('the Add tab button has aria-label "Add transaction"', () => {
    renderWithChakra(<BottomNav onAddClick={onAddClick} />);

    const addButton = screen.getByRole('button', { name: /add transaction/i });
    expect(addButton).toBeInTheDocument();
    expect(addButton).toHaveAttribute('aria-label', 'Add transaction');
  });

  it('the same icons as the desktop sidebar', () => {
    const drawn = (ui: React.ReactElement) => {
      const { container, unmount } = renderWithChakra(ui);
      const icons = Object.fromEntries(
        [...container.querySelectorAll('a')].map((a) => [
          a.getAttribute('href'),
          a.querySelector('svg')!.innerHTML,
        ])
      );
      unmount();
      return icons;
    };
    const bar = drawn(<BottomNav onAddClick={onAddClick} />);
    const sidebar = drawn(<Sidebar />);
    expect(Object.keys(bar)).toHaveLength(4);
    expect(sidebar).toMatchObject(bar);
    // Every place has its own.
    expect(new Set(Object.values(sidebar)).size).toBe(Object.keys(sidebar).length);
  });
});
