/**
 * 17-8: each tab of Goals is its own page. It shows its own part and nothing of the other tabs,
 * and the browser tab carries its name.
 */
import { render, screen } from '@testing-library/react';
import bg from '@/../messages/bg.json';

jest.mock('next-intl/server', () => ({
  getTranslations: async (namespace: 'goals') => (key: string) =>
    key
      .split('.')
      .reduce<unknown>(
        (at, part) => (at as Record<string, unknown>)[part],
        jest.requireActual('@/../messages/bg.json')[namespace]
      ),
}));
jest.mock('@/components/goals/WhatIfSimulator', () => ({
  WhatIfSimulator: () => <p>the simulator</p>,
}));
jest.mock('@/components/goals/WishlistSection', () => ({
  WishlistSection: () => <p>the wishes</p>,
}));
jest.mock('@/components/goals/GoalsFrame', () => ({
  GoalsFrame: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));
jest.mock('@/components/layout/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

import GoalsLayout, { generateMetadata as layoutTitle } from '@/app/goals/layout';
import WhatIfPage, { generateMetadata as whatIfTitle } from '@/app/goals/what-if/page';
import WishlistPage, { generateMetadata as wishlistTitle } from '@/app/goals/wishlist/page';

it('Желания shows the wishes alone, under its own name', async () => {
  render(<WishlistPage />);
  expect(screen.getByText('the wishes')).toBeInTheDocument();
  expect(screen.queryByText('the simulator')).not.toBeInTheDocument();
  expect(await wishlistTitle()).toEqual({ title: bg.goals.tab.wishlist });
});

it('Симулатор shows the simulator alone, under its own name', async () => {
  render(<WhatIfPage />);
  expect(screen.getByText('the simulator')).toBeInTheDocument();
  expect(screen.queryByText('the wishes')).not.toBeInTheDocument();
  expect(await whatIfTitle()).toEqual({ title: bg.goals.tab.whatIf });
});

it('every tab is inside the app and the frame with the tabs', async () => {
  render(
    <GoalsLayout>
      <p>a tab</p>
    </GoalsLayout>
  );
  const tab = screen.getByText('a tab');
  expect(tab.closest('section')).not.toBeNull();
  expect(tab.closest('main')).not.toBeNull();
  expect(await layoutTitle()).toEqual({ title: bg.goals.title });
});
