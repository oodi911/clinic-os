import { FormEvent, useState } from 'react';
import { AlertTriangle, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { AuthSession } from '../types/clinic';
import { useI18n } from '../i18n/I18nContext';
import { translateStaffManagementError } from '../i18n/translations';
import { changePassword } from '../services/authService';
import { PhysioButtonLoader } from './ui/PhysioLoaders';

interface ChangePasswordViewProps {
  session: AuthSession;
  deviceId: string;
  onPasswordChanged: (session: AuthSession) => void;
  onSignOut: () => void;
}

const FIELD_CLASS =
  'h-12 w-full rounded-xl border border-line bg-canvas px-3.5 typo-control text-ink shadow-card transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 dark:border-line dark:bg-surface dark:text-ink';

export function ChangePasswordView({
  session,
  deviceId,
  onPasswordChanged,
  onSignOut,
}: ChangePasswordViewProps) {
  const { locale, tx } = useI18n();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (newPassword.length < 8) {
      setError(translateStaffManagementError('ERR_WEAK_PASSWORD', locale));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(
        tx('The new passwords do not match.', 'كلمتا المرور الجديدتان غير متطابقتين.')
      );
      return;
    }
    setSubmitting(true);
    try {
      const result = await changePassword({
        currentPassword,
        newPassword,
        deviceId,
      });
      if (!result.ok) {
        setError(
          translateStaffManagementError(result.errorCode ?? result.error, locale)
        );
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onPasswordChanged(result.session);
    } catch {
      setError(
        tx('Unable to reach the authentication server.', 'تعذر الاتصال بخادم المصادقة.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10 dark:bg-canvas">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-card dark:border-line dark:bg-surface sm:p-8">
        <div className="mb-5 flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary dark:bg-primary/20">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="typo-page-title tracking-tight">
              {tx('Change temporary password', 'تغيير كلمة المرور المؤقتة')}
            </h1>
            <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
              {tx(
                'A temporary password must be replaced before clinic data can be accessed.',
                'يجب استبدال كلمة المرور المؤقتة قبل الوصول إلى بيانات العيادة.'
              )}
            </p>
          </div>
        </div>

        <div className="mb-5 flex items-center gap-2 rounded-xl bg-primary-bg px-3 py-2 text-primary">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="typo-helper">
            {session.user.displayName} · {session.user.username}
          </span>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2 rounded-xl border border-danger bg-danger-bg px-4 py-3 text-danger"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="typo-label">{error}</span>
          </div>
        )}

        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
          <label className="block">
            <span className="typo-label mb-1.5 block text-ink-muted dark:text-ink-muted">
              {tx('Current temporary password', 'كلمة المرور المؤقتة الحالية')}
            </span>
            <input
              data-testid="change-password-current"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className={FIELD_CLASS}
            />
          </label>
          <label className="block">
            <span className="typo-label mb-1.5 block text-ink-muted dark:text-ink-muted">
              {tx('New password (8+ characters)', 'كلمة المرور الجديدة (٨ أحرف على الأقل)')}
            </span>
            <input
              data-testid="change-password-new"
              type="password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className={FIELD_CLASS}
            />
          </label>
          <label className="block">
            <span className="typo-label mb-1.5 block text-ink-muted dark:text-ink-muted">
              {tx('Confirm new password', 'تأكيد كلمة المرور الجديدة')}
            </span>
            <input
              data-testid="change-password-confirm"
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className={FIELD_CLASS}
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            data-testid="change-password-submit"
            className="typo-btn inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 typo-control text-white shadow-card transition hover:bg-primary-hover disabled:opacity-60"
          >
            {submitting ? (
              <PhysioButtonLoader />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            )}
            {submitting
              ? tx('Saving…', 'جارٍ الحفظ...')
              : tx('Set New Password', 'تعيين كلمة المرور الجديدة')}
          </button>
        </form>

        <button
          type="button"
          onClick={onSignOut}
          className="typo-btn mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-ink hover:bg-canvas dark:border-line dark:text-ink"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {tx('Sign out', 'تسجيل الخروج')}
        </button>
      </div>
    </div>
  );
}
