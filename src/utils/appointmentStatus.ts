import type { Appointment, AppointmentStatus } from '../types/clinic';
import { translateAppointmentStatus } from '../i18n/translations';

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Presentation-only appointment state.
 *
 * These values describe how an appointment should be shown; they are never
 * written back to storage. `confirmed` and `late` remain explicit stored
 * statuses, while "missed" is derived only when a stored unconfirmed or
 * confirmed appointment's start time has already passed.
 */
export type AppointmentPresentation =
  | 'unconfirmed'
  | 'confirmed'
  | 'late'
  | 'missed'
  | 'cancelled'
  | 'arrived'
  | 'in-session'
  | 'completed';

export type AppointmentTone = 'blue' | 'green' | 'yellow' | 'red' | 'gray' | 'teal';

/** Shared classes so calendar blocks and status pills never drift apart. */
export const APPOINTMENT_TONE_CLASSES: Record<AppointmentTone, string> = {
  blue: 'border-appt-blue-line bg-appt-blue-bg text-appt-blue',
  green: 'border-appt-green-line bg-appt-green-bg text-appt-green',
  yellow: 'border-appt-yellow-line bg-appt-yellow-bg text-appt-yellow',
  red: 'border-appt-red-line bg-appt-red-bg text-appt-red',
  gray: 'border-appt-gray-line bg-appt-gray-bg text-appt-gray',
  teal: 'border-appt-teal-line bg-appt-teal-bg text-appt-teal',
};

type PresentationAppointment = Pick<
  Appointment,
  'status' | 'date' | 'startHour' | 'durationMinutes'
>;

/**
 * The clinic operates against its configured "today" key (the seed calendar's
 * date) while using the device's current clock for the time of day. This keeps
 * deterministic demo data meaningful and still lets a live day roll forward.
 */
export function getOperationalNow(
  todayDate: string,
  realNow: Date = new Date()
): Date {
  const [year, month, day] = todayDate.split('-').map(Number);
  return new Date(
    year,
    month - 1,
    day,
    realNow.getHours(),
    realNow.getMinutes(),
    realNow.getSeconds(),
    realNow.getMilliseconds()
  );
}

export function hasAppointmentStarted(
  appointment: PresentationAppointment,
  now: Date
): boolean {
  const nowKey = localDateKey(now);
  if (appointment.date < nowKey) return true;
  if (appointment.date > nowKey) return false;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return appointment.startHour * 60 < nowMinutes;
}

export function getAppointmentPresentation(
  appointment: PresentationAppointment,
  now: Date
): AppointmentPresentation {
  switch (appointment.status) {
    case 'cancelled':
      return 'cancelled';
    case 'completed':
      return 'completed';
    case 'in-session':
      return 'in-session';
    case 'checked-in':
    case 'waiting':
      return 'arrived';
    case 'late':
      return 'late';
    case 'scheduled':
      return hasAppointmentStarted(appointment, now) ? 'missed' : 'unconfirmed';
    case 'confirmed':
      return hasAppointmentStarted(appointment, now) ? 'missed' : 'confirmed';
  }
}

export function appointmentToneForPresentation(
  presentation: AppointmentPresentation
): AppointmentTone {
  switch (presentation) {
    case 'unconfirmed':
      return 'blue';
    case 'confirmed':
      return 'green';
    case 'late':
      return 'yellow';
    case 'missed':
      return 'red';
    case 'cancelled':
      return 'gray';
    case 'arrived':
    case 'in-session':
    case 'completed':
      return 'teal';
  }
}

export function getAppointmentTone(
  appointment: PresentationAppointment,
  now: Date
): AppointmentTone {
  return appointmentToneForPresentation(
    getAppointmentPresentation(appointment, now)
  );
}

/** Colour-blind-safe label: colour is never the only signal. */
export function getAppointmentPresentationLabel(
  appointment: PresentationAppointment,
  now: Date,
  locale: 'en' | 'ar'
): string {
  const presentation = getAppointmentPresentation(appointment, now);
  if (presentation === 'unconfirmed') {
    return locale === 'ar' ? 'بانتظار التأكيد' : 'Awaiting Confirmation';
  }
  if (presentation === 'missed') {
    return locale === 'ar' ? 'لم يحضر' : 'Not Arrived';
  }
  return translateAppointmentStatus(appointment.status, locale);
}

/** Appointment statuses whose schedule can still be changed. */
export function isAppointmentMovable(status: AppointmentStatus): boolean {
  return status !== 'completed' && status !== 'cancelled';
}

/** Operational roles allowed to confirm, mark late and check patients in. */
export function canManageAppointmentFlow(role: string): boolean {
  return role === 'owner' || role === 'admin' || role === 'receptionist';
}
