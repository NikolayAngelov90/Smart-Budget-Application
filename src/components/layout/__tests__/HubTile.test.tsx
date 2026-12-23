/**
 * HubTile (17-3): a hub's topic as a tile, a real link named by what it shows, with a loading
 * state and a not-yet state (D4).
 */
import { render, screen, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { StarIcon } from '@chakra-ui/icons';
import { HubTile } from '../HubTile';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    key === 'tile.notYet' ? `Appears after ${String(params?.condition)}` : key,
}));

const wrap = (ui: React.ReactElement) => render(<ChakraProvider>{ui}</ChakraProvider>);

describe('HubTile', () => {
  it('is a link named by its title, value and description, with its icon', () => {
    const { container } = wrap(
      <HubTile
        href="/insights/categories"
        icon={StarIcon}
        title="Categories"
        value="Food · 240 €"
        description="the most this month"
      />
    );
    const link = screen.getByRole('link', {
      name: /Categories.*Food · 240 €.*the most this month/,
    });
    expect(link).toHaveAttribute('href', '/insights/categories');
    expect(container.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2); // icon + chevron
  });

  it('while its value loads, shows a skeleton line; the description stays', () => {
    wrap(<HubTile href="/x" title="Budgets" value="1 over" description="score 55" isLoading />);
    const link = screen.getByRole('link', { name: /Budgets/ });
    expect(within(link).queryByText('1 over')).not.toBeInTheDocument();
    expect(within(link).getByText('score 55')).toBeInTheDocument();
    expect(link.querySelector('.chakra-skeleton')).not.toBeNull();
  });

  it('not yet (D4): says when it will appear, no value, never faded', () => {
    wrap(
      <HubTile
        href="/insights/seasonal"
        title="Seasons"
        value="January"
        description="costliest month"
        notYet="6 months of data"
      />
    );
    const link = screen.getByRole('link', { name: /Seasons/ });
    expect(within(link).getByText('Appears after 6 months of data')).toBeInTheDocument();
    expect(within(link).queryByText('January')).not.toBeInTheDocument();
    for (const el of [link, ...link.querySelectorAll<HTMLElement>('*')]) {
      const opacity = getComputedStyle(el).opacity;
      expect(opacity === '' || Number(opacity) >= 1).toBe(true);
    }
  });

  it('an empty condition is not "not yet"', () => {
    wrap(<HubTile href="/x" title="Seasons" value="January" notYet="" />);
    expect(screen.getByText('January')).toBeInTheDocument();
  });
});
