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
      <span className="inline-flex h-9 items-center rounded-lg border border-[#168C83]/30 bg-[#E9F5F2] px-3 typo-label text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
        {tx('Installed Offline App', 'تطبيق العمل دون اتصال مثبّت')}
      </span>
    );
  }

  if (!canInstall) {
    if (compact) return null;
    return (
      <span className="inline-flex min-h-9 items-center rounded-lg border border-[#DDE4EE] bg-[#F8F7F4]/90 px-3 py-1.5 typo-helper text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]">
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
      className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#168C83]/45 bg-[#E9F5F2] px-3 typo-label text-[#176B67] hover:bg-[#DDF0EB] transition-colors dark:border-[#168C83]/40 dark:bg-[#168C83]/20 dark:text-[#75C5B4] dark:hover:bg-[#168C83]/30"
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
