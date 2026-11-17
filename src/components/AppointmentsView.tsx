import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  Clock,
  Home,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  Patient,
  Therapist,
  TreatmentPlan,
  TreatmentRoom,
  VisitType,
} from '../types/clinic';
import { WEEK_DAYS } from '../data/clinicSeed';
import { detectAppointmentConflict, formatHourTime } from '../utils/clinicLogic';
import { createEntityId } from '../utils/syncEngine';
import { StatusBadge } from './StatusBadge';
import { useI18n } from '../i18n/I18nContext';
import {
  getTherapistStatusHelper,
  translatePackageName,
  translateRoom,
  translateTherapistLiveStatus,
  translateWeekDay,
} from '../i18n/translations';

interface AppointmentsViewProps {
  appointments: Appointment[];
  patients: Patient[];
  therapists: Therapist[];
  plans: TreatmentPlan[];
  onBookAppointment: (appt: Appointment) => void;
  onRescheduleAppointment: (
    apptId: string,
    updates: {
      date: string;
      startHour: number;
      therapistId: string;
      room: TreatmentRoom;
      visitType: VisitType;
    }
  ) => void;
  onUpdateStatus: (apptId: string, status: AppointmentStatus) => void;
}

const TIME_SLOTS = [8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 13, 13.5, 14, 14.5, 15, 16];
const ROOM_COLUMNS: TreatmentRoom[] = ['Room 1', 'Room 2', 'Home Visit'];

export function AppointmentsView({
  appointments,
  patients,
  therapists,
  plans,
  onBookAppointment,
  onRescheduleAppointment,
  onUpdateStatus,
}: AppointmentsViewProps) {
  const { locale, tx } = useI18n();
  const [calendarMode, setCalendarMode] = useState<'daily' | 'weekly'>('daily');
  const [selectedDate, setSelectedDate] = useState(WEEK_DAYS[0].date);
  const [therapistFilter, setTherapistFilter] = useState<string>('all');

  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(
    null
  );

  const [form, setForm] = useState({
    patientId: patients[0]?.id ?? '',
    therapistId: therapists[0]?.id ?? '',
    treatmentPlanId: '',
    date: WEEK_DAYS[0].date,
    startHour: '13',
    durationMinutes: '45',
    visitType: 'In-Clinic' as VisitType,
    room: 'Room 1' as TreatmentRoom,
    reason: '',
  });
  const [formError, setFormError] = useState<string | null>(null);

  const [rescheduleForm, setRescheduleForm] = useState({
    date: WEEK_DAYS[0].date,
    startHour: '14',
    therapistId: therapists[0]?.id ?? '',
    visitType: 'In-Clinic' as VisitType,
    room: 'Room 1' as TreatmentRoom,
  });
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);

  const patientsById = Object.fromEntries(patients.map((p) => [p.id, p]));
  const therapistsById = Object.fromEntries(therapists.map((t) => [t.id, t]));

  const visibleAppointments = appointments.filter((a) => {
    if (a.status === 'cancelled') return false;
    if (therapistFilter !== 'all' && a.therapistId !== therapistFilter)
      return false;
    if (calendarMode === 'daily' && a.date !== selectedDate) return false;
    return true;
  });

  const effectiveBookRoom: TreatmentRoom =
    form.visitType === 'Home Visit' ? 'Home Visit' : form.room;

  const selectedBookTherapist = therapistsById[form.therapistId];

  const liveConflict = detectAppointmentConflict(
    appointments,
    {
      date: form.date,
      startHour: Number(form.startHour),
      durationMinutes: Number(form.durationMinutes),
      therapistId: form.therapistId,
      room: effectiveBookRoom,
      visitType: form.visitType,
    },
    undefined,
    locale,
    selectedBookTherapist?.status
  );

  const handleBookSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patientId || !form.therapistId || !form.reason.trim()) {
      setFormError(
        tx(
          'Patient, therapist, and session reason are required.',
          'المريض والأخصائي وسبب الجلسة حقول مطلوبة.'
        )
      );
      return;
    }
    if (liveConflict.hasConflict) {
      setFormError(liveConflict.message);
      return;
    }

    onBookAppointment({
      id: createEntityId('appt'),
      patientId: form.patientId,
      therapistId: form.therapistId,
      treatmentPlanId: form.treatmentPlanId || undefined,
      date: form.date,
      startHour: Number(form.startHour),
      durationMinutes: Number(form.durationMinutes),
      visitType: form.visitType,
      room: effectiveBookRoom,
      status: 'scheduled',
      reason: form.reason.trim(),
    });
    setBookModalOpen(false);
    setFormError(null);
    setForm({ ...form, reason: '' });
  };

  const openReschedule = (appt: Appointment) => {
    setRescheduleTarget(appt);
    setRescheduleForm({
      date: appt.date,
      startHour: String(appt.startHour),
      therapistId: appt.therapistId,
      visitType: appt.visitType,
      room: appt.room,
    });
    setRescheduleError(null);
  };

  const selectedRescheduleTherapist = therapistsById[rescheduleForm.therapistId];
  const liveRescheduleConflict = rescheduleTarget
    ? detectAppointmentConflict(
        appointments,
        {
          date: rescheduleForm.date,
          startHour: Number(rescheduleForm.startHour),
          durationMinutes: rescheduleTarget.durationMinutes,
          therapistId: rescheduleForm.therapistId,
          room:
            rescheduleForm.visitType === 'Home Visit'
              ? 'Home Visit'
              : rescheduleForm.room === 'Home Visit'
                ? 'Room 1'
                : rescheduleForm.room,
          visitType: rescheduleForm.visitType,
        },
        rescheduleTarget.id,
        locale,
        selectedRescheduleTherapist?.status
      )
    : null;

  const handleRescheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;

    const nextRoom: TreatmentRoom =
      rescheduleForm.visitType === 'Home Visit'
        ? 'Home Visit'
        : rescheduleForm.room === 'Home Visit'
          ? 'Room 1'
          : rescheduleForm.room;

    const conflict = detectAppointmentConflict(
      appointments,
      {
        date: rescheduleForm.date,
        startHour: Number(rescheduleForm.startHour),
        durationMinutes: rescheduleTarget.durationMinutes,
        therapistId: rescheduleForm.therapistId,
        room: nextRoom,
        visitType: rescheduleForm.visitType,
      },
      rescheduleTarget.id,
      locale,
      selectedRescheduleTherapist?.status
    );

    if (conflict.hasConflict) {
      setRescheduleError(conflict.message);
      return;
    }

    onRescheduleAppointment(rescheduleTarget.id, {
      date: rescheduleForm.date,
      startHour: Number(rescheduleForm.startHour),
      therapistId: rescheduleForm.therapistId,
      room: nextRoom,
      visitType: rescheduleForm.visitType,
    });
    setRescheduleTarget(null);
  };

  const patientPlans = plans.filter((pl) => pl.patientId === form.patientId);

  return (
    <div className="space-y-6">
      {/* Scheduling Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E4EAE6] bg-white p-4 lg:flex-row lg:items-center lg:justify-between dark:border-[#36504A] dark:bg-[#213633]">
        <div className="flex flex-wrap items-center gap-3">
          {/* Daily / Weekly Switch */}
          <div className="flex items-center rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] p-1 dark:border-[#36504A] dark:bg-[#172927]">
            <button
              type="button"
              onClick={() => setCalendarMode('daily')}
              className={`typo-btn typo-label rounded-md px-3 py-1.5 transition-colors ${
                calendarMode === 'daily'
                  ? 'bg-white text-[#202B2A] shadow-xs dark:bg-[#29423D] dark:text-[#F2F7F4]'
                  : 'text-[#64748B] dark:text-[#B3C3BD]'
              }`}
            >
              {tx('Daily Calendar', 'التقويم اليومي')}
            </button>
            <button
              type="button"
              onClick={() => setCalendarMode('weekly')}
              className={`typo-btn typo-label rounded-md px-3 py-1.5 transition-colors ${
                calendarMode === 'weekly'
                  ? 'bg-white text-[#202B2A] shadow-xs dark:bg-[#29423D] dark:text-[#F2F7F4]'
                  : 'text-[#64748B] dark:text-[#B3C3BD]'
              }`}
            >
              {tx('Weekly Calendar', 'التقويم الأسبوعي')}
            </button>
          </div>

          {calendarMode === 'daily' && (
            <select
              aria-label={tx('Select schedule date', 'اختر تاريخ الجدول')}
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="typo-control h-10 rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
            >
              {WEEK_DAYS.map((d) => (
                <option key={d.date} value={d.date}>
                  {translateWeekDay(d, locale).label}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label={tx('Filter by therapist', 'تصفية حسب الأخصائي')}
            value={therapistFilter}
            onChange={(e) => setTherapistFilter(e.target.value)}
            className="typo-control h-10 rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
          >
            <option value="all">{tx('All Therapists', 'جميع الأخصائيين')}</option>
            {therapists.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setForm({
              ...form,
              date: selectedDate,
            });
            setFormError(null);
            setBookModalOpen(true);
          }}
          className="typo-btn typo-control inline-flex h-10 items-center gap-2 rounded-lg bg-[#168C83] px-4 text-white hover:bg-[#176B67] whitespace-nowrap shrink-0"
        >
          <CalendarPlus className="h-4 w-4" />
          <span>{tx('Book Appointment', 'حجز موعد')}</span>
        </button>
      </div>

      {/* Daily View: Two Treatment Rooms + Home Visits */}
      {calendarMode === 'daily' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {ROOM_COLUMNS.map((roomCol) => {
            const roomAppts = visibleAppointments
              .filter((a) => a.room === roomCol)
              .sort((a, b) => a.startHour - b.startHour);
            const roomLabel = translateRoom(roomCol, locale);

            return (
              <section
                key={roomCol}
                aria-label={tx(`${roomCol} schedule`, `جدول ${roomLabel}`)}
                className="rounded-xl border border-[#E4EAE6] bg-white dark:border-[#36504A] dark:bg-[#213633] flex flex-col"
              >
                <div className="flex items-center justify-between border-b border-[#E4EAE6] px-4 py-3.5 dark:border-[#36504A]">
                  <div className="flex items-center gap-2">
                    {roomCol === 'Home Visit' && (
                      <Home className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
                    )}
                    <h2 className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]">
                      {roomLabel}
                    </h2>
                  </div>
                  <span className="typo-helper font-mono-data text-[#64748B] dark:text-[#B3C3BD]">
                    {tx(`${roomAppts.length} booked`, `${roomAppts.length} محجوز`)}
                  </span>
                </div>

                <div className="p-3 space-y-3 flex-1">
                  {roomAppts.length === 0 ? (
                    <div className="typo-helper rounded-lg border border-dashed border-[#E4EAE6] p-6 text-center text-[#64748B] dark:border-[#36504A] dark:text-[#B3C3BD]">
                      {tx(
                        `No appointments scheduled in ${roomCol} for this day.`,
                        `لا توجد مواعيد مجدولة في ${roomLabel} لهذا اليوم.`
                      )}
                    </div>
                  ) : (
                    roomAppts.map((appt) => {
                      const pat = patientsById[appt.patientId];
                      const ther = therapistsById[appt.therapistId];
                      return (
                        <article
                          key={appt.id}
                          className="rounded-xl border border-[#E4EAE6] bg-[#F7F9F7] p-3.5 space-y-2.5 dark:border-[#36504A] dark:bg-[#172927]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="typo-label inline-flex items-center gap-1 font-mono-data font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                              <Clock className="h-3.5 w-3.5 text-[#168C83] dark:text-[#75C5B4]" />
                              <span className="ltr-isolate">{formatHourTime(appt.startHour)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{appt.durationMinutes}{tx('m', ' د')}</span>
                            </span>
                            <StatusBadge status={appt.status} />
                          </div>

                          <div>
                            <p className="typo-body font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                              {pat?.name ?? tx('Patient', 'مريض')}
                            </p>
                            <p className="typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                              {appt.reason}
                            </p>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E4EAE6] dark:border-[#36504A]">
                            <span className="typo-label text-[#202B2A] dark:text-[#F2F7F4] truncate">
                              {ther?.name}
                            </span>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {appt.status !== 'completed' && (
                                <button
                                  type="button"
                                  onClick={() => openReschedule(appt)}
                                  className="typo-btn typo-label inline-flex items-center gap-1 rounded border border-[#E4EAE6] bg-white px-2.5 py-1 text-[#202B2A] hover:bg-[#E8F0E8] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  <span>{tx('Reschedule', 'إعادة جدولة')}</span>
                                </button>
                              )}
                              {appt.status === 'scheduled' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateStatus(appt.id, 'checked-in')
                                  }
                                  className="typo-btn typo-label rounded bg-[#168C83] px-2.5 py-1 text-white hover:bg-[#176B67]"
                                >
                                  {tx('Check In', 'تسجيل الحضور')}
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        /* Weekly View */
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          {WEEK_DAYS.map((day) => {
            const dayAppts = visibleAppointments
              .filter((a) => a.date === day.date)
              .sort((a, b) => a.startHour - b.startHour);

            return (
              <section
                key={day.date}
                className="rounded-xl border border-[#E4EAE6] bg-white dark:border-[#36504A] dark:bg-[#213633]"
              >
                <div className="border-b border-[#E4EAE6] px-3.5 py-3 dark:border-[#36504A]">
                  <h3 className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]">
                    {translateWeekDay(day, locale).shortDay}
                  </h3>
                  <p className="typo-helper font-mono-data text-[#64748B] dark:text-[#B3C3BD]">
                    {tx(`${dayAppts.length} sessions`, `${dayAppts.length} جلسات`)}
                  </p>
                </div>
                <div className="p-2.5 space-y-2">
                  {dayAppts.length === 0 ? (
                    <p className="typo-helper py-6 text-center text-[#64748B] dark:text-[#B3C3BD]">
                      {tx('Open schedule', 'جدول متاح')}
                    </p>
                  ) : (
                    dayAppts.map((appt) => {
                      const pat = patientsById[appt.patientId];
                      const ther = therapistsById[appt.therapistId];
                      return (
                        <div
                          key={appt.id}
                          className="rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] p-2.5 space-y-1 dark:border-[#36504A] dark:bg-[#172927]"
                        >
                          <div className="typo-helper flex items-center justify-between">
                            <span className="font-mono-data ltr-isolate font-semibold text-[#168C83] dark:text-[#75C5B4]">
                              {formatHourTime(appt.startHour)}
                            </span>
                            <span className="font-mono-data text-[#64748B] dark:text-[#B3C3BD]">
                              {translateRoom(appt.room, locale)}
                            </span>
                          </div>
                          <p className="typo-body font-semibold text-[#202B2A] dark:text-[#F2F7F4] truncate">
                            {pat?.name}
                          </p>
                          <p className="typo-helper text-[#64748B] dark:text-[#B3C3BD] truncate">
                            {ther?.name}
                          </p>
                          <div className="pt-1 flex items-center justify-between">
                            <StatusBadge status={appt.status} />
                            {appt.status !== 'completed' && (
                              <button
                                type="button"
                                onClick={() => openReschedule(appt)}
                                className="typo-btn typo-label text-[#168C83] hover:underline dark:text-[#75C5B4]"
                              >
                                {tx('Move', 'نقل')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Book Appointment Modal with Conflict Detection */}
      {bookModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#183B3A]/40 p-4 backdrop-blur-[8px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="book-appt-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#183B3A]/15 bg-white shadow-[0_20px_25px_-5px_rgba(24,59,58,0.12)] dark:border-[#36504A] dark:bg-[#29423D] max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E4EAE6] px-6 py-4 dark:border-[#36504A]">
              <h2
                id="book-appt-title"
                className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]"
              >
                {tx('Book Physiotherapy Appointment', 'حجز موعد علاج طبيعي')}
              </h2>
              <button
                type="button"
                onClick={() => setBookModalOpen(false)}
                aria-label={tx('Close booking dialog', 'إغلاق نافذة الحجز')}
                className="typo-btn flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4EAE6] text-[#64748B] dark:border-[#36504A] dark:text-[#B3C3BD]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleBookSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="book-patient"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('Patient', 'المريض')}
                  </label>
                  <select
                    id="book-patient"
                    value={form.patientId}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        patientId: e.target.value,
                        treatmentPlanId: '',
                      })
                    }
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.patientCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="book-therapist"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('Physiotherapist', 'أخصائي العلاج الطبيعي')}
                  </label>
                  <select
                    id="book-therapist"
                    value={form.therapistId}
                    onChange={(e) =>
                      setForm({ ...form, therapistId: e.target.value })
                    }
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    {therapists.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {translateTherapistLiveStatus(t.status, locale)}
                      </option>
                    ))}
                  </select>
                  {selectedBookTherapist && (
                    <p className="typo-helper mt-1 text-[#64748B] dark:text-[#B3C3BD]">
                      {getTherapistStatusHelper(selectedBookTherapist.status, locale)}
                    </p>
                  )}
                </div>
              </div>

              {patientPlans.length > 0 && (
                <div>
                  <label
                    htmlFor="book-plan"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx(
                      'Link to Active Treatment Plan (Optional)',
                      'الربط بخطة علاج نشطة (اختياري)'
                    )}
                  </label>
                  <select
                    id="book-plan"
                    value={form.treatmentPlanId}
                    onChange={(e) =>
                      setForm({ ...form, treatmentPlanId: e.target.value })
                    }
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    <option value="">{tx('Standalone visit', 'زيارة مستقلة')}</option>
                    {patientPlans.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.title} ({translatePackageName(pl.packageName, locale)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="book-date"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('Date', 'التاريخ')}
                  </label>
                  <select
                    id="book-date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-2.5 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    {WEEK_DAYS.map((d) => (
                      <option key={d.date} value={d.date}>
                        {translateWeekDay(d, locale).shortDay}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="book-time"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('Start Time', 'وقت البدء')}
                  </label>
                  <select
                    id="book-time"
                    value={form.startHour}
                    onChange={(e) =>
                      setForm({ ...form, startHour: e.target.value })
                    }
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-2.5 font-mono-data text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    {TIME_SLOTS.map((hr) => (
                      <option key={hr} value={hr}>
                        {formatHourTime(hr)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="book-duration"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('Duration', 'المدة')}
                  </label>
                  <select
                    id="book-duration"
                    value={form.durationMinutes}
                    onChange={(e) =>
                      setForm({ ...form, durationMinutes: e.target.value })
                    }
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-2.5 font-mono-data text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    <option value="30">30 {tx('min', 'دقيقة')}</option>
                    <option value="45">45 {tx('min', 'دقيقة')}</option>
                    <option value="60">60 {tx('min', 'دقيقة')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="book-visit-type"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('Visit Type', 'نوع الزيارة')}
                  </label>
                  <select
                    id="book-visit-type"
                    value={form.visitType}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        visitType: e.target.value as VisitType,
                      })
                    }
                    className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    <option value="In-Clinic">
                      {tx('In-Clinic Treatment', 'علاج داخل العيادة')}
                    </option>
                    <option value="Home Visit">
                      {tx('Home Visit', 'زيارة منزلية')}
                    </option>
                  </select>
                </div>

                {form.visitType === 'In-Clinic' && (
                  <div>
                    <label
                      htmlFor="book-room"
                      className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                    >
                      {tx('Treatment Room', 'غرفة العلاج')}
                    </label>
                    <select
                      id="book-room"
                      value={form.room}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          room: e.target.value as TreatmentRoom,
                        })
                      }
                      className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                    >
                      <option value="Room 1">{translateRoom('Room 1', locale)}</option>
                      <option value="Room 2">{translateRoom('Room 2', locale)}</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="book-reason"
                  className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                >
                  {tx(
                    'Treatment Focus / Session Description',
                    'محور العلاج / وصف الجلسة'
                  )}
                </label>
                <input
                  id="book-reason"
                  type="text"
                  value={form.reason}
                  onChange={(e) => {
                    setForm({ ...form, reason: e.target.value });
                    if (formError) setFormError(null);
                  }}
                  placeholder={tx(
                    'e.g. Shoulder ROM mobilization — Session 4 of 12',
                    'مثال: تحريك مفصل الكتف — الجلسة 4 من 12'
                  )}
                  className="typo-control mt-1.5 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-3 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                />
              </div>

              {liveConflict.hasConflict && (
                <div
                  role="alert"
                  className="typo-label flex items-center gap-2 rounded-lg border border-[#F87171] bg-[#FEF2F2] px-3 py-2.5 text-[#991B1B] dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {tx('Scheduling conflict:', 'تعارض في الجدول:')} {liveConflict.message}
                  </span>
                </div>
              )}

              {formError && !liveConflict.hasConflict && (
                <p className="typo-label text-[#991B1B] dark:text-[#FCA5A5]">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-[#E4EAE6] dark:border-[#36504A]">
                <button
                  type="button"
                  onClick={() => setBookModalOpen(false)}
                  className="typo-btn typo-control h-10 rounded-lg border border-[#E4EAE6] px-4 text-[#202B2A] dark:border-[#36504A] dark:text-[#F2F7F4]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={liveConflict.hasConflict}
                  className="typo-btn typo-control h-10 rounded-lg bg-[#168C83] px-5 text-white hover:bg-[#176B67] disabled:opacity-50"
                >
                  {tx('Confirm Appointment', 'تأكيد الموعد')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#183B3A]/40 p-4 backdrop-blur-[8px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reschedule-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#183B3A]/15 bg-white shadow-[0_20px_25px_-5px_rgba(24,59,58,0.12)] dark:border-[#36504A] dark:bg-[#29423D]">
            <div className="flex items-center justify-between border-b border-[#E4EAE6] px-6 py-4 dark:border-[#36504A]">
              <h2
                id="reschedule-title"
                className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]"
              >
                {tx('Reschedule', 'إعادة جدولة')} — {patientsById[rescheduleTarget.patientId]?.name}
              </h2>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                aria-label={tx('Close reschedule dialog', 'إغلاق نافذة إعادة الجدولة')}
                className="typo-btn flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4EAE6] text-[#64748B] dark:border-[#36504A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRescheduleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="resch-date"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('New Date', 'التاريخ الجديد')}
                  </label>
                  <select
                    id="resch-date"
                    value={rescheduleForm.date}
                    onChange={(e) => {
                      setRescheduleForm({
                        ...rescheduleForm,
                        date: e.target.value,
                      });
                      setRescheduleError(null);
                    }}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-2.5 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    {WEEK_DAYS.map((d) => (
                      <option key={d.date} value={d.date}>
                        {translateWeekDay(d, locale).shortDay}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="resch-time"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('New Time', 'الوقت الجديد')}
                  </label>
                  <select
                    id="resch-time"
                    value={rescheduleForm.startHour}
                    onChange={(e) => {
                      setRescheduleForm({
                        ...rescheduleForm,
                        startHour: e.target.value,
                      });
                      setRescheduleError(null);
                    }}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-2.5 font-mono-data text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    {TIME_SLOTS.map((hr) => (
                      <option key={hr} value={hr}>
                        {formatHourTime(hr)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="resch-therapist"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('Therapist', 'الأخصائي')}
                  </label>
                  <select
                    id="resch-therapist"
                    value={rescheduleForm.therapistId}
                    onChange={(e) => {
                      setRescheduleForm({
                        ...rescheduleForm,
                        therapistId: e.target.value,
                      });
                      setRescheduleError(null);
                    }}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-2.5 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    {therapists.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} — {translateTherapistLiveStatus(t.status, locale)}
                      </option>
                    ))}
                  </select>
                  {selectedRescheduleTherapist && (
                    <p className="typo-helper mt-1 text-[#64748B] dark:text-[#B3C3BD]">
                      {getTherapistStatusHelper(selectedRescheduleTherapist.status, locale)}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="resch-room"
                    className="typo-label block text-[#202B2A] dark:text-[#F2F7F4]"
                  >
                    {tx('Room / Visit', 'الغرفة / الزيارة')}
                  </label>
                  <select
                    id="resch-room"
                    value={
                      rescheduleForm.visitType === 'Home Visit'
                        ? 'Home Visit'
                        : rescheduleForm.room
                    }
                    onChange={(e) => {
                      const val = e.target.value as TreatmentRoom;
                      setRescheduleForm({
                        ...rescheduleForm,
                        room: val,
                        visitType:
                          val === 'Home Visit' ? 'Home Visit' : 'In-Clinic',
                      });
                      setRescheduleError(null);
                    }}
                    className="typo-control mt-1 h-10 w-full rounded-lg border border-[#E4EAE6] bg-white px-2.5 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                  >
                    <option value="Room 1">{translateRoom('Room 1', locale)}</option>
                    <option value="Room 2">{translateRoom('Room 2', locale)}</option>
                    <option value="Home Visit">{translateRoom('Home Visit', locale)}</option>
                  </select>
                </div>
              </div>

              {(rescheduleError || liveRescheduleConflict?.hasConflict) && (
                <p role="alert" className="typo-label text-[#991B1B] dark:text-[#FCA5A5]">
                  {tx('Conflict:', 'تعارض:')}{' '}
                  {rescheduleError ?? liveRescheduleConflict?.message}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E4EAE6] dark:border-[#36504A]">
                <button
                  type="button"
                  onClick={() => setRescheduleTarget(null)}
                  className="typo-btn typo-control h-9 rounded-lg border border-[#E4EAE6] px-3.5 text-[#202B2A] dark:border-[#36504A] dark:text-[#F2F7F4]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={Boolean(liveRescheduleConflict?.hasConflict)}
                  className="typo-btn typo-control h-9 rounded-lg bg-[#168C83] px-4 text-white hover:bg-[#176B67] disabled:opacity-50"
                >
                  {tx('Save New Time', 'حفظ الموعد الجديد')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
