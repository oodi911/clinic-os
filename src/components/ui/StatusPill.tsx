import type { ReactNode } from 'react';
import { APPOINTMENT_TONE_CLASSES, type AppointmentTone } from '../../utils/appointmentStatus';

/**
 * Generic status pill. Replaces the repeated
 * "typo-label rounded border ... dark:..." inline pattern.
 * Always renders the translated label — colour is never the only signal.
 */

export type StatusTone =
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'critical'
  | AppointmentTone;

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: 'border-line bg-canvas text-ink-muted',
  success: 'border-success-line bg-success-bg text-success',
  warning: 'border-warning-line bg-warning-bg text-warning',
  danger: 'border-danger-line bg-danger-bg text-danger',
  info: 'border-info-line bg-info-bg text-info',
  critical: 'border-critical-line bg-critical-bg text-critical',
  ...APPOINTMENT_TONE_CLASSES,
};

export interface StatusPillProps {
  tone?: StatusTone;
  label: ReactNode;
  dot?: boolean;
  className?: string;
}

export function StatusPill({
  tone = 'neutral',
  label,
  dot = false,
  className,
}: StatusPillProps) {
  return (
    <span
      className={[
        'typo-label inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5',
        TONE_CLASSES[tone],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-current"
        />
      ) : null}
      {label}
    </span>
  );
}
