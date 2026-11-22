import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Globe,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import rehabBackground from '../assets/images/clinic-rehab-background.svg';
import { PhysioButtonLoader } from './ui/PhysioLoaders';
import { AppLocale } from '../i18n/translations';
import { AuthSession } from '../types/clinic';
import {
  DemoStaffAccount,
  fetchDemoAccounts,
  loginWithCredentials,
} from '../services/authService';

interface AuthGateProps {
  locale: AppLocale;
  onChangeLocale: (locale: AppLocale) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  deviceId: string;
  onAuthenticated: (session: AuthSession) => void;
  onAuthFailureReport?: (message: string, code: string) => void;
}

const GLASS_CARD =
  'glass-panel-strong rounded-[26px] border border-white/70 bg-white/85 dark:border-white/10 dark:bg-surface/90';

const FIELD_CLASS =
  'h-12 w-full rounded-xl border border-line bg-white/90 px-3.5 typo-control text-ink shadow-card transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 dark:border-line dark:bg-surface/90 dark:text-ink dark:focus:border-accent-text dark:focus:ring-accent-text/20';

export function AuthGate({
  locale,
  onChangeLocale,
  darkMode,
  onToggleDarkMode,
  deviceId,
  onAuthenticated,
  onAuthFailureReport,
}: AuthGateProps) {
  const isAr = locale === 'ar';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [demoAccounts, setDemoAccounts] = useState<DemoStaffAccount[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchDemoAccounts()
      .then((accounts) => {
        if (active) setDemoAccounts(accounts);
      })
      .catch(() => {
        if (active) setDemoAccounts([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const performLogin = async (u: string, p: string) => {
    if (submitting) return;
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const res = await loginWithCredentials({
        username: u,
        password: p,
        deviceId,
      });
      if (!res.ok) {
        const msg = isAr
          ? 'اسم المستخدم أو كلمة المرور غير صحيحة.'
          : res.error || 'Invalid clinic staff credentials.';
        setErrorMessage(msg);
        onAuthFailureReport?.(msg, res.errorCode ?? 'ERR_INVALID_CREDENTIALS');
        return;
      }
      onAuthenticated(res.session);
    } catch {
      const msg = isAr
        ? 'تعذر الاتصال بخادم التحقق. يرجى التحقق من الشبكة.'
        : 'Unable to reach authentication server.';
      setErrorMessage(msg);
      onAuthFailureReport?.(msg, 'ERR_AUTH_NETWORK');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void performLogin(username, password);
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      lang={locale}
      className="relative min-h-screen overflow-hidden text-ink"
    >
      {/* Decorative clinical background — non-interactive, never carries patient data. */}
      <div aria-hidden="true" className="absolute inset-0">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${rehabBackground})` }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-white/82 via-white/70 to-white/90 dark:from-canvas/92 dark:via-violet-bg dark:to-canvas/95" />
        <div className="absolute -top-32 start-[8%] h-80 w-80 rounded-full bg-primary/12 blur-3xl dark:bg-primary/20" />
        <div className="absolute bottom-[-10rem] end-[4%] h-96 w-96 rounded-full bg-accent-mint/16 blur-3xl dark:bg-violet-accent/20" />
      </div>

      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 py-5 sm:px-6 lg:px-8">
        {/* Top utility controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-white shadow-card">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="text-start">
              <p className="typo-section-title leading-tight tracking-tight">Clinic OS</p>
              <p className="typo-label text-ink-muted dark:text-ink-muted">
                {isAr
                  ? 'نظام إدارة عيادات العلاج الطبيعي والتأهيل'
                  : 'Physiotherapy & Rehabilitation Clinic System'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label={isAr ? 'تبديل اللغة' : 'Language switcher'}
              className="glass-panel inline-flex h-10 items-center rounded-xl border border-white/80 bg-white/85 p-0.5 shadow-card backdrop-blur dark:border-white/10 dark:bg-surface/85"
            >
              <button
                type="button"
                onClick={() => onChangeLocale('en')}
                aria-pressed={locale === 'en'}
                className={`inline-flex h-9 min-w-[72px] items-center justify-center gap-1 rounded-lg px-2.5 typo-label transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                  locale === 'en'
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-ink-muted hover:text-ink dark:text-ink-muted dark:hover:text-white'
                }`}
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>English</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeLocale('ar')}
                aria-pressed={locale === 'ar'}
                className={`inline-flex h-9 min-w-[72px] items-center justify-center gap-1 rounded-lg px-2.5 typo-label transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                  locale === 'ar'
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-ink-muted hover:text-ink dark:text-ink-muted dark:hover:text-white'
                }`}
              >
                العربية
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={isAr ? 'تبديل المظهر' : 'Toggle theme'}
              className="glass-panel inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/80 bg-white/85 text-ink shadow-card backdrop-blur transition hover:bg-white focus:outline-none focus:ring-2 focus:ring-primary/40 dark:border-white/10 dark:bg-surface/85 dark:text-ink dark:hover:bg-surface-elevated"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Main auth layout */}
        <main className="flex flex-1 items-center justify-center py-8 sm:py-10">
          <div className="grid w-full max-w-5xl items-center gap-6 lg:grid-cols-[1.02fr_0.98fr]">
            {/* Brand / reassurance panel */}
            <section className={`${GLASS_CARD} hidden p-8 lg:block`}>
              <div className="mb-6 flex items-center gap-2 text-primary dark:text-accent-text">
                <span className="h-px flex-1 bg-current opacity-25" />
                <span className="typo-label uppercase tracking-[0.18em]">
                  {isAr ? 'رعاية سريرية موثوقة' : 'Trusted clinical care'}
                </span>
                <span className="h-px flex-1 bg-current opacity-25" />
              </div>

              <h2 className="typo-page-title max-w-md text-[28px] leading-tight text-ink dark:text-white sm:text-[32px]">
                {isAr
                  ? 'مساحة عمل آمنة لفرق العلاج الطبيعي والتأهيل.'
                  : 'A secure workspace for modern physiotherapy teams.'}
              </h2>
              <p className="typo-body mt-4 max-w-md leading-relaxed text-ink-muted dark:text-ink-muted">
                {isAr
                  ? 'جدولة دقيقة، سجلات علاجية محمية، وتدفق استقبال واضح—في مكان واحد.'
                  : 'Precise scheduling, protected treatment records, and a clear reception flow—in one place.'}
              </p>

              <div className="mt-8 grid gap-3 sm:grid-cols-2">
                {[
                  {
                    icon: ShieldCheck,
                    en: 'Server-verified access',
                    ar: 'وصول موثّق من الخادم',
                  },
                  {
                    icon: Activity,
                    en: 'Role-based isolation',
                    ar: 'عزل حسب الصلاحية',
                  },
                  {
                    icon: Lock,
                    en: 'Encrypted local records',
                    ar: 'سجلات محلية مشفّرة',
                  },
                  {
                    icon: ArrowUpRight,
                    en: 'Rehab-first workflow',
                    ar: 'تدفق يركز على التأهيل',
                  },
                ].map((item) => (
                  <div
                    key={item.en}
                    className="glass-panel flex items-center gap-2.5 rounded-2xl border border-line bg-white/70 px-3 py-2.5 dark:border-white/10 dark:bg-white/5"
                  >
                    <item.icon
                      className="h-4 w-4 shrink-0 text-primary dark:text-accent-text"
                      aria-hidden="true"
                    />
                    <span className="typo-label text-ink-muted dark:text-ink-muted">
                      {isAr ? item.ar : item.en}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Sign-in card */}
            <section className={`${GLASS_CARD} p-6 sm:p-8`}>
              <div className="mb-6 flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary dark:bg-primary/20 dark:text-accent-text">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-start">
                  <h1 className="typo-page-title tracking-tight">
                    {isAr ? 'تسجيل دخول الطاقم السريري' : 'Staff Clinical Sign-In'}
                  </h1>
                  <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                    {isAr
                      ? 'مصادقة محمية بالخادم مع تحكم صارم في الصلاحيات'
                      : 'Server-verified HTTP-only session with strict RBAC isolation'}
                  </p>
                </div>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="mb-5 rounded-xl border border-danger-line bg-danger-bg px-4 py-3 typo-label text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger"
                >
                  {errorMessage}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4" noValidate={false}>
                <div>
                  <label
                    htmlFor="auth-username"
                    className="mb-1.5 block typo-label font-medium text-ink-muted dark:text-ink-muted"
                  >
                    {isAr ? 'اسم المستخدم' : 'Username'}
                  </label>
                  <input
                    id="auth-username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className={FIELD_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="mb-1.5 block typo-label font-medium text-ink-muted dark:text-ink-muted"
                  >
                    {isAr ? 'كلمة المرور' : 'Password'}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isAr ? 'أدخل كلمة المرور' : 'Enter staff password'}
                    className={FIELD_CLASS}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="typo-btn mt-1 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 typo-control text-white shadow-card transition hover:bg-primary-hover focus:outline-none focus:ring-4 focus:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    <PhysioButtonLoader />
                  ) : (
                    <Lock className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {submitting
                      ? isAr
                        ? 'جارٍ التحقق...'
                        : 'Authenticating...'
                      : isAr
                        ? 'تسجيل الدخول الآمن'
                        : 'Sign In Securely'}
                  </span>
                </button>
              </form>

              {/* Development-only Demo Staff Directory */}
              {demoAccounts.length > 0 && (
                <div className="mt-7 border-t border-line pt-5 dark:border-white/10">
                  <div className="mb-3 flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-primary dark:text-accent-text" aria-hidden="true" />
                    <h2 className="typo-label font-semibold text-ink-muted dark:text-ink-muted">
                      {isAr ? 'حسابات أدوار العيادة المعتمدة' : 'Clinic Role Accounts'}
                    </h2>
                  </div>
                  <p className="mb-3 typo-helper leading-relaxed text-ink-muted dark:text-ink-muted">
                    {isAr
                      ? 'وضع التطوير مفعّل. اختر اسماً لملء اسم المستخدم، ثم أدخل كلمة المرور المحلية.'
                      : 'Development demo mode is enabled. Choose an account to fill its username, then enter your local demo password.'}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {demoAccounts.map((acc) => (
                      <div
                        key={acc.username}
                        className="glass-panel rounded-xl border border-line bg-white/75 p-3 dark:border-white/10 dark:bg-white/5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 text-start">
                            <p className="typo-label truncate font-semibold">{acc.displayName}</p>
                            <p className="typo-helper text-primary dark:text-accent-text">{acc.title}</p>
                          </div>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => {
                              setUsername(acc.username);
                              setPassword('');
                            }}
                            aria-label={`${isAr ? 'استخدام اسم المستخدم' : 'Use username'} ${acc.username}`}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-white text-primary transition hover:bg-primary/18 focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-50 dark:border-accent-text/30 dark:bg-surface dark:text-accent-text dark:hover:bg-primary/20"
                          >
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <p className="mt-1 truncate font-mono-data ltr-isolate typo-helper text-ink-muted dark:text-ink-faint">
                          {acc.username}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        </main>

        <p className="text-center typo-helper text-ink-muted dark:text-ink-muted">
          {isAr
            ? 'بيانات المرضى والمدفوعات مشفرة محلياً عبر AES-GCM ومزامنة مع SQLite'
            : 'Client storage AES-256-GCM encrypted • Authoritative SQLite WAL persistence'}
        </p>
      </div>
    </div>
  );
}
