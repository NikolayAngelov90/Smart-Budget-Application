/**
 * HubRow and HubRowGroup (17-3): a hub's topic is a real link whose name is what it shows,
 * with a loading state and a not-yet state (D4).
 */
import { render, screen, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { StarIcon } from '@chakra-ui/icons';
import { HubRow, HubRowGroup } from '../HubRow';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    key === 'tile.notYet' ? `Appears after ${String(params?.condition)}` : key,
}));

const wrap = (ui: React.ReactElement) => render(<ChakraProvider>{ui}</ChakraProvider>);

/** No element of `root`, itself included, is faded: a faded row fails 4.5:1 (17-2). */
const noOpacity = (root: HTMLElement) => {
  for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    const opacity = getComputedStyle(el).opacity;
    expect(opacity === '' || Number(opacity) >= 1).toBe(true);
  }
};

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

  it('the description stays on one line: the clamp needs -webkit-box, not block', () => {
    wrap(
      <HubRow href="/x" icon={StarIcon} title="Account" description="Picture, name and email" />
    );
    expect(screen.getByText('Picture, name and email')).toHaveStyle({ display: '-webkit-box' });
  });

  it('descriptionOnPhone={false}: no description on a phone (Niki, 2026-12-23), one line above', () => {
    wrap(
      <HubRow
        href="/household/members"
        icon={StarIcon}
        title="Members"
        description="Who is in the household"
        descriptionOnPhone={false}
      />
    );
    // jsdom applies no media query, so this is the phone (base) value.
    expect(screen.getByText('Who is in the household')).toHaveStyle({ display: 'none' });
  });

  it("valuePosition='below': a sentence value on its own line under the title, still in the link's name", () => {
    wrap(
      <HubRow
        href="/insights/forecast"
        title="Forecast"
        value="~1240 € in expenses for the whole month"
        description="not shown when the value takes the line"
        valuePosition="below"
      />
    );
    const link = screen.getByRole('link', {
      name: /Forecast.*~1240 € in expenses for the whole month/,
    });
    const title = within(link).getByText('Forecast');
    const value = within(link).getByText('~1240 € in expenses for the whole month');
    expect(title.parentElement).toBe(value.parentElement); // the same column, under the title
    expect(
      within(link).queryByText('not shown when the value takes the line')
    ).not.toBeInTheDocument();
  });

  it("valuePosition='wrap': beside the title, or under it when both do not fit (360 px, 17-7)", () => {
    wrap(
      <HubRow
        href="/x"
        title="Sharing & transparency"
        description="What the others see"
        value="Roommates"
        valuePosition="wrap"
      />
    );
    const line = screen.getByText('Roommates').parentElement!;
    expect(line).toHaveStyle({ 'flex-wrap': 'wrap' });
    const title = screen.getByText('Sharing & transparency');
    expect(line).toContainElement(title);
    // A long title takes a second line („Споделяне и…“ was cut off at 360 px).
    expect(title).toHaveStyle({ '--chakra-line-clamp': '2' });
    // …and so does a description, next to a value at 1024 px.
    expect(screen.getByText('What the others see')).toHaveStyle({ '--chakra-line-clamp': '2' });
  });

  it("valuePosition='wrap', narrower than 430 px: every value under its title (2027-01-01)", () => {
    const narrow = (el: Element) =>
      [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .filter((r): r is CSSMediaRule => 'media' in r && /max-width: ?429px/.test(r.cssText))
        .flatMap((r) => [...r.cssRules] as CSSStyleRule[])
        .filter((r) => el.matches(r.selectorText))
        .map((r) => /flex-basis: ?100%/.test(r.cssText) && /text-align: ?left/.test(r.cssText));
    wrap(
      <>
        <HubRow href="/a" title="Shared goals" value="1 goal" valuePosition="wrap" />
        <HubRow href="/b" title="Members" value="" isLoading valuePosition="wrap" />
        <HubRow href="/c" title="Language" value="English" />
      </>
    );
    expect(narrow(screen.getByText('1 goal'))).toEqual([true]);
    expect(narrow(document.querySelector('.chakra-skeleton')!.parentElement!)).toEqual([true]);
    expect(narrow(screen.getByText('English'))).toEqual([]);
  });

  it('by default a row stays on one line: the title is clamped, the value does not wrap', () => {
    wrap(<HubRow href="/x" title="Notifications" description="Push" value="On" />);
    expect(screen.getByText('Push')).toHaveStyle({ '--chakra-line-clamp': '1' });
    expect(screen.getByText('Notifications')).toHaveStyle({ '--chakra-line-clamp': '1' });
    expect(screen.getByText('On').parentElement).not.toHaveStyle({ 'flex-wrap': 'wrap' });
  });

  it('while its value loads, shows a skeleton line instead of the value', () => {
    wrap(<HubRow href="/x" icon={StarIcon} title="Forecast" value="~1240 €" isLoading />);
    const link = screen.getByRole('link', { name: /Forecast/ });
    expect(within(link).queryByText('~1240 €')).not.toBeInTheDocument();
    expect(link.querySelector('.chakra-skeleton')).not.toBeNull();
  });

  it('not yet (D4): says when it will appear, instead of a value or a description, never faded', () => {
    wrap(
      <HubRow
        href="/insights/heatmap"
        icon={StarIcon}
        title="Heatmap"
        description="Daily spending"
        value="Wednesday"
        isLoading
        notYet="7 days of data"
      />
    );
    const link = screen.getByRole('link', { name: /Heatmap/ });
    expect(within(link).getByText('Appears after 7 days of data')).toBeInTheDocument();
    expect(within(link).queryByText('Wednesday')).not.toBeInTheDocument();
    expect(within(link).queryByText('Daily spending')).not.toBeInTheDocument();
    expect(link.querySelector('.chakra-skeleton')).toBeNull();
    // Still a link: the page explains itself.
    expect(link).toHaveAttribute('href', '/insights/heatmap');
    noOpacity(link);
  });

  it('an empty condition is not "not yet" (it would read "Appears after ")', () => {
    wrap(<HubRow href="/x" icon={StarIcon} title="Seasons" value="January" notYet="  " />);
    expect(screen.getByText('January')).toBeInTheDocument();
    expect(screen.queryByText(/Appears after/)).not.toBeInTheDocument();
  });

  it('a row may be its title alone (the household spending row: no value, on a phone no description)', () => {
    wrap(<HubRow href="/household/spending" icon={StarIcon} title="Spending" />);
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

  it('an empty HubRowGroup renders nothing, not an empty card', () => {
    const { container } = wrap(<HubRowGroup>{[]}</HubRowGroup>);
    expect(container.querySelector('.chakra-card')).toBeNull();
  });
});
