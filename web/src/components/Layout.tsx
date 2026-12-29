import {
  ChevronDown,
  FolderOpen,
  LogOut,
  Menu,
  MessageSquareText,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { CurrentUserResponse } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { fa } from '../i18n/fa';
import { cn } from '../lib/cn';
import { BrandMark } from './BrandMark';
import { ThemeToggle } from './ThemeToggle';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from './ui/Drawer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/DropdownMenu';

interface NavItem {
  to: string;
  label: string;
  Icon: LucideIcon;
  adminOnly?: boolean;
}

const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { to: '/collections', label: fa.nav.collections, Icon: FolderOpen },
  { to: '/chat', label: fa.nav.chat, Icon: MessageSquareText },
  { to: '/admin', label: fa.nav.adminPanel, Icon: ShieldCheck, adminOnly: true },
];

const PERSIAN_ARABIC_REGEX = /[\u0600-\u06FF]/;

function getDisplayLabel(user: CurrentUserResponse): {
  primary: string;
  secondary: string | null;
  hasDisplayName: boolean;
} {
  const trimmedName = user.displayName?.trim();
  if (trimmedName) {
    return {
      primary: trimmedName,
      secondary: user.email,
      hasDisplayName: true,
    };
  }
  return {
    primary: user.email,
    secondary: null,
    hasDisplayName: false,
  };
}

function getUserInitials(user: CurrentUserResponse): string {
  const trimmedName = user.displayName?.trim();
  if (trimmedName) {
    const parts = trimmedName.split(/\s+/).filter(Boolean);
    const firstChar = Array.from(parts[0] ?? '')[0] ?? '';
    if (parts.length >= 2) {
      const lastChar = Array.from(parts[parts.length - 1] ?? '')[0] ?? '';
      if (PERSIAN_ARABIC_REGEX.test(firstChar) || PERSIAN_ARABIC_REGEX.test(lastChar)) {
        return `${firstChar} ${lastChar}`.trim();
      }
      return `${firstChar}${lastChar}`.toUpperCase();
    }
    return PERSIAN_ARABIC_REGEX.test(firstChar) ? firstChar : firstChar.toUpperCase();
  }

  const localPart = user.email.split('@')[0]?.trim() ?? '';
  const fallbackChar = Array.from(localPart || user.email)[0] ?? '?';
  return fallbackChar.toUpperCase();
}

function UserAvatar({
  initials,
  size = 'sm',
}: {
  initials: string;
  size?: 'sm' | 'md';
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-brand/25 bg-brand/12 font-semibold leading-none text-brand select-none',
        size === 'sm' ? 'h-8 w-8 text-xs' : 'h-10 w-10 text-sm',
      )}
    >
      {initials}
    </span>
  );
}

export function Layout({
  children,
  fullHeight = false,
}: {
  children: ReactNode;
  fullHeight?: boolean;
}) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdmin = user?.roles.includes('Admin') ?? false;
  const visibleNavItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const displayInfo = user ? getDisplayLabel(user) : null;
  const initials = user ? getUserInitials(user) : '';

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  const handleLogout = () => {
    setMobileMenuOpen(false);
    logout();
    navigate('/login', { replace: true, state: null });
  };

  return (
    <div
      className={cn(
        'flex flex-col bg-canvas text-fg',
        fullHeight ? 'h-dvh overflow-hidden' : 'min-h-dvh',
      )}
    >
      <a
        href="#main-content"
        className={cn(
          'fixed -top-24 start-4 z-[100] rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white no-underline shadow-md transition-all',
          'focus:top-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
          'dark:text-canvas',
        )}
      >
        {fa.nav.skipToContent}
      </a>

      <header className="sticky top-0 z-30 h-[var(--header-height)] shrink-0 border-b border-border/80 bg-surface/85 backdrop-blur-md">
        <div className="mx-auto flex h-full w-full max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 md:gap-6">
            <Drawer open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <DrawerTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="md:hidden"
                  aria-label={fa.nav.openMenu}
                >
                  <Menu className="h-5 w-5" aria-hidden="true" />
                </Button>
              </DrawerTrigger>

              <DrawerContent side="start" size="sm">
                <DrawerHeader>
                  <DrawerTitle className="flex items-center">
                    <BrandMark compact />
                  </DrawerTitle>
                  <DrawerDescription className="sr-only">
                    {fa.nav.mobileMenuDescription}
                  </DrawerDescription>
                </DrawerHeader>

                <DrawerBody className="flex flex-col gap-5">
                  {user && displayInfo && (
                    <div className="flex items-center gap-3 rounded-xl border border-border bg-subtle/60 p-3">
                      <UserAvatar initials={initials} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="sr-only">{fa.nav.signedInAs}</span>
                          <bdi
                            dir={displayInfo.hasDisplayName ? undefined : 'ltr'}
                            className="truncate text-sm font-semibold text-fg"
                          >
                            {displayInfo.primary}
                          </bdi>
                        </div>
                        {displayInfo.secondary && (
                          <bdi
                            dir="ltr"
                            className="mt-0.5 block truncate text-start text-xs text-muted"
                          >
                            {displayInfo.secondary}
                          </bdi>
                        )}
                        {isAdmin && (
                          <Badge variant="primary" className="mt-2">
                            {fa.nav.adminBadge}
                          </Badge>
                        )}
                      </div>
                    </div>
                  )}

                  <nav aria-label={fa.nav.mobileMenuTitle} className="flex flex-col gap-1">
                    {visibleNavItems.map(({ to, label, Icon }) => {
                      const active = location.pathname.startsWith(to);
                      return (
                        <Link
                          key={to}
                          to={to}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            'flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium no-underline transition-colors',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                            active
                              ? 'bg-brand/10 font-semibold text-brand'
                              : 'text-muted hover:bg-subtle hover:text-fg',
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{label}</span>
                        </Link>
                      );
                    })}
                  </nav>

                  <div className="space-y-2 border-t border-border pt-4">
                    <p className="m-0 text-xs font-semibold text-muted">
                      {fa.theme.sectionLabel}
                    </p>
                    <ThemeToggle variant="segmented" />
                  </div>
                </DrawerBody>

                {user && (
                  <DrawerFooter className="justify-stretch">
                    <Button
                      variant="secondary"
                      className="w-full justify-center gap-2 text-danger hover:bg-danger/10 hover:text-danger"
                      onClick={handleLogout}
                    >
                      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{fa.nav.logout}</span>
                    </Button>
                  </DrawerFooter>
                )}
              </DrawerContent>
            </Drawer>

            <Link
              to="/collections"
              className="shrink-0 rounded-lg no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <BrandMark compact />
            </Link>

            <nav
              aria-label={fa.nav.navigationLabel}
              className="hidden items-center gap-1 md:flex"
            >
              {visibleNavItems.map(({ to, label, Icon }) => {
                const active = location.pathname.startsWith(to);
                return (
                  <Link
                    key={to}
                    to={to}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium whitespace-nowrap no-underline transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
                      active
                        ? 'bg-brand/10 font-semibold text-brand'
                        : 'text-muted hover:bg-subtle hover:text-fg',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle />

            {user && displayInfo && (
              <DropdownMenu dir="rtl">
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={fa.nav.userMenuLabel}
                    className={cn(
                      'inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-border bg-surface py-0.5 ps-1 pe-2 text-sm text-fg transition-colors sm:pe-3',
                      'hover:bg-subtle',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
                    )}
                  >
                    <UserAvatar initials={initials} size="sm" />
                    <span className="hidden max-w-[150px] truncate text-sm font-medium sm:inline">
                      <bdi dir={displayInfo.hasDisplayName ? undefined : 'ltr'}>
                        {displayInfo.primary}
                      </bdi>
                    </span>
                    <ChevronDown
                      className="hidden h-3.5 w-3.5 shrink-0 text-muted sm:block"
                      aria-hidden="true"
                    />
                  </button>
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-64">
                  <div className="flex items-start gap-3 px-2.5 py-2.5">
                    <UserAvatar initials={initials} size="md" />
                    <div className="min-w-0 flex-1">
                      <span className="sr-only">{fa.nav.signedInAs}</span>
                      <p className="m-0 truncate text-sm font-semibold text-fg">
                        <bdi dir={displayInfo.hasDisplayName ? undefined : 'ltr'}>
                          {displayInfo.primary}
                        </bdi>
                      </p>
                      {displayInfo.secondary && (
                        <p className="m-0 mt-0.5 truncate text-start text-xs text-muted">
                          <bdi dir="ltr">{displayInfo.secondary}</bdi>
                        </p>
                      )}
                      {isAdmin && (
                        <Badge variant="primary" className="mt-2">
                          {fa.nav.adminBadge}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    onSelect={handleLogout}
                    className="text-danger data-[highlighted]:bg-danger/10 data-[highlighted]:text-danger"
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{fa.nav.logout}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className={cn(
          'min-w-0 flex-1 focus:outline-none',
          fullHeight
            ? 'min-h-0 w-full overflow-hidden'
            : 'mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6',
        )}
      >
        {children}
      </main>
    </div>
  );
}
