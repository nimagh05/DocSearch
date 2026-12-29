import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { tokenStorage } from '../auth/tokenStorage';
import { TooltipProvider } from '../components/ui/Tooltip';
import { fa } from '../i18n/fa';
import { LoginPage } from '../pages/LoginPage';
import { THEME_STORAGE_KEY, ThemeProvider } from '../theme/ThemeContext';

function renderLogin() {
  return render(
    <ThemeProvider>
      <TooltipProvider delayDuration={0}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/login']}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/collections" element={<div>Collections Destination</div>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

afterEach(() => {
  document.documentElement.classList.remove('dark');
  document.documentElement.style.colorScheme = '';
});

describe('LoginPage', () => {
  it('logs in, stores token outside localStorage, and navigates to /collections', async () => {
    const user = userEvent.setup();
    const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            accessToken: 'jwt-abc-123',
            expiresAtUtc: expires,
            roles: ['User'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            id: 'user-1',
            email: 'student@uni.ac.ir',
            roles: ['User'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    renderLogin();

    await user.type(screen.getByLabelText(fa.auth.emailLabel), 'student@uni.ac.ir');
    await user.type(screen.getByLabelText(fa.auth.passwordLabel), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: fa.auth.loginButton }));

    expect(await screen.findByText('Collections Destination')).toBeInTheDocument();
    expect(tokenStorage.getAccessToken()).toBe('jwt-abc-123');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.getItem('docsearch_auth_session')).toContain('jwt-abc-123');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('displays inline error on 401 invalid credentials without session-expired notice', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          type: 'https://docsearch.local/errors/auth.invalid_credentials',
          title: 'Unauthorized',
          status: 401,
          detail: 'Invalid email or password.',
          code: 'auth.invalid_credentials',
          traceId: 'trace-login-fail',
        }),
        { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    renderLogin();

    await user.type(screen.getByLabelText(fa.auth.emailLabel), 'student@uni.ac.ir');
    await user.type(screen.getByLabelText(fa.auth.passwordLabel), 'WrongPass123');
    await user.click(screen.getByRole('button', { name: fa.auth.loginButton }));

    await waitFor(() => {
      expect(screen.getByText(fa.errors.invalidCredentials)).toBeInTheDocument();
    });
    expect(screen.queryByText(fa.auth.sessionExpired)).not.toBeInTheDocument();
    expect(tokenStorage.getAccessToken()).toBeNull();
  });

  it('validates registration password policy and switches back to login on success', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'u2', email: 'new@uni.ac.ir' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderLogin();
    await user.click(screen.getByRole('tab', { name: fa.auth.registerTab }));

    await user.type(screen.getByLabelText(fa.auth.emailLabel), 'new@uni.ac.ir');
    await user.type(screen.getByLabelText(fa.auth.passwordLabel), 'weak');
    await user.click(screen.getByRole('button', { name: fa.auth.registerButton }));

    expect(screen.getByText(fa.auth.passwordInvalidPolicy)).toBeInTheDocument();

    const passInput = screen.getByLabelText(fa.auth.passwordLabel);
    await user.clear(passInput);
    await user.type(passInput, 'Str0ngPassword1');
    await user.click(screen.getByRole('button', { name: fa.auth.registerButton }));

    expect(await screen.findByText(fa.auth.registerSuccess)).toBeInTheDocument();
  });

  it('shows clear registration-disabled Persian error on 403 auth.forbidden', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          type: 'https://docsearch.local/errors/auth.forbidden',
          title: 'Forbidden',
          status: 403,
          detail: 'Self-registration is disabled.',
          code: 'auth.forbidden',
          traceId: 'trace-reg-off',
        }),
        { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    renderLogin();
    await user.click(screen.getByRole('tab', { name: fa.auth.registerTab }));

    await user.type(screen.getByLabelText(fa.auth.emailLabel), 'new@uni.ac.ir');
    await user.type(screen.getByLabelText(fa.auth.passwordLabel), 'Str0ngPassword1');
    await user.click(screen.getByRole('button', { name: fa.auth.registerButton }));

    expect(await screen.findByText(fa.errors.registrationDisabled)).toBeInTheDocument();
  });

  it('surfaces sessionExpiredNotice on mount when sessionStorage contains an expired session', async () => {
    window.sessionStorage.setItem(
      'docsearch_auth_session',
      JSON.stringify({
        accessToken: 'expired-jwt',
        expiresAtUtc: new Date(Date.now() - 120_000).toISOString(),
        roles: ['User'],
      }),
    );

    renderLogin();

    expect(await screen.findByText(fa.auth.sessionExpired)).toBeInTheDocument();
  });

  it('toggles password visibility with accessible Persian labels and resets on tab switch', async () => {
    const user = userEvent.setup();
    renderLogin();

    const passwordInput = screen.getByLabelText(fa.auth.passwordLabel);
    expect(passwordInput).toHaveAttribute('type', 'password');

    const showButton = screen.getByRole('button', { name: fa.auth.showPassword });
    expect(showButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(showButton);
    expect(passwordInput).toHaveAttribute('type', 'text');

    const hideButton = screen.getByRole('button', { name: fa.auth.hidePassword });
    expect(hideButton).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('tab', { name: fa.auth.registerTab }));
    expect(screen.getByLabelText(fa.auth.passwordLabel)).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: fa.auth.showPassword })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('updates the live 4-rule password checklist dynamically while typing', async () => {
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole('tab', { name: fa.auth.registerTab }));
    const passInput = screen.getByLabelText(fa.auth.passwordLabel);

    const getRuleItem = (label: string) => {
      const textNode = screen.getByText(label);
      const item = textNode.closest('li');
      if (!item) {
        throw new Error(`Rule list item not found for: ${label}`);
      }
      return item;
    };

    expect(getRuleItem(fa.auth.passwordRules.minLength)).toHaveAttribute('data-met', 'false');
    expect(getRuleItem(fa.auth.passwordRules.uppercase)).toHaveAttribute('data-met', 'false');
    expect(getRuleItem(fa.auth.passwordRules.lowercase)).toHaveAttribute('data-met', 'false');
    expect(getRuleItem(fa.auth.passwordRules.digit)).toHaveAttribute('data-met', 'false');

    await user.type(passInput, 'abc');
    expect(getRuleItem(fa.auth.passwordRules.lowercase)).toHaveAttribute('data-met', 'true');
    expect(getRuleItem(fa.auth.passwordRules.uppercase)).toHaveAttribute('data-met', 'false');
    expect(getRuleItem(fa.auth.passwordRules.digit)).toHaveAttribute('data-met', 'false');
    expect(getRuleItem(fa.auth.passwordRules.minLength)).toHaveAttribute('data-met', 'false');

    await user.type(passInput, 'D1');
    expect(getRuleItem(fa.auth.passwordRules.uppercase)).toHaveAttribute('data-met', 'true');
    expect(getRuleItem(fa.auth.passwordRules.digit)).toHaveAttribute('data-met', 'true');
    expect(getRuleItem(fa.auth.passwordRules.minLength)).toHaveAttribute('data-met', 'false');

    await user.type(passInput, '23456');
    expect(getRuleItem(fa.auth.passwordRules.minLength)).toHaveAttribute('data-met', 'true');
    expect(within(getRuleItem(fa.auth.passwordRules.minLength)).getByText(fa.auth.passwordRuleMet)).toBeInTheDocument();
  });

  it('sends trimmed displayName on registration and switches back to login', async () => {
    const user = userEvent.setup();
    let capturedBody: Record<string, unknown> | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: 'u3', email: 'nima@uni.ac.ir' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    renderLogin();
    await user.click(screen.getByRole('tab', { name: fa.auth.registerTab }));

    await user.type(screen.getByLabelText(fa.auth.emailLabel), 'nima@uni.ac.ir');
    await user.type(screen.getByLabelText(fa.auth.displayNameLabel), '  نیما محمدی  ');
    await user.type(screen.getByLabelText(fa.auth.passwordLabel), 'Str0ngPassword1');
    await user.click(screen.getByRole('button', { name: fa.auth.registerButton }));

    expect(await screen.findByText(fa.auth.registerSuccess)).toBeInTheDocument();
    expect(capturedBody).toEqual({
      email: 'nima@uni.ac.ir',
      password: 'Str0ngPassword1',
      displayName: 'نیما محمدی',
    });
  });

  it('renders a theme switcher on the login page that toggles dark mode', async () => {
    const user = userEvent.setup();
    renderLogin();

    const themeButton = screen.getByRole('button', { name: fa.theme.toggleLabel });
    await user.click(themeButton);
    await user.click(await screen.findByRole('menuitemradio', { name: fa.theme.dark }));

    expect(document.documentElement).toHaveClass('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });
});
