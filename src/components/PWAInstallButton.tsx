import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useI18n } from '../i18n/I18nContext';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { canInstall, isInstalled, installApp } = usePWAInstall();
  const { tx } = useI18n();

  if (isInstalled) {
    if (compact) return null;
    return (
      <span className="inline-flex h-9 items-center rounded-lg border border-line-strong bg-success-bg px-3 typo-label text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text">
        {tx('Installed Offline App', 'تطبيق العمل دون اتصال مثبّت')}
      </span>
    );
  }

  if (!canInstall) {
    if (compact) return null;
    return (
      <span className="inline-flex min-h-9 items-center rounded-lg border border-line bg-canvas px-3 py-1.5 typo-helper text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted">
        {tx('Offline Cache Ready', 'ذاكرة العمل دون اتصال جاهزة')}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        void installApp();
      }}
      aria-label={tx('Install Clinic OS app', 'تثبيت تطبيق Clinic OS')}
      className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary bg-white px-3 typo-label text-primary hover:bg-success-bg transition-colors dark:border-accent-text dark:bg-surface dark:text-accent-text dark:hover:bg-success-bg"
    >
      <Download className="h-3.5 w-3.5" />
      <span>
        {compact
          ? tx('Install', 'تثبيت')
          : tx('Install Clinic OS', 'تثبيت Clinic OS')}
      </span>
    </button>
  );
}
