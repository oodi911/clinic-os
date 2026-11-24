import type {
  Appointment,
  AuthUser,
  Therapist,
  TreatmentRoom,
  UserRole,
  VisitType,
} from '../types/clinic';
import {
  detectAppointmentConflict,
  type ConflictResult,
  canAccessScreen,
} from './clinicLogic';
import {
  CALENDAR_SLOT_MINUTES,
  CLINIC_DAY_END_HOUR,
  hourToMinutes,
  isIsoDate,
  isWithinClinicHours,
} from './calendar';
import { isAppointmentMovable } from './appointmentStatus';

/**
 * Validation for interactive appointment moves.
 *
 * This module is deliberately pure: the drag surface only computes an
 * intended target, and this function decides whether that target is safe to
 * submit. It uses the existing conflict/availability helpers and never creates
 * a `forceOverride` flag — overrides must go through the existing explicit
 * conflict-resolution workflow.
 */

export const ALLOWED_RESCHEDULE_DURATIONS = [30, 45, 60] as const;

export interface AppointmentMoveTarget {
  date: string;
  startHour: number;
  durationMinutes: number;
  therapistId: string;
  room: TreatmentRoom;
  visitType: VisitType;
}

export interface AppointmentMoveRequest {
  appointmentId: string;
  role: UserRole;
  currentUser: AuthUser | null;
  appointments: Appointment[];
  therapists: Therapist[];
  target: AppointmentMoveTarget;
  locale: 'en' | 'ar';
}

export interface AppointmentMoveValidation {
  ok: boolean;
  /** Machine-readable reason; null when the move is valid. */
  reason:
    | 'NOT_FOUND'
    | 'FORBIDDEN_ROLE'
    | 'FORBIDDEN_THERAPIST_SCOPE'
    | 'INVALID_ID'
    | 'INVALID_DATE'
    | 'INVALID_TIME'
    | 'INVALID_DURATION'
    | 'INVALID_THERAPIST'
    | 'INVALID_ROOM'
    | 'LOCKED_STATUS'
    | 'CONFLICT'
    | null;
  message: string | null;
  conflict: ConflictResult | null;
  target: AppointmentMoveTarget | null;
}

export interface AppointmentMovePayload {
  entityType: 'appointment';
  entityId: string;
  operationType: 'update';
  payload: { appointment: Appointment };
}

const MESSAGES: Record<
  Exclude<AppointmentMoveValidation['reason'], null>,
  { en: string; ar: string }
> = {
  NOT_FOUND: { en: 'Appointment not found.', ar: 'الموعد غير موجود.' },
  FORBIDDEN_ROLE: {
    en: 'Your role cannot reschedule appointments.',
    ar: 'دورك لا يسمح بإعادة جدولة المواعيد.',
  },
  FORBIDDEN_THERAPIST_SCOPE: {
    en: 'You can only move appointments assigned to you.',
    ar: 'يمكنك نقل مواعيدك المخصصة لك فقط.',
  },
  INVALID_ID: { en: 'Invalid appointment identifier.', ar: 'معرّف الموعد غير صالح.' },
  INVALID_DATE: { en: 'Invalid appointment date.', ar: 'تاريخ الموعد غير صالح.' },
  INVALID_TIME: {
    en: 'Choose a 30-minute slot inside clinic hours.',
    ar: 'اختر فترة 30 دقيقة داخل ساعات العمل.',
  },
  INVALID_DURATION: {
    en: 'Duration must be 30, 45, or 60 minutes.',
    ar: 'يجب أن تكون المدة 30 أو 45 أو 60 دقيقة.',
  },
  INVALID_THERAPIST: { en: 'Invalid therapist.', ar: 'الأخصائي غير صالح.' },
  INVALID_ROOM: {
    en: 'Room does not match the visit type.',
    ar: 'الغرفة لا تطابق نوع الزيارة.',
  },
  LOCKED_STATUS: {
    en: 'Completed or cancelled appointments cannot be moved.',
    ar: 'لا يمكن نقل الجلسات المكتملة أو الملغاة.',
  },
  CONFLICT: { en: 'Scheduling conflict.', ar: 'تعارض في الجدول.' },
};

function result(
  reason: AppointmentMoveValidation['reason'],
  locale: 'en' | 'ar',
  extra?: Partial<AppointmentMoveValidation>
): AppointmentMoveValidation {
  return {
    ok: false,
    reason,
    message: reason ? MESSAGES[reason][locale] : null,
    conflict: null,
    target: null,
    ...extra,
  };
}

function normalizeTarget(target: AppointmentMoveTarget): AppointmentMoveTarget {
  const isHomeVisit = target.visitType === 'Home Visit';
  return {
    ...target,
    startHour: Number(target.startHour),
    durationMinutes: Number(target.durationMinutes),
    room: isHomeVisit
      ? 'Home Visit'
      : target.room === 'Home Visit'
        ? 'Room 1'
        : target.room,
  };
}

export function validateAppointmentMove(
  request: AppointmentMoveRequest
): AppointmentMoveValidation {
  const { locale, role, currentUser, appointments, therapists } = request;
  const target = normalizeTarget(request.target);
  const appointment = appointments.find((a) => a.id === request.appointmentId);

  if (!appointment) return result('NOT_FOUND', locale);
  if (!canAccessScreen(role, 'appointments')) {
    return result('FORBIDDEN_ROLE', locale);
  }
  if (
    !request.appointmentId ||
    request.appointmentId !== appointment.id
  ) {
    return result('INVALID_ID', locale);
  }
  if (!isAppointmentMovable(appointment.status)) {
    return result('LOCKED_STATUS', locale);
  }
  if (role === 'therapist') {
    if (
      !currentUser?.therapistId ||
      appointment.therapistId !== currentUser.therapistId ||
      target.therapistId !== currentUser.therapistId
    ) {
      return result('FORBIDDEN_THERAPIST_SCOPE', locale);
    }
  }

  if (!isIsoDate(target.date)) return result('INVALID_DATE', locale);
  if (
    !isWithinClinicHours(target.startHour) ||
    !Number.isFinite(target.startHour) ||
    hourToMinutes(target.startHour) % CALENDAR_SLOT_MINUTES !== 0
  ) {
    return result('INVALID_TIME', locale);
  }
  if (
    !ALLOWED_RESCHEDULE_DURATIONS.includes(
      target.durationMinutes as (typeof ALLOWED_RESCHEDULE_DURATIONS)[number]
    )
  ) {
    return result('INVALID_DURATION', locale);
  }
  const endHour = target.startHour + target.durationMinutes / 60;
  if (endHour > CLINIC_DAY_END_HOUR) return result('INVALID_TIME', locale);

  if (!therapists.some((therapist) => therapist.id === target.therapistId)) {
    return result('INVALID_THERAPIST', locale);
  }
  if (
    target.visitType === 'Home Visit'
      ? target.room !== 'Home Visit'
      : target.room !== 'Room 1' && target.room !== 'Room 2'
  ) {
    return result('INVALID_ROOM', locale);
  }

  const therapist = therapists.find((t) => t.id === target.therapistId);
  const conflict = detectAppointmentConflict(
    appointments,
    target,
    appointment.id,
    locale,
    therapist?.status
  );
  if (conflict.hasConflict) {
    return result('CONFLICT', locale, {
      message: conflict.message ?? MESSAGES.CONFLICT[locale],
      conflict,
    });
  }

  return {
    ok: true,
    reason: null,
    message: null,
    conflict: null,
    target,
  };
}

/** Build the existing outbox payload shape; never adds an override flag. */
export function buildAppointmentMovePayload(
  appointment: Appointment,
  target: AppointmentMoveTarget
): AppointmentMovePayload {
  return {
    entityType: 'appointment',
    entityId: appointment.id,
    operationType: 'update',
    payload: {
      appointment: {
        ...appointment,
        date: target.date,
        startHour: target.startHour,
        durationMinutes: target.durationMinutes,
        therapistId: target.therapistId,
        room: target.room,
        visitType: target.visitType,
      },
    },
  };
}

export function appointmentMoveUpdates(target: AppointmentMoveTarget) {
  return {
    date: target.date,
    startHour: target.startHour,
    durationMinutes: target.durationMinutes,
    therapistId: target.therapistId,
    room: target.room,
    visitType: target.visitType,
  };
}

export type MoveFeedbackStatus =
  | 'synced'
  | 'duplicate-ignored'
  | 'conflict'
  | 'rejected'
  | 'blocked'
  | 'error'
  | 'queued';

export interface MoveFeedback {
  status: MoveFeedbackStatus;
  error?: string;
}

export interface MoveFeedbackMessage extends MoveFeedback {
  ok: boolean;
  message: string;
}

export function summarizeMoveFeedback(
  feedback: MoveFeedback[],
  locale: 'en' | 'ar'
): MoveFeedbackMessage {
  const failing = feedback.find(
    (item) =>
      item.status === 'conflict' ||
      item.status === 'rejected' ||
      item.status === 'blocked' ||
      item.status === 'error'
  );
  if (failing) {
    return {
      ok: false,
      status: failing.status,
      message:
        failing.status === 'conflict'
          ? locale === 'ar'
            ? 'تعذر نقل الموعد: يوجد تعارض في الجدول.'
            : 'Move rejected: the server reported a scheduling conflict.'
          : locale === 'ar'
            ? 'تعذر نقل الموعد. راجع حالة المزامنة.'
            : 'Move rejected. Check sync status for details.',
    };
  }
  if (feedback.some((item) => item.status === 'queued')) {
    return {
      ok: true,
      status: 'queued',
      message:
        locale === 'ar'
          ? 'تم وضع النقل في قائمة المزامنة وسيؤكد عند الاتصال.'
          : 'Move queued for authorized sync and will be confirmed when online.',
    };
  }
  return {
    ok: true,
    status: 'synced',
    message:
      locale === 'ar'
        ? 'تم تأكيد النقل بواسطة الخادم.'
        : 'Move confirmed by the server.',
  };
}
