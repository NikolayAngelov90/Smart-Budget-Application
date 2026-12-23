/**
 * HubRow, HubRowGroup and HubTile (17-3): a hub's topic is a real link whose name is what
 * it shows, with a loading state and a not-yet state (D4).
 */
import { render, screen, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { StarIcon } from '@chakra-ui/icons';
import { HubRow, HubRowGroup } from '../HubRow';
import { HubTile } from '../HubTile';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    key === 'tile.notYet' ? `Appears after ${String(params?.condition)}` : key,
}));

const wrap = (ui: React.ReactElement) => render(<ChakraProvider>{ui}</ChakraProvider>);

describe('HubRow', () => {
  it('is a link to its page, named by its title, description and value', () => {
    wrap(
      <HubRow
        href="/household/members"
        icon={StarIcon}
        title="Members"
        description="Who is in the household"
        value="2 members"
      />
    );
    const link = screen.getByRole('link', { name: /Members.*Who is in the household.*2 members/ });
    expect(link).toHaveAttribute('href', '/household/members');
  });

  it('while its value loads, shows a skeleton line instead of the value', () => {
    wrap(<HubRow href="/x" icon={StarIcon} title="Forecast" value="~1240 €" isLoading />);
    const link = screen.getByRole('link', { name: /Forecast/ });
    expect(within(link).queryByText('~1240 €')).not.toBeInTheDocument();
    expect(link.querySelector('.chakra-skeleton')).not.toBeNull();
  });

  it('not yet (D4): says when it will appear, instead of a value or a description', () => {
    wrap(
      <HubRow
        href="/insights/heatmap"
        icon={StarIcon}
        title="Heatmap"
        description="Daily spending"
        value="Wednesday"
        notYet="7 days of data"
      />
    );
    const link = screen.getByRole('link', { name: /Heatmap/ });
    expect(within(link).getByText('Appears after 7 days of data')).toBeInTheDocument();
    expect(within(link).queryByText('Wednesday')).not.toBeInTheDocument();
    expect(within(link).queryByText('Daily spending')).not.toBeInTheDocument();
    // Still a link: the page explains itself; greyed with colours, never opacity (17-2).
    expect(link).toHaveAttribute('href', '/insights/heatmap');
    expect(link).not.toHaveStyle({ opacity: '0.55' });
  });

  it('a row with no value and no description is the title alone', () => {
    wrap(<HubRow href="/x" icon={StarIcon} title="Spending" />);
    expect(screen.getByRole('link', { name: 'Spending' })).toBeInTheDocument();
  });

  it('HubRowGroup holds the rows in one card', () => {
    wrap(
      <HubRowGroup>
        <HubRow href="/a" icon={StarIcon} title="A" />
        <HubRow href="/b" icon={StarIcon} title="B" />
      </HubRowGroup>
    );
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/a', '/b']);
    expect(links[0]!.closest('.chakra-card')).toBe(links[1]!.closest('.chakra-card'));
  });
});

describe('HubTile', () => {
  it('is a link named by its title, value and caption', () => {
    wrap(
      <HubTile
        href="/insights/categories"
        title="Categories"
        value="Food · 240 €"
        caption="the most this month"
      />
    );
    const link = screen.getByRole('link', {
      name: /Categories.*Food · 240 €.*the most this month/,
    });
    expect(link).toHaveAttribute('href', '/insights/categories');
  });

  it('while its value loads, shows a skeleton line; the caption stays', () => {
    wrap(<HubTile href="/x" title="Budgets" value="1 over" caption="score 55" isLoading />);
    const link = screen.getByRole('link', { name: /Budgets/ });
    expect(within(link).queryByText('1 over')).not.toBeInTheDocument();
    expect(within(link).getByText('score 55')).toBeInTheDocument();
    expect(link.querySelector('.chakra-skeleton')).not.toBeNull();
  });

  it('not yet (D4): says when it will appear, and no value', () => {
    wrap(
      <HubTile
        href="/insights/seasonal"
        title="Seasons"
        value="January"
        caption="costliest month"
        notYet="6 months of data"
      />
    );
    const link = screen.getByRole('link', { name: /Seasons/ });
    expect(within(link).getByText('Appears after 6 months of data')).toBeInTheDocument();
    expect(within(link).queryByText('January')).not.toBeInTheDocument();
  });
});
