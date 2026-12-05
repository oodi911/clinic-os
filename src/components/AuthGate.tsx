import { FormEvent, useState } from 'react';
import {
  Activity,
  Globe,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import { AppLocale } from '../i18n/translations';
import { AuthSession } from '../types/clinic';
import { loginWithCredentials } from '../services/authService';

interface AuthGateProps {
  locale: AppLocale;
  onChangeLocale: (locale: AppLocale) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  deviceId: string;
  onAuthenticated: (session: AuthSession) => void;
  onAuthFailureReport?: (message: string, code: string) => void;
}

const DEMO_CREDENTIALS = [
  {
    roleLabelEn: 'Super Admin / Owner & Director PT',
    roleLabelAr: 'المدير الأعلى / مالك العيادة',
    nameEn: 'Dr. Clara Chen',
    nameAr: 'د. كلارا تشين',
    username: 'clara.chen',
    password: 'ClinicOwner!2026',
    scopeEn: 'Full access, discount policy, payment methods CRUD & monitoring',
    scopeAr: 'صلاحية كاملة، سياسة الخصم، إدارة طرق الدفع والمراقبة',
  },
  {
    roleLabelEn: 'Clinic Operations Admin',
    roleLabelAr: 'مدير تشغيل العيادة',
    nameEn: 'Nadia Farid',
    nameAr: 'نادية فريد',
    username: 'nadia.admin',
    password: 'ClinicAdmin!2026',
    scopeEn: 'Clinic operations, custody close, printer & intake settings (policy locked)',
    scopeAr: 'تشغيل العيادة، إغلاق العهدة، إعدادات الطابعة والتسجيل',
  },
  {
    roleLabelEn: 'Front Desk & Cashier',
    roleLabelAr: 'الاستقبال وأمين الصندوق',
    nameEn: 'Layla Hassan',
    nameAr: 'ليلى حسن',
    username: 'layla.hassan',
    password: 'ClinicDesk!2026',
    scopeEn: 'Reception, appointments, cashier, refunds & handovers',
    scopeAr: 'الاستقبال، المواعيد، الكاشير، الاسترداد وتسليم العهدة',
  },
  {
    roleLabelEn: 'Physiotherapist',
    roleLabelAr: 'أخصائي العلاج الطبيعي',
    nameEn: 'Dr. Alexander Bennett',
    nameAr: 'د. ألكسندر بينيت',
    username: 'alex.bennett',
    password: 'ClinicPT!2026',
    scopeEn: 'Clinical EMR, treatment sessions & 3D body annotations',
    scopeAr: 'الملف الطبي، جلسات العلاج، وتوثيق الجسم ثلاثي الأبعاد',
  },
];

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
  const [username, setUsername] = useState('clara.chen');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
      className="flex min-h-screen flex-col justify-between bg-[#F8F7F4] px-4 py-6 text-[#101D31] dark:bg-[#0B1524] dark:text-[#F4F6FA]"
    >
      {/* Top utility controls */}
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#101D31] via-[#1B3354] to-[#294F7F] text-[#D6B978] shadow-sm ring-1 ring-[#D6B978]/30">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <p className="typo-section-title leading-tight text-[#101D31] dark:text-[#F4F6FA]">
              Clinic OS
            </p>
            <p className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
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
            className="inline-flex h-10 items-center rounded-xl border border-[#DDE4EE] bg-white/90 p-1 shadow-xs backdrop-blur-md dark:border-white/10 dark:bg-[#0D1A2D]"
          >
            <button
              type="button"
              onClick={() => onChangeLocale('en')}
              className={`inline-flex h-8 min-w-[72px] items-center justify-center gap-1 rounded-lg px-2.5 typo-label transition-all ${
                locale === 'en'
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>English</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLocale('ar')}
              className={`inline-flex h-8 min-w-[72px] items-center justify-center rounded-lg px-2.5 typo-label transition-all ${
                locale === 'ar'
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              العربية
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={isAr ? 'تبديل المظهر' : 'Toggle theme'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DDE4EE] bg-white/90 text-[#101D31] shadow-xs backdrop-blur-md transition-colors hover:bg-[#F1F5FA] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
          >
            {darkMode ? <Sun className="h-4 w-4 text-[#D6B978]" /> : <Moon className="h-4 w-4 text-[#294F7F]" />}
          </button>
        </div>
      </div>

      {/* Main auth grid */}
      <div className="mx-auto my-8 grid w-full max-w-5xl gap-6 lg:grid-cols-12">
        <div className="glass-surface relative overflow-hidden rounded-2xl p-6 lg:col-span-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#101D31] via-[#294F7F] to-[#D6B978]" />
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#294F7F]/20 bg-[#F1F5FA] text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="typo-page-title text-[#101D31] dark:text-[#F4F6FA]">
                {isAr ? 'تسجيل دخول الطاقم السريري' : 'Staff Clinical Sign-In'}
              </h1>
              <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {isAr
                  ? 'مصادقة محمية بالخادم مع تحكم صارم في الصلاحيات'
                  : 'Server-verified HTTP-only session with strict RBAC isolation'}
              </p>
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 typo-label text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="auth-username"
                className="mb-1.5 block typo-label text-[#101D31] dark:text-[#F4F6FA]"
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
                className="h-11 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3.5 typo-control text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block typo-label text-[#101D31] dark:text-[#F4F6FA]"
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
                className="h-11 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3.5 typo-control text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="typo-btn inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#101D31] px-4 typo-control text-white shadow-xs transition-colors hover:bg-[#1B2F4D] disabled:opacity-60 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
            >
              <Lock className="h-4 w-4 text-[#D6B978]" />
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
        </div>

        {/* Role Quick-Fill Staff Directory */}
        <div className="glass-surface relative overflow-hidden rounded-2xl p-6 lg:col-span-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#168C83] via-[#294F7F] to-[#D6B978]" />
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D6B978]/40 bg-[#FDF8EC] text-[#8A6920] dark:border-[#D6B978]/30 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]">
              <KeyRound className="h-4 w-4" />
            </div>
            <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {isAr ? 'حسابات أدوار العيادة المعتمدة' : 'Clinic Role Accounts'}
            </h2>
          </div>
          <p className="mb-4 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
            {isAr
              ? 'اختر حساباً لتعبئة بيانات الدخول أو تسجيل الدخول المباشر عبر خادم المصادقة الحقيقي.'
              : 'Select a verified clinic staff account to pre-fill credentials or sign in via the authenticated server endpoint.'}
          </p>

          <div className="space-y-3">
            {DEMO_CREDENTIALS.map((acc) => (
              <div
                key={acc.username}
                className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 transition-colors hover:border-[#294F7F]/35 dark:border-white/10 dark:bg-[#0E1B2F]/80 dark:hover:border-[#294F7F]/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="typo-control font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      {isAr ? acc.nameAr : acc.nameEn}
                    </p>
                    <p className="typo-label text-[#168C83] dark:text-[#75C5B4]">
                      {isAr ? acc.roleLabelAr : acc.roleLabelEn}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setUsername(acc.username);
                      setPassword(acc.password);
                      void performLogin(acc.username, acc.password);
                    }}
                    className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#294F7F]/30 bg-white px-3 typo-label text-[#294F7F] shadow-xs transition-colors hover:bg-[#F1F5FA] dark:border-[#294F7F]/50 dark:bg-[#132238] dark:text-[#C5D8F2] dark:hover:bg-[#1A2D49]"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>{isAr ? 'دخول بهذا الدور' : 'Sign In as Role'}</span>
                  </button>
                </div>
                <p className="mt-1.5 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {isAr ? acc.scopeAr : acc.scopeEn}
                </p>
                <p className="mt-1 font-mono-data ltr-isolate typo-helper text-[#52637A] dark:text-[#94A3B8]">
                  {acc.username} / {acc.password}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <p className="text-center typo-helper text-[#52637A] dark:text-[#B8C4D5]">
        {isAr
          ? 'بيانات المرضى والمدفوعات مشفرة محلياً عبر AES-GCM ومزامنة مع SQLite'
          : 'Client storage AES-256-GCM encrypted • Authoritative SQLite WAL persistence'}
      </p>
    </div>
  );
}
