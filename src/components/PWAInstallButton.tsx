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
      <span className="inline-flex h-9 items-center rounded-lg border border-[#A8BDA8] bg-[#E8F0E8] px-3 typo-label text-[#176B67] dark:border-[#36504A] dark:bg-[#1D3732] dark:text-[#75C5B4]">
        {tx('Installed Offline App', 'تطبيق العمل دون اتصال مثبّت')}
      </span>
    );
  }

  if (!canInstall) {
    if (compact) return null;
    return (
      <span className="inline-flex min-h-9 items-center rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] px-3 py-1.5 typo-helper text-[#64748B] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#B3C3BD]">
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
      className="typo-btn inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#168C83] bg-white px-3 typo-label text-[#168C83] hover:bg-[#E8F0E8] transition-colors dark:border-[#75C5B4] dark:bg-[#213633] dark:text-[#75C5B4] dark:hover:bg-[#1D3732]"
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
