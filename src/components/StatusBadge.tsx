import type { Appointment, AppointmentStatus } from '../types/clinic';
import { TODAY_DATE } from '../data/clinicSeed';
import { useI18n } from '../i18n/I18nContext';
import { translateAppointmentStatus } from '../i18n/translations';
import {
  appointmentToneForPresentation,
  getAppointmentPresentation,
  getAppointmentPresentationLabel,
  getOperationalNow,
  type AppointmentPresentation,
} from '../utils/appointmentStatus';
import { StatusPill, type StatusTone } from './ui';

interface StatusBadgeProps {
  status: AppointmentStatus;
  /** Pass the appointment to derive time-based presentation (e.g. not arrived). */
  appointment?: Pick<Appointment, 'date' | 'startHour' | 'durationMinutes'>;
  now?: Date;
}

/** Status-only fallback; derived from the same palette as time-based views. */
const STATUS_TONES: Record<AppointmentStatus, StatusTone> = {
  scheduled: appointmentToneForPresentation('unconfirmed'),
  confirmed: appointmentToneForPresentation('confirmed'),
  late: appointmentToneForPresentation('late'),
  waiting: appointmentToneForPresentation('arrived'),
  'checked-in': appointmentToneForPresentation('arrived'),
  'in-session': appointmentToneForPresentation('in-session'),
  completed: appointmentToneForPresentation('completed'),
  cancelled: appointmentToneForPresentation('cancelled'),
};

const PRESENTATION_TONES: Record<AppointmentPresentation, StatusTone> = {
  unconfirmed: appointmentToneForPresentation('unconfirmed'),
  confirmed: appointmentToneForPresentation('confirmed'),
  late: appointmentToneForPresentation('late'),
  missed: appointmentToneForPresentation('missed'),
  cancelled: appointmentToneForPresentation('cancelled'),
  arrived: appointmentToneForPresentation('arrived'),
  'in-session': appointmentToneForPresentation('in-session'),
  completed: appointmentToneForPresentation('completed'),
};

/** Thin adapter: translated appointment status rendered with the shared pill primitive. */
export function StatusBadge({ status, appointment, now }: StatusBadgeProps) {
  const { locale } = useI18n();
  if (!appointment) {
    return <StatusPill label={translateAppointmentStatus(status, locale)} tone={STATUS_TONES[status]} />;
  }

  const asOf = now ?? getOperationalNow(TODAY_DATE);
  const presentation = getAppointmentPresentation({ ...appointment, status }, asOf);
  return (
    <StatusPill
      label={getAppointmentPresentationLabel({ ...appointment, status }, asOf, locale)}
      tone={PRESENTATION_TONES[presentation]}
    />
  );
}
