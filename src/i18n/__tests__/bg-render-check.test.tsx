/**
 * THE BULGARIAN RENDER CHECK (Phase B, PR 2).
 *
 * The lint rule in .eslintrc.json stops literal text in JSX, attributes and
 * toasts. It cannot see a string held in a variable or in state and rendered
 * later, a message key missing from bg.json, or an English value pasted into
 * bg.json. This check sees all three, because it reads what a person actually
 * gets: each sign-in page is rendered through the REAL next-intl provider with
 * the REAL bg.json, driven into the states a person reaches (validation errors,
 * the strength meter, the sent and expired states, the toasts), and every Latin
 * word in the text, the readable attributes and the toasts fails it, except the
 * few that are Latin in Bulgarian too.
 *
 * Its must-finds plant an English word in the Bulgarian messages, in an
 * attribute and in a toast, and require the check to report exactly that word.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { useToast } from '@chakra-ui/react';
import { useRouter, useSearchParams } from 'next/navigation';
import bg from '../../../messages/bg.json';
import { createSupabaseMock } from '@/test-utils/supabaseChain';
import { latinWords as scan } from '@/test-utils/latinWords';

// The real provider and t(), not the English stub in jest.setup.js.
jest.unmock('next-intl');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { NextIntlClientProvider } = require('next-intl') as typeof import('next-intl');

const db = createSupabaseMock({ user: null });
const auth = db.client.auth;
auth.signInWithPassword = jest.fn();
auth.signUp = jest.fn();
auth.signInWithOAuth = jest.fn();
auth.resetPasswordForEmail = jest.fn();
auth.updateUser = jest.fn();
auth.signOut = jest.fn().mockResolvedValue({ error: null });
auth.onAuthStateChange = jest.fn(() => ({
  data: { subscription: { unsubscribe: jest.fn() } },
}));
jest.mock('@/lib/supabase/client', () => ({ createClient: () => db.client }));

/* eslint-disable import/first */
import LoginPage from '@/app/(auth)/login/page';
import SignupPage from '@/app/(auth)/signup/page';
import ForgotPasswordPage from '@/app/(auth)/forgot-password/page';
import ResetPasswordPage from '@/app/(auth)/reset-password/page';
import VerifyEmailPage from '@/app/(auth)/verify-email/page';
import Home from '@/app/page';
import { InactivityWarningModal } from '@/components/common/InactivityWarningModal';
import { ConfirmRevokeSessionModal } from '@/components/settings/ConfirmRevokeSessionModal';
import { ActiveDevicesSection } from '@/components/settings/ActiveDevicesSection';
import { SwipeableRow } from '@/components/transactions/SwipeableRow';
import { InsightErrorBoundary } from '@/components/insights/InsightErrorBoundary';
import { ContributionModal } from '@/components/goals/ContributionModal';
/* eslint-enable import/first */

type Messages = typeof bg;

const toasts: Array<{ title?: unknown; description?: unknown }> = [];

function renderBg(ui: React.ReactElement, messages: Messages = bg) {
  return render(
    <NextIntlClientProvider locale="bg" messages={messages} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>
  );
}

/** Every Latin word on the page, its readable attributes and its toasts. */
const latinWords = (root: HTMLElement): string[] =>
  scan(
    root,
    toasts.flatMap((t) => [String(t.title ?? ''), String(t.description ?? '')])
  );

function input(container: HTMLElement, id: string): HTMLInputElement {
  const el = container.querySelector<HTMLInputElement>(`#${id}`);
  if (!el) throw new Error(`no #${id}`);
  return el;
}

/**
 * Waits for an element by id, NOT for its Bulgarian text: if a page put an
 * English message back, the red must be the English word, not "not found".
 */
async function shown(container: HTMLElement, id: string): Promise<void> {
  await waitFor(() => expect(container.querySelector(`#${id}`)).not.toBeNull());
}

function form(container: HTMLElement): HTMLFormElement {
  const el = container.querySelector('form');
  if (!el) throw new Error('no form');
  return el;
}

beforeEach(() => {
  jest.clearAllMocks();
  toasts.length = 0;
  (useToast as jest.Mock).mockReturnValue(
    jest.fn((opts: { title?: unknown; description?: unknown }) => toasts.push(opts))
  );
  (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams());
  // The global router stub has no refresh(); a successful sign-in calls it, and
  // its TypeError would surface as a third, unrelated toast.
  (useRouter as jest.Mock).mockReturnValue({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    refresh: jest.fn(),
  });
  auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
});

describe('Bulgarian render check: the sign-in pages show no English', () => {
  it('login: the form, a validation error, a refused sign-in and a successful one', async () => {
    const { container } = renderBg(<LoginPage />);
    expect(latinWords(container)).toEqual([]);

    fireEvent.submit(form(container));
    await shown(container, 'email-error');
    expect(latinWords(container)).toEqual([]);

    fireEvent.change(input(container, 'email'), { target: { value: 'x' } });
    fireEvent.change(input(container, 'password'), { target: { value: 'p' } });
    fireEvent.submit(form(container));
    await shown(container, 'email-error');
    expect(latinWords(container)).toEqual([]);

    auth.signInWithPassword.mockResolvedValueOnce({ error: { message: 'Email not confirmed' } });
    fireEvent.change(input(container, 'email'), { target: { value: 'a@b.bg' } });
    fireEvent.submit(form(container));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]?.description).toBe(bg.auth.verifyEmailFirst);
    toasts.length = 0;

    auth.signInWithPassword.mockResolvedValueOnce({
      error: { message: 'Invalid login credentials' },
    });
    fireEvent.change(input(container, 'email'), { target: { value: 'a@b.bg' } });
    fireEvent.submit(form(container));
    await waitFor(() => expect(toasts).toHaveLength(1));

    auth.signInWithPassword.mockResolvedValueOnce({ error: null });
    fireEvent.submit(form(container));
    await waitFor(() => expect(toasts).toHaveLength(2));
    expect(toasts[1]?.title).toBe(bg.auth.welcomeBackTitle);
    expect(latinWords(container)).toEqual([]);
  });

  it('signup: the form, the strength meter, the zod messages and a taken email', async () => {
    const { container } = renderBg(<SignupPage />);
    expect(latinWords(container)).toEqual([]);

    fireEvent.change(input(container, 'email'), { target: { value: 'x' } });
    fireEvent.change(input(container, 'password'), { target: { value: 'abc' } });
    fireEvent.change(input(container, 'confirmPassword'), { target: { value: 'abd' } });
    await shown(container, 'password-error');
    await shown(container, 'email-error');
    expect(screen.getAllByText(/Сила на паролата: слаба/).length).toBeGreaterThan(0);
    expect(latinWords(container)).toEqual([]);

    // Cyrillic letters are letters: „Парола1234“ lacks only a special character.
    fireEvent.change(input(container, 'password'), { target: { value: 'Парола1234' } });
    expect(await screen.findByText(bg.auth.passwordNeedsSpecial)).toBeInTheDocument();
    expect(latinWords(container)).toEqual([]);

    fireEvent.change(input(container, 'email'), { target: { value: 'a@b.bg' } });
    fireEvent.change(input(container, 'password'), { target: { value: 'Strong1!pass' } });
    fireEvent.change(input(container, 'confirmPassword'), { target: { value: 'Strong1!pass' } });
    auth.signUp.mockResolvedValueOnce({ error: { message: 'User already registered' } });
    await waitFor(() => expect(container.querySelector('#password-error')).toBeNull());
    fireEvent.submit(form(container));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]?.title).toBe(bg.auth.emailTakenTitle);

    // A Cyrillic password the server refuses: the reason in Bulgarian.
    fireEvent.change(input(container, 'password'), { target: { value: 'Парола-1234' } });
    fireEvent.change(input(container, 'confirmPassword'), { target: { value: 'Парола-1234' } });
    expect(screen.getAllByText(/Сила на паролата: средна/).length).toBeGreaterThan(0);
    await waitFor(() => expect(container.querySelector('#password-error')).toBeNull());
    toasts.length = 0;
    auth.signUp.mockResolvedValueOnce({
      error: { code: 'weak_password', message: 'Password should be at least 6 characters.' },
    });
    fireEvent.submit(form(container));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]?.description).toBe(bg.auth.passwordRefusedByServer);
    expect(latinWords(container)).toEqual([]);
  });

  it('forgot password: the form, an invalid email and the "request received" state', async () => {
    const { container } = renderBg(<ForgotPasswordPage />);
    expect(latinWords(container)).toEqual([]);

    fireEvent.submit(form(container));
    await shown(container, 'email-error');
    expect(latinWords(container)).toEqual([]);

    fireEvent.change(input(container, 'email'), { target: { value: 'x' } });
    fireEvent.submit(form(container));
    await shown(container, 'email-error');
    expect(latinWords(container)).toEqual([]);

    auth.resetPasswordForEmail.mockResolvedValueOnce({ error: null });
    fireEvent.change(input(container, 'email'), { target: { value: 'a@b.bg' } });
    fireEvent.submit(form(container));
    await screen.findByText(bg.auth.checkEmailTitle);
    // The rich text rendered, with its button: no raw <retry> tag left over.
    expect(screen.getByRole('button', { name: 'опитайте отново' })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/<\/?\w+>/);
    expect(latinWords(container)).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'опитайте отново' }));
    await screen.findByText(bg.auth.forgotTitle);
  });

  it('reset password: the form, its validation and the expired-link state', async () => {
    const { container, unmount } = renderBg(<ResetPasswordPage />);
    await screen.findByRole('heading', { name: bg.auth.resetTitle });
    expect(latinWords(container)).toEqual([]);

    fireEvent.change(input(container, 'password'), { target: { value: 'short' } });
    fireEvent.change(input(container, 'confirmPassword'), { target: { value: 'other' } });
    fireEvent.submit(form(container));
    await shown(container, 'password-error');
    await shown(container, 'confirm-password-error');
    expect(latinWords(container)).toEqual([]);

    // Each password rule, and a missing confirmation.
    for (const [pwd, key] of [
      ['longenough', 'passwordNeedsUppercase'],
      ['LONGENOUGH', 'passwordNeedsLowercase'],
      ['Longenough', 'passwordNeedsNumber'],
      ['Longenough1', 'passwordNeedsSpecial'],
      ['ПАРОЛА-1234', 'passwordNeedsLowercase'],
    ] as const) {
      fireEvent.change(input(container, 'password'), { target: { value: pwd } });
      fireEvent.change(input(container, 'confirmPassword'), { target: { value: '' } });
      fireEvent.submit(form(container));
      await screen.findByText(bg.auth[key]);
      expect(container.querySelector('#confirm-password-error')?.textContent).toBe(
        bg.auth.confirmPasswordRequired
      );
      expect(latinWords(container)).toEqual([]);
    }

    // The server refuses the password: a Bulgarian reason, never its English text.
    fireEvent.change(input(container, 'password'), { target: { value: 'Парола-1234' } });
    fireEvent.change(input(container, 'confirmPassword'), { target: { value: 'Парола-1234' } });
    for (const [code, key] of [
      ['same_password', 'passwordSameAsOld'],
      ['weak_password', 'passwordRefusedByServer'],
    ] as const) {
      auth.updateUser.mockResolvedValueOnce({
        error: { code, message: 'New password should be different from the old password.' },
      });
      fireEvent.submit(form(container));
      await waitFor(() => expect(toasts).toHaveLength(1));
      expect(toasts[0]?.description).toBe(bg.auth[key]);
      expect(latinWords(container)).toEqual([]);
      toasts.length = 0;
    }

    // A link that expired between opening the page and submitting it.
    auth.updateUser.mockResolvedValueOnce({
      error: { message: 'Token has expired or is invalid' },
    });
    fireEvent.submit(form(container));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]?.description).toBe(bg.auth.resetLinkInvalid);
    await screen.findByText(bg.auth.linkExpiredTitle);
    expect(latinWords(container)).toEqual([]);
    unmount();

    (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams('error=access_denied'));
    const expired = renderBg(<ResetPasswordPage />);
    await screen.findByText(bg.auth.linkExpiredTitle);
    expect(latinWords(expired.container)).toEqual([]);
  });

  it('verify email, the landing page and the inactivity warning', async () => {
    const verify = renderBg(<VerifyEmailPage />);
    expect(latinWords(verify.container)).toEqual([]);
    verify.unmount();

    const home = renderBg(<Home />);
    await screen.findByText(bg.auth.landingLogin);
    expect(latinWords(home.container)).toEqual([]);
    home.unmount();

    renderBg(<InactivityWarningModal isOpen timeRemaining={65} onExtendSession={() => {}} />);
    // The modal renders into a portal, so read the whole body.
    await screen.findByText(bg.auth.inactivityTitle);
    expect(document.body.textContent).toContain('1:05');
    expect(latinWords(document.body)).toEqual([]);
  });
});

describe('Bulgarian render check: the components that showed English literals', () => {
  it('the revoke-device dialog', async () => {
    renderBg(
      <ConfirmRevokeSessionModal
        isOpen
        onClose={() => {}}
        onConfirm={() => {}}
        deviceName="Лаптоп"
      />
    );
    await screen.findByText(bg.devices.revokeModalTitle);
    // The rich text kept the device name in bold, with no raw tag.
    expect(screen.getByText('Лаптоп').tagName).toBe('SPAN');
    expect(document.body.textContent).not.toMatch(/<\/?b>/);
    expect(latinWords(document.body)).toEqual([]);
  });

  it('the device list: its error state and a device with no browser name', async () => {
    const fetchMock = jest.fn();
    const realFetch = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'x' }) });
      const failed = renderBg(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <ActiveDevicesSection />
        </SWRConfig>
      );
      await screen.findByText(bg.devices.loadFailed);
      expect(latinWords(failed.container)).toEqual([]);
      failed.unmount();

      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            {
              id: 's1',
              user_id: 'u1',
              session_token: 'other',
              device_name: 'Лаптоп',
              device_type: 'desktop',
              browser: null,
              ip_address: null,
              last_active: new Date().toISOString(),
              created_at: new Date().toISOString(),
            },
          ],
          current_session_token: 'mine',
        }),
      });
      const list = renderBg(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <ActiveDevicesSection />
        </SWRConfig>
      );
      await screen.findByText(bg.devices.unknownBrowser);
      expect(screen.getByText(bg.devices.description)).toBeInTheDocument();
      expect(latinWords(list.container)).toEqual([]);
    } finally {
      global.fetch = realFetch;
    }
  });

  it('the swipe actions on a transaction row', () => {
    const { container } = renderBg(
      <SwipeableRow onDelete={() => {}} onEdit={() => {}}>
        <span>Хляб</span>
      </SwipeableRow>
    );
    expect(
      screen.getByRole('button', { name: bg.transactions.deleteTransactionAriaLabel })
    ).toBeInTheDocument();
    expect(latinWords(container)).toEqual([]);
  });

  it("an insight's details that fail to render", () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    function Broken(): React.ReactElement {
      throw new Error('bad metadata');
    }
    try {
      const { container } = renderBg(
        <InsightErrorBoundary>
          <Broken />
        </InsightErrorBoundary>
      );
      expect(screen.getByText(bg.insights.detailsErrorTitle)).toBeInTheDocument();
      expect(latinWords(container)).toEqual([]);
    } finally {
      quiet.mockRestore();
    }
  });

  it('the contribution dialog', async () => {
    renderBg(
      <ContributionModal
        goalCurrency="EUR"
        contributorCurrency="EUR"
        isOpen
        onClose={() => {}}
        goalId="g1"
        goalName="Ваканция"
        onSuccess={() => {}}
      />
    );
    await screen.findByText(/Ваканция/);
    expect(latinWords(document.body)).toEqual([]);
  });
});

describe('Bulgarian render check: its must-finds', () => {
  it('reports an English word planted in the Bulgarian messages', async () => {
    const planted = { ...bg, auth: { ...bg.auth, loginTitle: 'Welcome back' } } as Messages;
    const { container } = renderBg(<LoginPage />, planted);
    expect(latinWords(container)).toEqual(['Welcome', 'back']);
  });

  it('reports a message key missing from bg.json (next-intl shows the key path)', async () => {
    const { loginSubtitle: _dropped, ...rest } = bg.auth;
    void _dropped;
    const missing = { ...bg, auth: rest } as unknown as Messages;
    const { container } = renderBg(<LoginPage />, missing);
    expect(latinWords(container)).toEqual(['auth', 'loginSubtitle']);
  });

  it('reports an English word planted in an attribute and in a toast', async () => {
    const { container } = renderBg(
      <div>
        <input aria-label="Search" />
      </div>
    );
    act(() => {
      toasts.push({ title: 'Saved' });
    });
    expect(latinWords(container)).toEqual(['Search', 'Saved']);
  });
});
