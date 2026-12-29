import * as TabsPrimitive from '@radix-ui/react-tabs';
import {
  AlertTriangle,
  BookOpen,
  Circle,
  CircleCheck,
  Eye,
  EyeOff,
  ScanText,
  Shield,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BrandMark } from '../components/BrandMark';
import { ErrorAlert } from '../components/ErrorAlert';
import { ThemeToggle } from '../components/ThemeToggle';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { fa } from '../i18n/fa';
import { cn } from '../lib/cn';

type AuthMode = 'login' | 'register';

interface PasswordRule {
  key: 'minLength' | 'uppercase' | 'lowercase' | 'digit';
  label: string;
  met: boolean;
}

function getPasswordRules(password: string): PasswordRule[] {
  return [
    {
      key: 'minLength',
      label: fa.auth.passwordRules.minLength,
      met: password.length >= 10,
    },
    {
      key: 'uppercase',
      label: fa.auth.passwordRules.uppercase,
      met: /[A-Z]/.test(password),
    },
    {
      key: 'lowercase',
      label: fa.auth.passwordRules.lowercase,
      met: /[a-z]/.test(password),
    },
    {
      key: 'digit',
      label: fa.auth.passwordRules.digit,
      met: /[0-9]/.test(password),
    },
  ];
}

function meetsPasswordPolicy(password: string): boolean {
  return getPasswordRules(password).every((rule) => rule.met);
}

interface HighlightFeature {
  key: string;
  title: string;
  description: string;
  Icon: LucideIcon;
  accent: boolean;
}

const HIGHLIGHT_FEATURES: ReadonlyArray<HighlightFeature> = [
  {
    key: 'semanticSearch',
    title: fa.auth.features.semanticSearch.title,
    description: fa.auth.features.semanticSearch.description,
    Icon: Sparkles,
    accent: false,
  },
  {
    key: 'exactCitation',
    title: fa.auth.features.exactCitation.title,
    description: fa.auth.features.exactCitation.description,
    Icon: BookOpen,
    accent: true,
  },
  {
    key: 'smartOcr',
    title: fa.auth.features.smartOcr.title,
    description: fa.auth.features.smartOcr.description,
    Icon: ScanText,
    accent: false,
  },
  {
    key: 'roleSecurity',
    title: fa.auth.features.roleSecurity.title,
    description: fa.auth.features.roleSecurity.description,
    Icon: ShieldCheck,
    accent: true,
  },
];

const inputClassName = (hasError: boolean) =>
  cn(
    'w-full min-h-11 rounded-lg border bg-surface px-3.5 py-2.5 text-sm text-fg transition-colors',
    'placeholder:text-muted/75',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-brand',
    hasError
      ? 'border-danger focus-visible:ring-danger focus-visible:border-danger'
      : 'border-border hover:border-slate-300 dark:hover:border-slate-700',
  );

export function LoginPage() {
  const {
    isAuthenticated,
    isInitializing,
    sessionExpiredNotice,
    clearSessionNotice,
    login,
    register,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [apiError, setApiError] = useState<unknown>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailId = useId();
  const emailErrorId = useId();
  const passwordId = useId();
  const passwordErrorId = useId();
  const passwordRulesId = useId();
  const displayNameId = useId();

  const state = location.state as { from?: { pathname?: string; search?: string } } | null;
  const targetPath = state?.from?.pathname
    ? `${state.from.pathname}${state.from.search ?? ''}`
    : '/collections';

  useEffect(() => {
    if (!isInitializing && isAuthenticated) {
      navigate(targetPath, { replace: true });
    }
  }, [isInitializing, isAuthenticated, navigate, targetPath]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setShowPassword(false);
    setFieldErrors({});
    setApiError(null);
    setSuccessMessage(null);
  };

  const passwordRules = getPasswordRules(password);
  const passwordDescribedBy = [
    mode === 'register' ? passwordRulesId : null,
    fieldErrors.password ? passwordErrorId : null,
  ]
    .filter(Boolean)
    .join(' ') || undefined;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setApiError(null);
    setSuccessMessage(null);
    clearSessionNotice();

    const trimmedEmail = email.trim();
    const errors: { email?: string; password?: string } = {};

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      errors.email = fa.auth.emailRequired;
    }

    if (!password) {
      errors.password = fa.auth.passwordRequired;
    } else if (mode === 'register' && !meetsPasswordPolicy(password)) {
      errors.password = fa.auth.passwordInvalidPolicy;
    }

    if (errors.email || errors.password) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      if (mode === 'login') {
        await login(trimmedEmail, password);
        navigate(targetPath, { replace: true });
      } else {
        await register({
          email: trimmedEmail,
          password,
          displayName: displayName.trim() || null,
        });
        setPassword('');
        setShowPassword(false);
        setMode('login');
        setSuccessMessage(fa.auth.registerSuccess);
      }
    } catch (err) {
      setApiError(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-dvh flex-col bg-canvas text-fg lg:grid lg:grid-cols-12">
      <div className="flex justify-end px-4 pt-4 lg:absolute lg:top-5 lg:end-5 lg:z-20 lg:p-0">
        <ThemeToggle />
      </div>

      <aside
        aria-label={fa.auth.featuresBadge}
        className={cn(
          'relative order-2 flex flex-col justify-between overflow-hidden border-t border-border p-6 sm:p-10',
          'bg-gradient-to-br from-blue-50 via-slate-50 to-teal-50',
          'dark:from-[#0b1120] dark:via-[#0f1f3d] dark:to-[#0d2a2d]',
          'lg:order-1 lg:col-span-5 lg:border-t-0 lg:border-e lg:p-12',
        )}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -start-24 h-72 w-72 rounded-full bg-brand/10 blur-3xl dark:bg-brand/20"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -end-24 h-72 w-72 rounded-full bg-brand-accent/10 blur-3xl dark:bg-brand-accent/20"
        />

        <div className="relative z-10 hidden lg:block">
          <BrandMark />
        </div>

        <div className="relative z-10 my-6 space-y-6 lg:my-auto lg:py-8">
          <div className="space-y-3">
            <Badge variant="accent" dot>
              {fa.auth.featuresBadge}
            </Badge>
            <h2 className="m-0 text-2xl font-bold leading-snug tracking-tight text-fg xl:text-[1.75rem]">
              {fa.auth.featuresHeading}
            </h2>
            <p className="m-0 max-w-md text-sm leading-relaxed text-muted">
              {fa.auth.featuresSubheading}
            </p>
          </div>

          <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-1">
            {HIGHLIGHT_FEATURES.map(({ key, title, description, Icon, accent }) => (
              <li
                key={key}
                className="flex items-start gap-3.5 rounded-xl border border-border/80 bg-surface/80 p-3.5 backdrop-blur-sm dark:bg-surface/60"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                    accent
                      ? 'bg-brand-accent/12 text-brand-accent'
                      : 'bg-brand/12 text-brand',
                  )}
                >
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0">
                  <p className="m-0 text-sm font-semibold text-fg">{title}</p>
                  <p className="m-0 mt-0.5 text-xs leading-relaxed text-muted">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 flex items-start gap-2.5 border-t border-border/70 pt-4 text-xs leading-relaxed text-muted">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-brand-accent" aria-hidden="true" />
          <p className="m-0">{fa.auth.trustNote}</p>
        </div>
      </aside>

      <main
        id="main-content"
        className="order-1 flex flex-1 items-center justify-center px-4 py-6 sm:px-8 sm:py-10 lg:order-2 lg:col-span-7 lg:p-12"
      >
        <Card className="w-full max-w-md p-6 shadow-md sm:p-8">
          <div className="mb-5 lg:hidden">
            <BrandMark />
          </div>

          <div className="space-y-1.5">
            <h1 className="m-0 text-xl font-bold tracking-tight text-fg sm:text-2xl">
              {mode === 'login' ? fa.auth.loginTitle : fa.auth.registerTitle}
            </h1>
            <p className="m-0 text-sm leading-relaxed text-muted">
              {mode === 'login' ? fa.auth.subtitle : fa.auth.registerSubtitle}
            </p>
          </div>

          <TabsPrimitive.Root
            dir="rtl"
            value={mode}
            onValueChange={(value) => {
              if (value === 'login' || value === 'register') {
                switchMode(value);
              }
            }}
            className="mt-6"
          >
            <TabsPrimitive.List
              aria-label={fa.auth.loginTitle}
              className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-subtle p-1"
            >
              <TabsPrimitive.Trigger
                value="login"
                className={cn(
                  'min-h-10 cursor-pointer rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:text-sm',
                  'text-muted hover:text-fg',
                  'data-[state=active]:bg-surface data-[state=active]:font-semibold data-[state=active]:text-brand data-[state=active]:shadow-sm',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                )}
              >
                {fa.auth.loginTab}
              </TabsPrimitive.Trigger>
              <TabsPrimitive.Trigger
                value="register"
                className={cn(
                  'min-h-10 cursor-pointer rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:text-sm',
                  'text-muted hover:text-fg',
                  'data-[state=active]:bg-surface data-[state=active]:font-semibold data-[state=active]:text-brand data-[state=active]:shadow-sm',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                )}
              >
                {fa.auth.registerTab}
              </TabsPrimitive.Trigger>
            </TabsPrimitive.List>
          </TabsPrimitive.Root>

          <div className="mt-5 space-y-4">
            {sessionExpiredNotice && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/12 p-3 text-sm text-amber-900 dark:text-warning"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p className="m-0 leading-relaxed">{fa.auth.sessionExpired}</p>
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-xl border border-emerald-600/30 bg-emerald-500/12 p-3 text-sm text-emerald-800 dark:text-emerald-300"
              >
                <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p className="m-0 leading-relaxed">{successMessage}</p>
              </div>
            )}

            {apiError !== null && (
              <ErrorAlert
                error={apiError}
                context={mode === 'register' ? 'register' : 'auth'}
                onDismiss={() => setApiError(null)}
              />
            )}

            <form className="space-y-4" onSubmit={handleSubmit} noValidate>
              <div className="space-y-1.5">
                <label
                  className="block text-sm font-medium text-fg"
                  htmlFor={emailId}
                >
                  {fa.auth.emailLabel}
                </label>
                <input
                  id={emailId}
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  className={cn(inputClassName(Boolean(fieldErrors.email)), 'text-start')}
                  placeholder={fa.auth.emailPlaceholder}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? emailErrorId : undefined}
                />
                {fieldErrors.email && (
                  <p
                    id={emailErrorId}
                    role="alert"
                    className="m-0 text-xs font-medium text-danger"
                  >
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label
                    className="block text-sm font-medium text-fg"
                    htmlFor={displayNameId}
                  >
                    {fa.auth.displayNameLabel}
                  </label>
                  <input
                    id={displayNameId}
                    type="text"
                    autoComplete="name"
                    maxLength={120}
                    className={inputClassName(false)}
                    placeholder={fa.auth.displayNamePlaceholder}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  className="block text-sm font-medium text-fg"
                  htmlFor={passwordId}
                >
                  {fa.auth.passwordLabel}
                </label>
                <div className="relative" dir="ltr">
                  <input
                    id={passwordId}
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    className={cn(
                      inputClassName(Boolean(fieldErrors.password)),
                      'pe-11 text-start',
                    )}
                    placeholder={fa.auth.passwordPlaceholder}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={passwordDescribedBy}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? fa.auth.hidePassword : fa.auth.showPassword}
                    aria-pressed={showPassword}
                    className={cn(
                      'absolute top-1/2 end-1.5 inline-flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted transition-colors',
                      'hover:bg-subtle hover:text-fg',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                    )}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                {fieldErrors.password && (
                  <p
                    id={passwordErrorId}
                    role="alert"
                    className="m-0 text-xs font-medium text-danger"
                  >
                    {fieldErrors.password}
                  </p>
                )}

                {mode === 'register' && (
                  <div
                    id={passwordRulesId}
                    className="mt-2 rounded-xl border border-border bg-subtle/60 p-3"
                  >
                    <p className="m-0 mb-2 text-xs font-semibold text-fg">
                      {fa.auth.passwordRulesTitle}
                    </p>
                    <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0 sm:grid-cols-2">
                      {passwordRules.map((rule) => (
                        <li
                          key={rule.key}
                          data-met={rule.met ? 'true' : 'false'}
                          className={cn(
                            'flex items-center gap-1.5 text-xs transition-colors',
                            rule.met
                              ? 'font-medium text-emerald-700 dark:text-emerald-400'
                              : 'text-muted',
                          )}
                        >
                          {rule.met ? (
                            <CircleCheck
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <Circle
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>{rule.label}</span>
                          <span className="sr-only">
                            {rule.met ? fa.auth.passwordRuleMet : fa.auth.passwordRulePending}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <Button
                type="submit"
                size="lg"
                isLoading={isSubmitting}
                className="mt-2 w-full"
              >
                {isSubmitting
                  ? mode === 'login'
                    ? fa.auth.loggingIn
                    : fa.auth.registering
                  : mode === 'login'
                    ? fa.auth.loginButton
                    : fa.auth.registerButton}
              </Button>
            </form>
          </div>
        </Card>
      </main>
    </div>
  );
}
