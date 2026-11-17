import { AppointmentStatus } from '../types/clinic';
import { useI18n } from '../i18n/I18nContext';
import { translateAppointmentStatus } from '../i18n/translations';

interface StatusBadgeProps {
  status: AppointmentStatus;
}

const STATUS_CLASSES: Record<AppointmentStatus, string> = {
  waiting:
    'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E] dark:bg-[#382A13] dark:border-[#FCD34D]/50 dark:text-[#FCD34D]',
  'checked-in':
    'bg-[#E8F0E8] border-[#A8BDA8] text-[#176B67] dark:bg-[#1D3732] dark:border-[#75C5B4]/40 dark:text-[#75C5B4]',
  'in-session':
    'bg-[#E0F2FE] border-[#7DD3FC] text-[#0369A1] dark:bg-[#152E3D] dark:border-[#38BDF8]/40 dark:text-[#38BDF8]',
  scheduled:
    'bg-[#F7F9F7] border-[#CBD5E1] text-[#334155] dark:bg-[#243336] dark:border-[#36504A] dark:text-[#B3C3BD]',
  completed:
    'bg-[#F1F5F9] border-[#CBD5E1] text-[#475569] dark:bg-[#243336] dark:border-[#36504A] dark:text-[#94A3B8]',
  cancelled:
    'bg-[#FEF2F2] border-[#F87171] text-[#991B1B] dark:bg-[#3B1C1D] dark:border-[#F87171]/60 dark:text-[#FCA5A5]',
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const { locale } = useI18n();
  return (
    <span
      className={`inline-flex min-h-[24px] items-center rounded px-2 py-0.5 typo-label font-semibold border whitespace-nowrap shrink-0 ${STATUS_CLASSES[status]}`}
    >
      {translateAppointmentStatus(status, locale)}
    </span>
  );
}
