/**
 * The three tabs of Цели (17-8): links with their own addresses, one of them the current page.
 */
import { render, screen, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { NextIntlClientProvider } from 'next-intl';
import { usePathname } from 'next/navigation';
import { GoalsFrame } from '@/components/goals/GoalsFrame';
import bg from '../../../../messages/bg.json';

jest.mock('next/navigation', () => ({ usePathname: jest.fn() }));
// The setup file's stand-in returns keys; here the real texts.
jest.mock('next-intl', () => jest.requireActual('next-intl'));

const at = (pathname: string) => {
  (usePathname as jest.Mock).mockReturnValue(pathname);
  render(
    <NextIntlClientProvider locale="bg" messages={bg}>
      <ChakraProvider>
        <GoalsFrame>the tab</GoalsFrame>
      </ChakraProvider>
    </NextIntlClientProvider>
  );
  return within(screen.getByRole('navigation', { name: 'Цели' })).getAllByRole('link');
};

describe('GoalsFrame', () => {
  it.each([
    ['/goals', 'Цели'],
    ['/goals/wishlist', 'Желания'],
    ['/goals/what-if', 'Симулатор'],
  ])('on %s only „%s“ is the current page', (pathname, name) => {
    const links = at(pathname);
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Цели', '/goals'],
      ['Желания', '/goals/wishlist'],
      ['Симулатор', '/goals/what-if'],
    ]);
    expect(links.filter((a) => a.hasAttribute('aria-current')).map((a) => a.textContent)).toEqual([
      name,
    ]);
    expect(screen.getByRole('heading', { level: 1, name: 'Цели' })).toBeInTheDocument();
    expect(screen.getByText('the tab')).toBeInTheDocument();
  });
});
