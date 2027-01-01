/**
 * The way back at the top of a page (17-12). The installed app on an iPhone has no browser back
 * button, so a page that opens from home and has no tab of its own needs one on a phone; from `md`
 * up the sidebar lists the page.
 */
import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { BackLink } from '../BackLink';

/** What the link's `display` is from 768 px up, from the rules that match it. */
const displayFromMd = (el: Element) =>
  [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .filter((r): r is CSSMediaRule => 'media' in r && /min-width: ?48em/.test(r.cssText))
    .flatMap((r) => [...r.cssRules] as CSSStyleRule[])
    .filter((r) => el.matches(r.selectorText))
    .map((r) => r.style.display)
    .at(-1);

it.each([
  [true, 'none'],
  [false, undefined],
])('phoneOnly %s: shown on a phone, from md up display %s', (phoneOnly, fromMd) => {
  render(
    <ChakraProvider>
      <BackLink href="/dashboard" label="Dashboard" phoneOnly={phoneOnly} />
    </ChakraProvider>
  );
  const link = screen.getByRole('link', { name: 'Dashboard' });
  expect(link).toHaveAttribute('href', '/dashboard');
  expect(link).toHaveStyle({ display: 'inline-flex', 'min-height': '44px' });
  expect(displayFromMd(link)).toBe(fromMd);
});

/** Where each page without a tab goes back to on a phone (Niki, 2027-01-01). */
it.each([
  ['insights', '/dashboard'],
  ['budgets', '/dashboard'],
  ['categories', '/insights/categories'],
])('/%s goes back to %s, on a phone only', (page, href) => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'app', page, 'page.tsx'),
    'utf8'
  );
  const [tag] = source.match(/<BackLink[^>]*>/) ?? [];
  expect(tag).toContain(`href="${href}"`);
  expect(tag).toContain('phoneOnly');
});
