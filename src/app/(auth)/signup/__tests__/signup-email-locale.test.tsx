/**
 * Sign-up stores the page's language in the user's auth metadata, so Supabase
 * writes the confirmation email in it (src/lib/auth/emailLocale.ts,
 * docs/email-templates/). The page runs in Bulgarian here, so a test that passed
 * on the default 'en' would not pass by accident.
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';
import { useLocale } from 'next-intl';
import SignupPage from '../page';

const mockSignUp = jest.fn();
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { signUp: mockSignUp, signInWithOAuth: jest.fn() },
  }),
}));

describe('sign-up: the confirmation email language', () => {
  beforeEach(() => {
    mockSignUp.mockReset().mockResolvedValue({ data: {}, error: null });
  });

  test.each(['bg', 'en'])('signs up with locale "%s" in the user metadata', async (locale) => {
    (useLocale as jest.Mock).mockReturnValue(locale);
    render(<SignupPage />, { wrapper: ChakraProvider });
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'ivan@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Strong1!pass' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'Strong1!pass' },
    });
    // The button is enabled only once the form's (asynchronous) validation has passed.
    const submit = screen.getByRole('button', { name: 'Create account' });
    await waitFor(() => expect(submit).not.toBeDisabled());
    fireEvent.click(submit);
    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp.mock.calls[0][0].options.data).toEqual({ locale });
  });
});
