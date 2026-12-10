import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Filter,
  Info,
  MoveRight,
  X,
} from 'lucide-react';
import type {
  Appointment,
  AppointmentStatus,
  AuthUser,
  Patient,
  Therapist,
  TreatmentPlan,
  TreatmentRoom,
  UserRole,
  VisitType,
} from '../types/clinic';
import { TODAY_DATE } from '../data/clinicSeed';
import {
  detectAppointmentConflict,
  formatHourTime,
} from '../utils/clinicLogic';
import { createEntityId } from '../utils/syncEngine';
import {
  CLINIC_DAY_END_HOUR,
  CLINIC_DAY_START_HOUR,
  CALENDAR_HOUR_HEIGHT,
  CALENDAR_SLOT_MINUTES,
  durationToHeight,
  formatCalendarRangeLabel,
  getCalendarDates,
  hourToMinutes,
  hourToOffset,
  parseIsoDate,
  shiftCalendarDate,
  type CalendarView,
} from '../utils/calendar';
import {
  readCalendarPreference,
  writeCalendarPreference,
} from '../utils/calendarPreferences';
import {
  ALLOWED_RESCHEDULE_DURATIONS,
  appointmentMoveUpdates,
  summarizeMoveFeedback,
  validateAppointmentMove,
  type AppointmentMoveTarget,
  type MoveFeedback,
  type MoveFeedbackMessage,
} from '../utils/appointmentCalendar';
import {
  APPOINTMENT_TONE_CLASSES,
  canManageAppointmentFlow,
  getAppointmentTone,
  getOperationalNow,
  isAppointmentMovable,
} from '../utils/appointmentStatus';
import { useI18n } from '../i18n/I18nContext';
import {
  translateAppointmentStatus,
  translatePackageName,
  translateRoom,
  translateTherapistLiveStatus,
  translateVisitType,
  translateWeekDay,
} from '../i18n/translations';
import {
  Button,
  Card,
  CONTROL_CLASSES,
  EmptyState,
  Field,
  IconButton,
  Modal,
  SelectField,
  StatusPill,
  TabButton,
} from './ui';
import { StatusBadge } from './StatusBadge';

interface AppointmentsViewProps {
  role: UserRole;
  currentUser: AuthUser | null;
  appointments: Appointment[];
  patients: Patient[];
  therapists: Therapist[];
  plans: TreatmentPlan[];
  isOnline: boolean;
  onBookAppointment: (appt: Appointment) => void;
  onRescheduleAppointment: (
    apptId: string,
    updates: {
      date: string;
      startHour: number;
      durationMinutes?: number;
      therapistId: string;
      room: TreatmentRoom;
      visitType: VisitType;
    }
  ) => Promise<MoveFeedback>;
  onUpdateStatus: (apptId: string, status: AppointmentStatus) => void;
  /** Optional deep link from the role Overview into the detail view. */
  focusedAppointmentId?: string | null;
}

type StatusFilter = AppointmentStatus | 'all';
type RoomFilter = TreatmentRoom | 'all';
type VisitFilter = VisitType | 'all';

interface DragState {
  appointmentId: string;
  originStartHour: number;
  pointerId: number;
  startX: number;
  startY: number;
  started: boolean;
  preview: { date: string; startHour: number } | null;
}

const TIME_SLOTS = Array.from(
  { length: (CLINIC_DAY_END_HOUR - CLINIC_DAY_START_HOUR) * 2 },
  (_, index) => CLINIC_DAY_START_HOUR + index / 2
);
const ROOM_OPTIONS: TreatmentRoom[] = ['Room 1', 'Room 2'];

const STATUS_OPTIONS: AppointmentStatus[] = [
  'scheduled',
  'confirmed',
  'late',
  'checked-in',
  'waiting',
  'in-session',
  'completed',
  'cancelled',
];

function compose(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** Simple lane allocation so overlapping blocks never cover each other. */
function layoutAppointments(items: Appointment[]) {
  const laneEnds: number[] = [];
  return items
    .slice()
    .sort((a, b) => a.startHour - b.startHour)
    .map((appointment) => {
      const start = appointment.startHour;
      let lane = laneEnds.findIndex((end) => end <= start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(0);
      }
      laneEnds[lane] = start + appointment.durationMinutes / 60;
      return { appointment, lane };
    });
}

function toolbarSelectClass(): string {
  return compose(CONTROL_CLASSES, 'h-10 w-auto px-3');
}

function compactFilterSelectClass(): string {
  return compose(
    CONTROL_CLASSES,
    'h-8 w-auto min-w-[104px] max-w-[180px] px-2.5 py-1'
  );
}

export function AppointmentsView({
  role,
  currentUser,
  appointments,
  patients,
  therapists,
  plans,
  isOnline,
  onBookAppointment,
  onRescheduleAppointment,
  onUpdateStatus,
  focusedAppointmentId,
}: AppointmentsViewProps) {
  const { locale, tx } = useI18n();
  const clinicNow = useMemo(() => getOperationalNow(TODAY_DATE), []);
  const [savedCalendarPreference] = useState(() => readCalendarPreference());
  const [view, setView] = useState<CalendarView>(savedCalendarPreference.view);
  const [anchorDate, setAnchorDate] = useState(savedCalendarPreference.anchorDate);
  const [therapistFilter, setTherapistFilter] = useState('all');
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [visitFilter, setVisitFilter] = useState<VisitFilter>('all');

  const [bookOpen, setBookOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [feedback, setFeedback] = useState<MoveFeedbackMessage | null>(null);
  const [bookError, setBookError] = useState<string | null>(null);
  const [bookForm, setBookForm] = useState({
    patientId: patients[0]?.id ?? '',
    therapistId: therapists[0]?.id ?? '',
    treatmentPlanId: '',
    date: TODAY_DATE,
    startHour: '9',
    durationMinutes: '45',
    visitType: 'In-Clinic' as VisitType,
    room: 'Room 1' as TreatmentRoom,
    reason: '',
  });
  const [editForm, setEditForm] = useState({
    date: TODAY_DATE,
    startHour: '9',
    durationMinutes: '45',
    therapistId: therapists[0]?.id ?? '',
    room: 'Room 1' as TreatmentRoom,
    visitType: 'In-Clinic' as VisitType,
  });
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!focusedAppointmentId) return;
    const focused = appointments.find(
      (appointment) => appointment.id === focusedAppointmentId
    );
    if (!focused) return;
    setSelectedId(focusedAppointmentId);
    setAnchorDate(focused.date);
    setTherapistFilter('all');
    setRoomFilter('all');
    setStatusFilter('all');
    setVisitFilter('all');
  }, [focusedAppointmentId, appointments]);

  // UI-only preference: never touches appointment records or sync operations.
  useEffect(() => {
    writeCalendarPreference({ view, anchorDate });
  }, [view, anchorDate]);

  // Success confirmations stay brief; validation errors remain until dismissed.
  useEffect(() => {
    if (!feedback?.ok) return;
    const timer = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const patientsById = useMemo(
    () => Object.fromEntries(patients.map((patient) => [patient.id, patient])),
    [patients]
  );
  const therapistsById = useMemo(
    () => Object.fromEntries(therapists.map((therapist) => [therapist.id, therapist])),
    [therapists]
  );

  const scopedAppointments = useMemo(() => {
    if (role !== 'therapist') return appointments;
    const therapistId = currentUser?.therapistId;
    if (!therapistId) return [];
    return appointments.filter((a) => a.therapistId === therapistId);
  }, [appointments, currentUser?.therapistId, role]);

  const visibleAppointments = useMemo(
    () =>
      scopedAppointments.filter((appointment) => {
        if (therapistFilter !== 'all' && appointment.therapistId !== therapistFilter)
          return false;
        if (roomFilter !== 'all' && appointment.room !== roomFilter) return false;
        if (statusFilter !== 'all' && appointment.status !== statusFilter)
          return false;
        if (visitFilter !== 'all' && appointment.visitType !== visitFilter)
          return false;
        return true;
      }),
    [scopedAppointments, therapistFilter, roomFilter, statusFilter, visitFilter]
  );

  const activeFilterCount = [
    therapistFilter !== 'all',
    roomFilter !== 'all',
    statusFilter !== 'all',
    visitFilter !== 'all',
  ].filter(Boolean).length;

  const clearFilters = useCallback(() => {
    setTherapistFilter('all');
    setRoomFilter('all');
    setStatusFilter('all');
    setVisitFilter('all');
  }, []);

  const days = useMemo(
    () => getCalendarDates(view, anchorDate),
    [view, anchorDate]
  );
  const formatBookDate = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    return (isoDate: string) => formatter.format(parseIsoDate(isoDate));
  }, [locale]);
  const selectedAppointment =
    scopedAppointments.find((appointment) => appointment.id === selectedId) ?? null;

  const canMoveAppointment = useCallback(
    (appointment: Appointment) =>
      isAppointmentMovable(appointment.status) &&
      (role !== 'therapist' ||
        (Boolean(currentUser?.therapistId) &&
          appointment.therapistId === currentUser?.therapistId)),
    [currentUser?.therapistId, role]
  );

  const submitMove = useCallback(
    async (appointment: Appointment, preview: { date: string; startHour: number }) => {
      const target: AppointmentMoveTarget = {
        date: preview.date,
        startHour: preview.startHour,
        durationMinutes: appointment.durationMinutes,
        therapistId: appointment.therapistId,
        room: appointment.room,
        visitType: appointment.visitType,
      };
      const validation = validateAppointmentMove({
        appointmentId: appointment.id,
        role,
        currentUser,
        appointments: scopedAppointments,
        therapists,
        target,
        locale,
      });
      if (!validation.ok || !validation.target) {
        setFeedback({
          ok: false,
          status: validation.reason === 'CONFLICT' ? 'conflict' : 'rejected',
          message: validation.message ?? tx('Invalid move.', 'نقل غير صالح.'),
        });
        return;
      }

      setSubmitting(true);
      setFeedback({
        ok: true,
        status: 'queued',
        message: tx('Checking with the clinic server…', 'جارٍ التحقق مع خادم العيادة…'),
      });
      try {
        const outcome = await onRescheduleAppointment(
          appointment.id,
          appointmentMoveUpdates(validation.target)
        );
        setFeedback(summarizeMoveFeedback([outcome], locale));
      } catch {
        setFeedback({
          ok: false,
          status: 'error',
          message: tx('Move could not be submitted.', 'تعذر إرسال النقل.'),
        });
      } finally {
        setSubmitting(false);
      }
    },
    [currentUser, locale, onRescheduleAppointment, role, scopedAppointments, therapists, tx]
  );

  const updateDrag = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  useEffect(() => {
    if (!drag) return undefined;

    const handlePointerMove = (event: PointerEvent) => {
      const current = dragRef.current;
      if (!current || event.pointerId !== current.pointerId) return;
      const distance = Math.hypot(
        event.clientX - current.startX,
        event.clientY - current.startY
      );
      if (!current.started && distance < 6) return;

      // Appointment cards are siblings of the drop cells in the time grid, so
      // the topmost element can be a card. Inspect the whole stack to find the
      // underlying drop cell, including when dropping onto an occupied slot.
      const cell = document
        .elementsFromPoint(event.clientX, event.clientY)
        .find((element): element is HTMLElement =>
          element instanceof HTMLElement && Boolean(element.dataset.dropDate)
        );
      if (!cell?.dataset.dropDate) return;
      const date = cell.dataset.dropDate;
      const hour = cell.dataset.dropHour;
      const startHour = hour !== undefined ? Number(hour) : current.originStartHour;
      if (!Number.isFinite(startHour)) return;
      updateDrag({
        ...current,
        started: true,
        preview: { date, startHour },
      });
    };

    const handlePointerEnd = (event: PointerEvent) => {
      const current = dragRef.current;
      if (!current || event.pointerId !== current.pointerId) return;
      const appointment = scopedAppointments.find(
        (item) => item.id === current.appointmentId
      );
      updateDrag(null);
      if (!appointment) return;
      if (current.started && current.preview) {
        suppressClickRef.current = true;
        void submitMove(appointment, current.preview);
      } else {
        setSelectedId(appointment.id);
      }
    };

    // A cancelled touch/pointer gesture must not commit a pending move.
    const handlePointerCancel = (event: PointerEvent) => {
      const current = dragRef.current;
      if (!current || event.pointerId !== current.pointerId) return;
      updateDrag(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [Boolean(drag), scopedAppointments, submitMove]);

  const onBlockPointerDown = (
    event: ReactPointerEvent<HTMLElement>,
    appointment: Appointment
  ) => {
    if (event.button !== 0) return;
    if (!canMoveAppointment(appointment)) {
      setSelectedId(appointment.id);
      return;
    }
    event.preventDefault();
    updateDrag({
      appointmentId: appointment.id,
      originStartHour: appointment.startHour,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      started: false,
      preview: null,
    });
  };

  const renderBlock = (
    appointment: Appointment,
    lane: number,
    laneCount: number
  ) => {
    const patient = patientsById[appointment.patientId];
    const therapist = therapistsById[appointment.therapistId];
    const moving = drag?.appointmentId === appointment.id && drag.started;
    const height = Math.max(
      durationToHeight(appointment.durationMinutes, CALENDAR_HOUR_HEIGHT),
      36
    );
    const width = `calc(${100 / laneCount}% - 4px)`;
    const left = `calc(${lane * (100 / laneCount)}% + 2px)`;
    const tone = APPOINTMENT_TONE_CLASSES[getAppointmentTone(appointment, clinicNow)];
    const patientName = patient?.name ?? tx('Patient', 'مريض');
    const roomLabel = translateRoom(appointment.room, locale);
    const roomBadge =
      appointment.room === 'Room 1'
        ? '1'
        : appointment.room === 'Room 2'
          ? '2'
          : 'H';
    const therapistName = therapist?.name ?? '—';

    return (
      <button
        key={appointment.id}
        type="button"
        onPointerDown={(event) => onBlockPointerDown(event, appointment)}
        onClick={(event) => {
          event.stopPropagation();
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          setSelectedId(appointment.id);
        }}
        aria-label={`${patientName}, ${roomLabel}, ${therapistName}, ${formatHourTime(
          appointment.startHour
        )}`}
        className={compose(
          'absolute z-10 flex flex-col justify-center gap-0.5 overflow-hidden rounded-control border px-2 py-1 text-start',
          'typo-label leading-[1.2] shadow-card transition-opacity touch-none',
          tone,
          moving ? 'pointer-events-none opacity-40' : 'cursor-grab active:cursor-grabbing',
          drag && !moving ? 'pointer-events-none opacity-70' : ''
        )}
        style={{ top: hourToOffset(appointment.startHour), height, left, width }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-line bg-soft-surface/80 font-mono-data ltr-isolate text-[10px] font-semibold leading-none"
          >
            {roomBadge}
          </span>
          <span className="truncate font-semibold">{patientName}</span>
        </span>
        <span className="truncate ps-[22px] opacity-80">{therapistName}</span>
      </button>
    );
  };

  const renderTimeGrid = () => {
    const laneLayout = days.map((day) =>
      layoutAppointments(
        visibleAppointments.filter((appointment) => appointment.date === day)
      )
    );
    const laneCounts = laneLayout.map((items) =>
      Math.max(items.reduce((max, item) => Math.max(max, item.lane + 1), 0), 1)
    );
    const gridHeight =
      (CLINIC_DAY_END_HOUR - CLINIC_DAY_START_HOUR) * CALENDAR_HOUR_HEIGHT;

    return (
      <Card className="overflow-hidden rounded-section">
        <div className="calendar-scroll overflow-x-auto">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `72px repeat(${days.length}, minmax(220px, 1fr))`,
              minWidth: `${72 + days.length * 220}px`,
            }}
          >
            <div className="sticky start-0 z-30 border-b border-e border-line bg-canvas" />
            {days.map((day) => (
              <div
                key={day}
                className="border-b border-e border-line bg-soft-surface/70 px-3 py-2.5 text-center"
              >
                <p className="typo-control font-mono-data font-semibold ltr-isolate text-deep-text">
                  {day}
                </p>
                <p className="mt-0.5">
                  {day === TODAY_DATE ? (
                    <span className="inline-flex rounded-full bg-soft-sage px-2 py-0.5 typo-label font-medium text-deep-teal">
                      {tx('Today', 'اليوم')}
                    </span>
                  ) : (
                    <span className="typo-label text-secondary-text">
                      {translateWeekDay(
                        { date: day, label: day, shortDay: day },
                        locale
                      ).shortDay}
                    </span>
                  )}
                </p>
              </div>
            ))}

            <div
              className="sticky start-0 z-20 border-e border-line bg-canvas"
              style={{ height: gridHeight }}
            >
              {TIME_SLOTS.map((hour) => (
                <span
                  key={hour}
                  className="absolute inset-x-0 pe-2 text-end typo-label font-mono-data ltr-isolate text-secondary-text"
                  style={{ top: hourToOffset(hour) - 8 }}
                >
                  {formatHourTime(hour)}
                </span>
              ))}
            </div>

            {days.map((day, dayIndex) => (
              <div
                key={day}
                className="relative border-e border-line bg-soft-surface/40"
                style={{ height: gridHeight }}
              >
                {TIME_SLOTS.map((hour) => (
                  <div
                    key={hour}
                    data-drop-date={day}
                    data-drop-hour={hour}
                    className="absolute inset-x-0 border-b border-line/80"
                    style={{
                      top: hourToOffset(hour),
                      height: CALENDAR_SLOT_MINUTES * (CALENDAR_HOUR_HEIGHT / 60),
                    }}
                  />
                ))}
                {laneLayout[dayIndex].map(({ appointment, lane }) =>
                  renderBlock(appointment, lane, laneCounts[dayIndex])
                )}
                {drag?.started && drag.preview?.date === day ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-1 z-20 rounded-control border-2 border-dashed border-clinical-teal bg-clinical-teal/10 px-2 py-1 typo-label text-deep-teal"
                    style={{
                      top: hourToOffset(drag.preview.startHour),
                      height: Math.max(
                        durationToHeight(
                          scopedAppointments.find((a) => a.id === drag.appointmentId)
                            ?.durationMinutes ?? 30,
                          CALENDAR_HOUR_HEIGHT
                        ),
                        36
                      ),
                    }}
                  >
                    <span className="font-mono-data ltr-isolate">
                      {formatHourTime(drag.preview.startHour)}
                    </span>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </Card>
    );
  };

  const renderMonthGrid = () => {
    const firstWeekday = parseIsoDate(days[0]).getUTCDay();
    const leadingBlanks = (firstWeekday - 6 + 7) % 7;
    const weekdayNames = Array.from({ length: 7 }, (_, index) => {
      const date = parseIsoDate(days[0]);
      date.setUTCDate(date.getUTCDate() - leadingBlanks + index);
      return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
        weekday: 'short',
        timeZone: 'UTC',
      }).format(date);
    });

    return (
      <Card className="overflow-hidden">
        <div className="calendar-scroll overflow-x-auto">
          <div className="min-w-[640px]">
        <div className="grid grid-cols-7 border-b border-line bg-canvas">
          {weekdayNames.map((name, index) => (
            <div key={`${name}-${index}`} className="p-2 text-center typo-label text-ink-muted">
              {name}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-px bg-line">
          {Array.from({ length: leadingBlanks }, (_, index) => (
            <div key={`blank-${index}`} className="min-h-24 bg-canvas" />
          ))}
          {days.map((day) => {
            const dayAppointments = visibleAppointments.filter(
              (appointment) => appointment.date === day
            );
            return (
              <div
                key={day}
                data-drop-date={day}
                className="min-h-24 bg-surface p-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="typo-helper font-mono-data ltr-isolate text-ink">
                    {day.slice(-2)}
                  </span>
                  {day === TODAY_DATE ? (
                    <span className="typo-helper text-accent-text">
                      {tx('Today', 'اليوم')}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1 space-y-1">
                  {dayAppointments.slice(0, 3).map((appointment) => {
                    const patientName =
                      patientsById[appointment.patientId]?.name ??
                      tx('Patient', 'مريض');
                    const roomLabel = translateRoom(appointment.room, locale);
                    const roomBadge =
                      appointment.room === 'Room 1'
                        ? '1'
                        : appointment.room === 'Room 2'
                          ? '2'
                          : 'H';
                    const therapistName =
                      therapistsById[appointment.therapistId]?.name ?? '—';
                    return (
                      <button
                        key={appointment.id}
                        type="button"
                        onPointerDown={(event) => onBlockPointerDown(event, appointment)}
                        aria-label={`${patientName}, ${roomLabel}, ${therapistName}, ${formatHourTime(
                          appointment.startHour
                        )}`}
                        className={compose(
                          'block w-full rounded-control border px-1.5 py-1 text-start typo-label leading-[1.2] touch-none',
                          APPOINTMENT_TONE_CLASSES[
                            getAppointmentTone(appointment, clinicNow)
                          ],
                          drag?.appointmentId === appointment.id && drag.started
                            ? 'pointer-events-none opacity-40'
                            : ''
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1">
                          <span
                            aria-hidden="true"
                            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border border-line bg-soft-surface/80 font-mono-data ltr-isolate text-[9px] font-semibold leading-none"
                          >
                            {roomBadge}
                          </span>
                          <span className="truncate font-semibold">{patientName}</span>
                        </span>
                        <span className="block truncate ps-[19px] opacity-80">
                          {therapistName}
                        </span>
                      </button>
                    );
                  })}
                  {dayAppointments.length > 3 ? (
                    <span className="typo-helper text-ink-muted">
                      +{dayAppointments.length - 3} {tx('more', 'أخرى')}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
          </div>
        </div>
      </Card>
    );
  };

  const patientPlans = plans.filter((plan) => plan.patientId === bookForm.patientId);
  const bookTherapist = therapistsById[bookForm.therapistId];
  const effectiveBookRoom: TreatmentRoom =
    bookForm.visitType === 'Home Visit' ? 'Home Visit' : bookForm.room;
  const bookConflict = detectAppointmentConflict(
    appointments,
    {
      date: bookForm.date,
      startHour: Number(bookForm.startHour),
      durationMinutes: Number(bookForm.durationMinutes),
      therapistId: bookForm.therapistId,
      room: effectiveBookRoom,
      visitType: bookForm.visitType,
    },
    undefined,
    locale,
    bookTherapist?.status
  );
  const editAppointment = selectedAppointment;
  const editValidation = editAppointment && editOpen
    ? validateAppointmentMove({
        appointmentId: editAppointment.id,
        role,
        currentUser,
        appointments: scopedAppointments,
        therapists,
        target: {
          date: editForm.date,
          startHour: Number(editForm.startHour),
          durationMinutes: Number(editForm.durationMinutes),
          therapistId: editForm.therapistId,
          room:
            editForm.visitType === 'Home Visit'
              ? 'Home Visit'
              : editForm.room === 'Home Visit'
                ? 'Room 1'
                : editForm.room,
          visitType: editForm.visitType,
        },
        locale,
      })
    : null;

  function openBookModal() {
    setBookForm((current) => ({ ...current, date: anchorDate }));
    setBookError(null);
    setBookOpen(true);
  }

  function handleBookSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!bookForm.patientId || !bookForm.therapistId || !bookForm.reason.trim()) {
      setBookError(
        tx(
          'Patient, therapist, and session reason are required.',
          'المريض والأخصائي وسبب الجلسة حقول مطلوبة.'
        )
      );
      return;
    }
    if (bookConflict.hasConflict) {
      setBookError(bookConflict.message ?? tx('Scheduling conflict.', 'تعارض في الجدول.'));
      return;
    }
    onBookAppointment({
      id: createEntityId('appt'),
      patientId: bookForm.patientId,
      therapistId: bookForm.therapistId,
      treatmentPlanId: bookForm.treatmentPlanId || undefined,
      date: bookForm.date,
      startHour: Number(bookForm.startHour),
      durationMinutes: Number(bookForm.durationMinutes),
      visitType: bookForm.visitType,
      room: effectiveBookRoom,
      status: 'scheduled',
      reason: bookForm.reason.trim(),
    });
    setBookOpen(false);
    setBookError(null);
    setBookForm((current) => ({ ...current, reason: '' }));
  }

  function openEdit() {
    if (!selectedAppointment) return;
    setEditForm({
      date: selectedAppointment.date,
      startHour: String(selectedAppointment.startHour),
      durationMinutes: String(selectedAppointment.durationMinutes),
      therapistId: selectedAppointment.therapistId,
      room: selectedAppointment.room,
      visitType: selectedAppointment.visitType,
    });
    setFeedback(null);
    setEditOpen(true);
  }

  async function handleEditSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!editAppointment) return;
    if (!editValidation?.ok || !editValidation.target) {
      setFeedback({
        ok: false,
        status: editValidation?.reason === 'CONFLICT' ? 'conflict' : 'rejected',
        message:
          editValidation?.message ?? tx('Invalid appointment change.', 'تغيير غير صالح.'),
      });
      return;
    }
    setSubmitting(true);
    try {
      const outcome = await onRescheduleAppointment(
        editAppointment.id,
        appointmentMoveUpdates(editValidation.target)
      );
      const summary = summarizeMoveFeedback([outcome], locale);
      setFeedback(summary);
      if (summary.ok) setEditOpen(false);
    } catch {
      setFeedback({
        ok: false,
        status: 'error',
        message: tx('Change could not be submitted.', 'تعذر إرسال التغيير.'),
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-3 p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center rounded-control border border-line bg-canvas p-1"
              role="tablist"
              aria-label={tx('Calendar view', 'عرض التقويم')}
            >
              {(['day', 'week', 'month'] as CalendarView[]).map((mode) => (
                <TabButton
                  key={mode}
                  active={view === mode}
                  onClick={() => setView(mode)}
                >
                  {mode === 'day'
                    ? tx('Day', 'يوم')
                    : mode === 'week'
                      ? tx('Week', 'أسبوع')
                      : tx('Month', 'شهر')}
                </TabButton>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <IconButton
                label={tx('Previous period', 'الفترة السابقة')}
                size="md"
                variant="secondary"
                onClick={() => setAnchorDate(shiftCalendarDate(view, anchorDate, -1))}
              >
                {locale === 'ar' ? (
                  <ChevronRight className="h-4 w-4" />
                ) : (
                  <ChevronLeft className="h-4 w-4" />
                )}
              </IconButton>
              <Button
                size="md"
                variant="secondary"
                onClick={() => setAnchorDate(TODAY_DATE)}
              >
                {tx('Today', 'اليوم')}
              </Button>
              <IconButton
                label={tx('Next period', 'الفترة التالية')}
                size="md"
                variant="secondary"
                onClick={() => setAnchorDate(shiftCalendarDate(view, anchorDate, 1))}
              >
                {locale === 'ar' ? (
                  <ChevronLeft className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </IconButton>
            </div>

            <label className="flex items-center gap-2 typo-label text-ink-muted">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              <input
                type="date"
                aria-label={tx('Selected date', 'التاريخ المحدد')}
                value={anchorDate}
                onChange={(event) => setAnchorDate(event.target.value || TODAY_DATE)}
                className={compose(toolbarSelectClass(), 'font-mono-data ltr-isolate')}
              />
            </label>
          </div>

          {canManageAppointmentFlow(role) ? (
            <Button size="md" onClick={openBookModal} iconLeft={<CalendarPlus className="h-4 w-4" />}>
              {tx('Book Appointment', 'حجز موعد')}
            </Button>
          ) : null}
        </div>

        <div
          role="group"
          aria-label={tx('Calendar filters', 'تصفية التقويم')}
          className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2"
        >
          <span className="typo-helper inline-flex items-center gap-1.5 text-ink-muted">
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            {formatCalendarRangeLabel(view, anchorDate, locale)}
          </span>
          <span className="typo-helper text-accent-text" aria-hidden="true">·</span>
          <details className="min-w-0">
            <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-2 rounded-lg border border-line bg-white px-3 typo-label font-medium text-ink hover:border-primary dark:bg-surface">
              <Filter className="h-3.5 w-3.5" aria-hidden="true" />
              {tx('Filters', 'عوامل التصفية')}
              {activeFilterCount > 0 && <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] text-white">{activeFilterCount}</span>}
            </summary>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-white p-2 shadow-sm dark:bg-surface">
          <select
            aria-label={tx('Filter by therapist', 'تصفية حسب الأخصائي')}
            value={therapistFilter}
            onChange={(event) => setTherapistFilter(event.target.value)}
            className={compactFilterSelectClass()}
          >
            <option value="all">{tx('All Therapists', 'جميع الأخصائيين')}</option>
            {therapists.map((therapist) => (
              <option key={therapist.id} value={therapist.id}>
                {therapist.name}
              </option>
            ))}
          </select>
          <select
            aria-label={tx('Filter by room', 'تصفية حسب الغرفة')}
            value={roomFilter}
            onChange={(event) => setRoomFilter(event.target.value as RoomFilter)}
            className={compactFilterSelectClass()}
          >
            <option value="all">{tx('All Rooms', 'كل الغرف')}</option>
            {(['Room 1', 'Room 2', 'Home Visit'] as TreatmentRoom[]).map((room) => (
              <option key={room} value={room}>
                {translateRoom(room, locale)}
              </option>
            ))}
          </select>
          <select
            aria-label={tx('Filter by status', 'تصفية حسب الحالة')}
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
            className={compactFilterSelectClass()}
          >
            <option value="all">{tx('All Statuses', 'كل الحالات')}</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {translateAppointmentStatus(status, locale)}
              </option>
            ))}
          </select>
          <select
            aria-label={tx('Filter by visit type', 'تصفية حسب نوع الزيارة')}
            value={visitFilter}
            onChange={(event) => setVisitFilter(event.target.value as VisitFilter)}
            className={compactFilterSelectClass()}
          >
            <option value="all">{tx('All Visits', 'كل الزيارات')}</option>
            <option value="In-Clinic">{tx('In-Clinic', 'داخل العيادة')}</option>
            <option value="Home Visit">{tx('Home Visit', 'زيارة منزلية')}</option>
          </select>
          {activeFilterCount > 0 ? (
            <button
              type="button"
              onClick={clearFilters}
              className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-control border border-primary px-2 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              {tx(`Clear (${activeFilterCount})`, `مسح (${activeFilterCount})`)}
            </button>
          ) : null}
            </div>
          </details>
          {!isOnline ? (
            <StatusPill
              tone="warning"
              label={tx('Offline — changes will queue', 'بدون اتصال — ستُوضع التغييرات في الانتظار')}
              dot
            />
          ) : null}
        </div>
      </Card>

      <div
        aria-label={tx('Appointment status legend', 'دليل حالات المواعيد')}
        className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-line bg-soft-surface/70 px-3 py-2 typo-label text-secondary-text"
      >
        {(
          [
            ['blue', tx('Blue — awaiting confirmation', 'أزرق — بانتظار التأكيد')],
            ['green', tx('Green — confirmed', 'أخضر — مؤكد')],
            ['yellow', tx('Yellow — arriving late', 'أصفر — متأخر وقادم')],
            ['red', tx('Red — start passed, not arrived', 'أحمر — مر الوقت ولم يحضر')],
            ['gray', tx('Dark gray — cancelled', 'رمادي داكن — ملغي')],
          ] as const
        ).map(([tone, label]) => (
          <span key={tone} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={compose('h-3 w-3 rounded-full border', APPOINTMENT_TONE_CLASSES[tone])}
            />
            {label}
          </span>
        ))}
      </div>

      {feedback ? (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={compose(
            'flex items-center gap-2 rounded-control border px-3 py-1.5 typo-helper',
            feedback.ok
              ? 'border-success-line bg-success-bg text-success'
              : 'border-danger-line bg-danger-bg text-danger'
          )}
        >
          {feedback.ok ? (
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label={tx('Dismiss message', 'إخفاء الرسالة')}
            className="ms-auto"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {role === 'therapist' && !currentUser?.therapistId ? (
        <EmptyState
          icon={<Info className="h-5 w-5" />}
          title={tx('No therapist profile linked', 'لا يوجد ملف أخصائي مرتبط')}
          description={tx(
            'Your personal schedule will appear once this account is linked.',
            'سيظهر جدولك الشخصي بعد ربط هذا الحساب.'
          )}
        />
      ) : visibleAppointments.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="h-5 w-5" />}
          title={tx('No appointments in this view', 'لا توجد مواعيد في هذا العرض')}
          description={tx(
            'Adjust the filters or choose another date.',
            'عدّل عوامل التصفية أو اختر تاريخاً آخر.'
          )}
        />
      ) : view === 'month' ? (
        renderMonthGrid()
      ) : (
        renderTimeGrid()
      )}

      <p className="typo-helper text-ink-muted">
        {tx(
          'Drag an appointment to another day or time to review the move. Moves are validated and confirmed by the clinic server; conflicts are never overwritten silently.',
          'اسحب الموعد إلى يوم أو وقت آخر لمراجعة النقل. يتم التحقق من النقل وتأكيده بواسطة خادم العيادة، ولا تُكتب المواعيد المتعارضة دون موافقة صريحة.'
        )}
      </p>

      <Modal
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        titleId="calendar-book-title"
        size="lg"
        closeOnBackdrop
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 id="calendar-book-title" className="typo-section-title text-ink">
            {tx('Book Physiotherapy Appointment', 'حجز موعد علاج طبيعي')}
          </h2>
          <IconButton
            label={tx('Close booking dialog', 'إغلاق نافذة الحجز')}
            size="sm"
            onClick={() => setBookOpen(false)}
          >
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        <form onSubmit={handleBookSubmit} className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              id="book-patient"
              label={tx('Patient', 'المريض')}
              value={bookForm.patientId}
              onChange={(event) =>
                setBookForm({
                  ...bookForm,
                  patientId: event.target.value,
                  treatmentPlanId: '',
                })
              }
            >
              {patients.map((patient) => (
                <option key={patient.id} value={patient.id}>
                  {patient.name} ({patient.patientCode})
                </option>
              ))}
            </SelectField>
            <SelectField
              id="book-therapist"
              label={tx('Physiotherapist', 'أخصائي العلاج الطبيعي')}
              value={bookForm.therapistId}
              onChange={(event) =>
                setBookForm({ ...bookForm, therapistId: event.target.value })
              }
            >
              {therapists.map((therapist) => (
                <option key={therapist.id} value={therapist.id}>
                  {therapist.name} — {translateTherapistLiveStatus(therapist.status, locale)}
                </option>
              ))}
            </SelectField>
          </div>

          {patientPlans.length > 0 ? (
            <SelectField
              id="book-plan"
              label={tx('Link to Active Treatment Plan (Optional)', 'الربط بخطة علاج نشطة (اختياري)')}
              value={bookForm.treatmentPlanId}
              onChange={(event) =>
                setBookForm({ ...bookForm, treatmentPlanId: event.target.value })
              }
            >
              <option value="">{tx('Standalone visit', 'زيارة مستقلة')}</option>
              {patientPlans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.title} ({translatePackageName(plan.packageName, locale)})
                </option>
              ))}
            </SelectField>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              id="book-date"
              label={tx('Date', 'التاريخ')}
              value={bookForm.date}
              onChange={(event) => setBookForm({ ...bookForm, date: event.target.value })}
            >
              {days.map((date) => (
                <option key={date} value={date}>
                  {formatBookDate(date)}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="book-time"
              label={tx('Start Time', 'وقت البدء')}
              value={bookForm.startHour}
              onChange={(event) =>
                setBookForm({ ...bookForm, startHour: event.target.value })
              }
            >
              {TIME_SLOTS.map((hour) => (
                <option key={hour} value={hour}>
                  {formatHourTime(hour)}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="book-duration"
              label={tx('Duration', 'المدة')}
              value={bookForm.durationMinutes}
              onChange={(event) =>
                setBookForm({ ...bookForm, durationMinutes: event.target.value })
              }
            >
              {ALLOWED_RESCHEDULE_DURATIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} {tx('min', 'دقيقة')}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              id="book-visit"
              label={tx('Visit Type', 'نوع الزيارة')}
              value={bookForm.visitType}
              onChange={(event) =>
                setBookForm({
                  ...bookForm,
                  visitType: event.target.value as VisitType,
                })
              }
            >
              <option value="In-Clinic">{tx('In-Clinic Treatment', 'علاج داخل العيادة')}</option>
              <option value="Home Visit">{tx('Home Visit', 'زيارة منزلية')}</option>
            </SelectField>
            {bookForm.visitType === 'In-Clinic' ? (
              <SelectField
                id="book-room"
                label={tx('Treatment Room', 'غرفة العلاج')}
                value={bookForm.room}
                onChange={(event) =>
                  setBookForm({ ...bookForm, room: event.target.value as TreatmentRoom })
                }
              >
                {ROOM_OPTIONS.map((room) => (
                  <option key={room} value={room}>
                    {translateRoom(room, locale)}
                  </option>
                ))}
              </SelectField>
            ) : null}
          </div>

          <Field
            id="book-reason"
            label={tx('Treatment Focus / Session Description', 'محور العلاج / وصف الجلسة')}
            error={bookError}
          >
            <input
              id="book-reason"
              type="text"
              value={bookForm.reason}
              onChange={(event) => {
                setBookForm({ ...bookForm, reason: event.target.value });
                if (bookError) setBookError(null);
              }}
              className={compose(CONTROL_CLASSES, 'h-10')}
            />
          </Field>

          {bookConflict.hasConflict ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-card border border-danger-line bg-danger-bg px-3 py-2 typo-label text-danger"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {tx('Scheduling conflict:', 'تعارض في الجدول:')} {bookConflict.message}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="secondary" onClick={() => setBookOpen(false)}>
              {tx('Cancel', 'إلغاء')}
            </Button>
            <Button type="submit" disabled={bookConflict.hasConflict}>
              {tx('Confirm Appointment', 'تأكيد الموعد')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(selectedAppointment) && !editOpen}
        onClose={() => setSelectedId(null)}
        titleId="appointment-details-title"
        size="md"
        closeOnBackdrop
      >
        {selectedAppointment ? (
          <>
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
              <div>
                <h2 id="appointment-details-title" className="typo-section-title text-ink">
                  {tx('Appointment Details', 'تفاصيل الموعد')}
                </h2>
                <p className="typo-helper text-ink-muted">
                  {selectedAppointment.date} ·{' '}
                  <span className="font-mono-data ltr-isolate">
                    {formatHourTime(selectedAppointment.startHour)}
                  </span>
                </p>
              </div>
              <IconButton
                label={tx('Close details', 'إغلاق التفاصيل')}
                size="sm"
                onClick={() => setSelectedId(null)}
              >
                <X className="h-4 w-4" />
              </IconButton>
            </div>
            <div className="space-y-3 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Patient', 'المريض')}</p>
                  <p className="typo-control text-ink">
                    {patientsById[selectedAppointment.patientId]?.name ?? '—'}
                  </p>
                </div>
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Therapist', 'الأخصائي')}</p>
                  <p className="typo-control text-ink">
                    {therapistsById[selectedAppointment.therapistId]?.name ?? '—'}
                  </p>
                </div>
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Room', 'الغرفة')}</p>
                  <p className="typo-control text-ink">
                    {translateRoom(selectedAppointment.room, locale)}
                  </p>
                </div>
                <div className="rounded-card border border-line bg-canvas p-3">
                  <p className="typo-label text-ink-muted">{tx('Visit Type', 'نوع الزيارة')}</p>
                  <p className="typo-control text-ink">
                    {translateVisitType(selectedAppointment.visitType, locale)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <StatusBadge
                  status={selectedAppointment.status}
                  appointment={selectedAppointment}
                  now={clinicNow}
                />
                <span className="typo-helper text-ink-muted">
                  <Clock className="me-1 inline h-3.5 w-3.5" aria-hidden="true" />
                  {selectedAppointment.durationMinutes} {tx('min', 'دقيقة')}
                </span>
              </div>
              <p className="typo-body text-ink">{selectedAppointment.reason}</p>
              <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
                {canManageAppointmentFlow(role) &&
                selectedAppointment.status === 'scheduled' ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      onUpdateStatus(selectedAppointment.id, 'confirmed');
                      setSelectedId(null);
                    }}
                  >
                    {tx('Confirm Appointment', 'تأكيد الموعد')}
                  </Button>
                ) : null}
                {canManageAppointmentFlow(role) &&
                (selectedAppointment.status === 'scheduled' ||
                  selectedAppointment.status === 'confirmed') ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      onUpdateStatus(selectedAppointment.id, 'late');
                      setSelectedId(null);
                    }}
                  >
                    {tx('Mark Late', 'تسجيل تأخر')}
                  </Button>
                ) : null}
                {canManageAppointmentFlow(role) &&
                (selectedAppointment.status === 'scheduled' ||
                  selectedAppointment.status === 'confirmed' ||
                  selectedAppointment.status === 'late') ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      onUpdateStatus(selectedAppointment.id, 'checked-in');
                      setSelectedId(null);
                    }}
                  >
                    {tx('Check In', 'تسجيل الحضور')}
                  </Button>
                ) : null}
                {canMoveAppointment(selectedAppointment) ? (
                  <Button onClick={openEdit} iconRight={<MoveRight className="h-4 w-4" />}>
                    {tx('Reschedule', 'إعادة جدولة')}
                  </Button>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
      </Modal>

      <Modal
        open={editOpen && Boolean(editAppointment)}
        onClose={() => setEditOpen(false)}
        titleId="appointment-edit-title"
        size="md"
        closeOnBackdrop
      >
        {editAppointment ? (
          <form onSubmit={handleEditSubmit}>
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <h2 id="appointment-edit-title" className="typo-section-title text-ink">
                {tx('Reschedule Appointment', 'إعادة جدولة الموعد')}
              </h2>
              <IconButton
                label={tx('Close reschedule dialog', 'إغلاق نافذة إعادة الجدولة')}
                size="sm"
                onClick={() => setEditOpen(false)}
              >
                <X className="h-4 w-4" />
              </IconButton>
            </div>
            <div className="space-y-4 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="edit-date" label={tx('New Date', 'التاريخ الجديد')}>
                  <input
                    id="edit-date"
                    type="date"
                    value={editForm.date}
                    onChange={(event) =>
                      setEditForm({ ...editForm, date: event.target.value })
                    }
                    className={compose(CONTROL_CLASSES, 'h-10 font-mono-data ltr-isolate')}
                  />
                </Field>
                <SelectField
                  id="edit-time"
                  label={tx('New Time', 'الوقت الجديد')}
                  value={editForm.startHour}
                  onChange={(event) =>
                    setEditForm({ ...editForm, startHour: event.target.value })
                  }
                >
                  {TIME_SLOTS.map((hour) => (
                    <option key={hour} value={hour}>
                      {formatHourTime(hour)}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  id="edit-duration"
                  label={tx('Duration', 'المدة')}
                  value={editForm.durationMinutes}
                  onChange={(event) =>
                    setEditForm({ ...editForm, durationMinutes: event.target.value })
                  }
                >
                  {ALLOWED_RESCHEDULE_DURATIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes} {tx('min', 'دقيقة')}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  id="edit-therapist"
                  label={tx('Therapist', 'الأخصائي')}
                  value={editForm.therapistId}
                  disabled={role === 'therapist'}
                  onChange={(event) =>
                    setEditForm({ ...editForm, therapistId: event.target.value })
                  }
                >
                  {therapists.map((therapist) => (
                    <option key={therapist.id} value={therapist.id}>
                      {therapist.name}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  id="edit-room"
                  label={tx('Room / Visit', 'الغرفة / الزيارة')}
                  value={
                    editForm.visitType === 'Home Visit' ? 'Home Visit' : editForm.room
                  }
                  onChange={(event) => {
                    const value = event.target.value as TreatmentRoom;
                    setEditForm({
                      ...editForm,
                      room: value,
                      visitType: value === 'Home Visit' ? 'Home Visit' : 'In-Clinic',
                    });
                  }}
                >
                  {(['Room 1', 'Room 2', 'Home Visit'] as TreatmentRoom[]).map((room) => (
                    <option key={room} value={room}>
                      {translateRoom(room, locale)}
                    </option>
                  ))}
                </SelectField>
              </div>

              {editValidation && !editValidation.ok ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-card border border-danger-line bg-danger-bg px-3 py-2 typo-label text-danger"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {editValidation.message}
                </div>
              ) : null}

              {feedback ? (
                <div
                  role="status"
                  className={compose(
                    'typo-label',
                    feedback.ok ? 'text-success' : 'text-danger'
                  )}
                >
                  {feedback.message}
                </div>
              ) : null}

              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <Button variant="secondary" onClick={() => setEditOpen(false)}>
                  {tx('Cancel', 'إلغاء')}
                </Button>
                <Button type="submit" disabled={submitting || !editValidation?.ok}>
                  {tx('Save New Time', 'حفظ الموعد الجديد')}
                </Button>
              </div>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
