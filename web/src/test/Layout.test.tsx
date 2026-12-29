import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CurrentUserResponse } from '../api/types';
import { AuthProvider } from '../auth/AuthContext';
import { tokenStorage } from '../auth/tokenStorage';
import { Layout } from '../components/Layout';
import { TooltipProvider } from '../components/ui/Tooltip';
import { fa } from '../i18n/fa';
import { THEME_STORAGE_KEY, ThemeProvider } from '../theme/ThemeContext';

function seedSession(roles: string[]) {
  tokenStorage.setSession({
    accessToken: 'jwt-layout-token',
    expiresAtUtc: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    roles,
  });
}

function renderLayout(me: CurrentUserResponse, initialEntry = '/collections') {
  seedSession(me.roles);

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/api/v1/auth/me')) {
      return new Response(JSON.stringify(me), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  return render(
    <ThemeProvider>
      <TooltipProvider delayDuration={0}>
        <AuthProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route
                path="/collections"
                element={
                  <Layout>
                    <div>Collections Body</div>
                  </Layout>
                }
              />
              <Route
                path="/chat"
                element={
                  <Layout>
                    <div>Chat Body</div>
                  </Layout>
                }
              />
              <Route
                path="/admin"
                element={
                  <Layout>
                    <div>Admin Body</div>
                  </Layout>
                }
              />
              <Route path="/login" element={<div>Login Destination</div>} />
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

describe('Layout', () => {
  it('hides the Admin Panel link for non-Admin users and falls back to email when displayName is empty', async () => {
    const user = userEvent.setup();
    renderLayout({
      id: 'u1',
      email: 'student@uni.ac.ir',
      roles: ['User'],
      displayName: '   ',
    });

    await screen.findByRole('button', { name: fa.nav.userMenuLabel });

    const nav = screen.getByRole('navigation', { name: fa.nav.navigationLabel });
    expect(within(nav).getByRole('link', { name: fa.nav.collections })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: fa.nav.chat })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: fa.nav.adminPanel })).not.toBeInTheDocument();

    const menuTrigger = screen.getByRole('button', { name: fa.nav.userMenuLabel });
    expect(menuTrigger).toHaveTextContent('S');
    expect(menuTrigger).toHaveTextContent('student@uni.ac.ir');

    await user.click(menuTrigger);
    const menu = await screen.findByRole('menu');
    expect(menu).toHaveAttribute('dir', 'rtl');
    expect(within(menu).getAllByText('student@uni.ac.ir')).toHaveLength(1);
    expect(within(menu).queryByText(fa.nav.adminBadge)).not.toBeInTheDocument();
  });

  it('shows Admin Panel link, displayName with email, initials avatar, and Admin badge for Admin users', async () => {
    const user = userEvent.setup();
    renderLayout(
      {
        id: 'admin-1',
        email: 'admin@uni.ac.ir',
        roles: ['Admin', 'User'],
        displayName: 'نیما محمدی',
      },
      '/admin',
    );

    await screen.findByRole('button', { name: fa.nav.userMenuLabel });

    const nav = screen.getByRole('navigation', { name: fa.nav.navigationLabel });
    const adminLink = within(nav).getByRole('link', { name: fa.nav.adminPanel });
    expect(adminLink).toHaveAttribute('href', '/admin');
    expect(adminLink).toHaveAttribute('aria-current', 'page');

    const menuTrigger = screen.getByRole('button', { name: fa.nav.userMenuLabel });
    expect(menuTrigger).toHaveTextContent('ن م');
    expect(menuTrigger).toHaveTextContent('نیما محمدی');

    await user.click(menuTrigger);
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('نیما محمدی')).toBeInTheDocument();
    expect(within(menu).getByText('admin@uni.ac.ir')).toBeInTheDocument();
    expect(within(menu).getByText(fa.nav.adminBadge)).toBeInTheDocument();

    await user.click(within(menu).getByRole('menuitem', { name: fa.nav.logout }));
    expect(await screen.findByText('Login Destination')).toBeInTheDocument();
    expect(tokenStorage.getAccessToken()).toBeNull();
  });

  it('shows Persian theme tooltip and updates theme via dropdown menu', async () => {
    const user = userEvent.setup();
    renderLayout({
      id: 'u1',
      email: 'student@uni.ac.ir',
      roles: ['User'],
    });

    await screen.findByRole('button', { name: fa.nav.userMenuLabel });

    const themeTrigger = screen.getByRole('button', { name: fa.theme.toggleLabel });
    await user.hover(themeTrigger);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      fa.theme.tooltip(fa.theme.system),
    );

    await user.click(themeTrigger);
    await user.click(await screen.findByRole('menuitemradio', { name: fa.theme.dark }));
    expect(document.documentElement).toHaveClass('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    await user.click(themeTrigger);
    await user.click(await screen.findByRole('menuitemradio', { name: fa.theme.light }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('opens mobile Drawer navigation with segmented theme switcher and closes on route navigation', async () => {
    const user = userEvent.setup();
    renderLayout({
      id: 'admin-1',
      email: 'admin@uni.ac.ir',
      roles: ['Admin'],
      displayName: 'Sara Ali',
    });

    await screen.findByRole('button', { name: fa.nav.userMenuLabel });

    await user.click(screen.getByRole('button', { name: fa.nav.openMenu }));
    const drawer = await screen.findByRole('dialog');
    expect(drawer).toHaveAttribute('dir', 'rtl');
    expect(within(drawer).getByText('SA')).toBeInTheDocument();
    expect(within(drawer).getByText('Sara Ali')).toBeInTheDocument();
    expect(within(drawer).getByText('admin@uni.ac.ir')).toBeInTheDocument();
    expect(within(drawer).getByText(fa.nav.adminBadge)).toBeInTheDocument();

    const drawerNav = within(drawer).getByRole('navigation', { name: fa.nav.mobileMenuTitle });
    expect(within(drawerNav).getByRole('link', { name: fa.nav.adminPanel })).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: fa.theme.dark }));
    expect(document.documentElement).toHaveClass('dark');

    await user.click(within(drawerNav).getByRole('link', { name: fa.nav.chat }));
    expect(await screen.findByText('Chat Body')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
