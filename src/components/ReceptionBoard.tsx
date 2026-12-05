import { useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  DoorOpen,
  MoreHorizontal,
  Play,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  DensityMode,
  Patient,
  Therapist,
  TherapistStatus,
  TreatmentPlan,
  TreatmentSession,
} from '../types/clinic';
import { StatusBadge } from './StatusBadge';
import { PractitionerAvatar } from './PractitionerAvatar';
import {
  formatHourTime,
  getRemainingPlanSessions,
  ReceptionSummary,
} from '../utils/clinicLogic';
import { useI18n } from '../i18n/I18nContext';
import {
  getTherapistStatusHelper,
  translateRoom,
  translateTherapistStatus,
} from '../i18n/translations';

interface ReceptionBoardProps {
  appointments: Appointment[];
  patientsById: Record<string, Patient>;
  therapists: Therapist[];
  plansById: Record<string, TreatmentPlan>;
  sessions: TreatmentSession[];
  summary: ReceptionSummary;
  statusFilter: AppointmentStatus | 'all';
  onChangeStatusFilter: (status: AppointmentStatus | 'all') => void;
  density: DensityMode;
  onChangeDensity: (density: DensityMode) => void;
  onOpenQuickRegister: () => void;
  onOpenWalkIn: () => void;
  onUpdateAppointmentStatus: (apptId: string, status: AppointmentStatus) => void;
  onOpenPatientEmr: (patientId: string) => void;
  onOpenSessionWorkspace: (sessionId?: string) => void;
  canOpenCashier: boolean;
  onOpenCashier: (sessionId?: string) => void;
  onUpdateTherapistStatus: (therapistId: string, status: TherapistStatus) => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
}

const FILTER_TABS: Array<{
  id: AppointmentStatus | 'all';
  labelEn: string;
  labelAr: string;
}> = [
  { id: 'all', labelEn: "Today's Queue", labelAr: 'قائمة اليوم' },
  { id: 'waiting', labelEn: 'Waiting', labelAr: 'الانتظار' },
  { id: 'checked-in', labelEn: 'Checked-in', labelAr: 'تم تسجيل الحضور' },
  { id: 'in-session', labelEn: 'In Session', labelAr: 'في الجلسة' },
  { id: 'scheduled', labelEn: 'Scheduled', labelAr: 'مجدول' },
  { id: 'completed', labelEn: 'Completed', labelAr: 'مكتمل' },
];

export function ReceptionBoard({
  appointments,
  patientsById,
  therapists,
  plansById,
  sessions,
  summary,
  statusFilter,
  onChangeStatusFilter,
  density,
  onChangeDensity,
  onOpenQuickRegister,
  onOpenWalkIn,
  onUpdateAppointmentStatus,
  onOpenPatientEmr,
  onOpenSessionWorkspace,
  canOpenCashier,
  onOpenCashier,
  onUpdateTherapistStatus,
  onClearFilters,
  hasActiveFilters,
}: ReceptionBoardProps) {
  const { locale, tx } = useI18n();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const therapistsById = Object.fromEntries(therapists.map((t) => [t.id, t]));
  const isCompact = density === 'compact';

  return (
    <div className="space-y-6">
      {/* Room & Therapist Availability Strip */}
      <section
        aria-label={tx(
          'Treatment room and therapist availability',
          'توفر غرف العلاج وأخصائيي العلاج الطبيعي'
        )}
        className="grid grid-cols-1 gap-4 lg:grid-cols-12"
      >
        {/* Two Treatment Rooms — balanced vertical layout with live room occupancy context */}
        <div className="glass-surface lg:col-span-4 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {tx('Treatment Room Availability', 'توفر غرف العلاج')}
            </h2>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#294F7F]/10 text-[#294F7F] dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
              <DoorOpen className="h-4 w-4" />
            </div>
          </div>
          <div className="space-y-3 flex-1 flex flex-col justify-between">
            {(
              [
                {
                  room: 'Room 1' as const,
                  busy: summary.room1Busy,
                  descEn: 'Orthopedic & Manual Bay',
                  descAr: 'جناح العظام والعلاج اليدوي',
                },
                {
                  room: 'Room 2' as const,
                  busy: summary.room2Busy,
                  descEn: 'Sports & Rehab Gym',
                  descAr: 'صالة الرياضة وإعادة التأهيل',
                },
              ] as const
            ).map((rm) => {
              const activeAppt = appointments.find(
                (a) => a.room === rm.room && a.status === 'in-session'
              );
              const queuedForRoom = appointments.filter(
                (a) =>
                  a.room === rm.room &&
                  (a.status === 'waiting' ||
                    a.status === 'checked-in' ||
                    a.status === 'scheduled')
              ).length;
              const activePatient = activeAppt
                ? patientsById[activeAppt.patientId]
                : undefined;
              const activeTherapist = activeAppt
                ? therapistsById[activeAppt.therapistId]
                : undefined;

              return (
                <div
                  key={rm.room}
                  className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="typo-label font-mono-data font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                        {translateRoom(rm.room, locale)}
                      </span>
                      <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                        {tx(rm.descEn, rm.descAr)}
                      </p>
                    </div>
                    <span
                      className={`typo-helper rounded-lg px-2 py-0.5 font-semibold whitespace-nowrap shrink-0 ${
                        rm.busy
                          ? 'bg-[#294F7F]/12 text-[#294F7F] dark:bg-[#294F7F]/30 dark:text-[#C5D8F2]'
                          : 'bg-[#E9F5F2] text-[#176B67] dark:bg-[#168C83]/22 dark:text-[#75C5B4]'
                      }`}
                    >
                      {rm.busy
                        ? tx('In Session', 'في جلسة')
                        : tx('Available', 'متاحة')}
                    </span>
                  </div>
                  <div className="mt-2 pt-2 border-t border-[#E6ECF4] dark:border-white/8 typo-helper text-[#52637A] dark:text-[#94A3B8] flex items-center justify-between gap-2">
                    <span className="truncate">
                      {activePatient
                        ? `${activePatient.name}${activeTherapist ? ` · ${activeTherapist.name}` : ''}`
                        : tx('Ready for walk-in or scheduled session', 'جاهزة للاستقبال الفوري أو المواعيد')}
                    </span>
                    {queuedForRoom > 0 && (
                      <span className="font-mono-data shrink-0 text-[#294F7F] dark:text-[#C5D8F2] font-medium">
                        {tx(`${queuedForRoom} queued`, `${queuedForRoom} بالجدول`)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Therapist Availability */}
        <div className="glass-surface lg:col-span-8 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {tx('Therapist Availability', 'توفر أخصائيي العلاج الطبيعي')}
            </h2>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#168C83]/12 text-[#168C83] dark:bg-[#168C83]/22 dark:text-[#75C5B4]">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {therapists.map((t) => (
              <div
                key={t.id}
                className="flex flex-col gap-1.5 rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 px-3.5 py-3 dark:border-white/10 dark:bg-[#0E1B2F]/80"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PractitionerAvatar
                      name={t.name}
                      initials={t.initials}
                      avatarUrl={t.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="typo-body whitespace-nowrap font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                        {t.name}
                      </p>
                      <p className="typo-helper whitespace-nowrap text-[#52637A] dark:text-[#B8C4D5]">
                        {translateRoom(t.assignedRoom, locale)}
                      </p>
                    </div>
                  </div>
                  <select
                    aria-label={tx(`Availability for ${t.name}`, `حالة توفر ${t.name}`)}
                    title={getTherapistStatusHelper(t.status, locale)}
                    value={t.status}
                    onChange={(e) =>
                      onUpdateTherapistStatus(
                        t.id,
                        e.target.value as TherapistStatus
                      )
                    }
                    className="typo-label h-8 max-w-[175px] shrink-0 rounded-lg border border-[#DDE4EE] bg-white px-2 text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA]"
                  >
                    <option value="available">{translateTherapistStatus('available', locale)}</option>
                    <option value="in-session">{translateTherapistStatus('in-session', locale)}</option>
                    <option value="home-visit">{translateTherapistStatus('home-visit', locale)}</option>
                    <option value="off-duty">{translateTherapistStatus('off-duty', locale)}</option>
                  </select>
                </div>
                <p className="typo-helper text-[#52637A] dark:text-[#94A3B8]">
                  {getTherapistStatusHelper(t.status, locale)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Main Reception Queue & Check-In Table */}
      <section
        aria-label={tx(
          "Today's appointments and reception queue",
          'مواعيد اليوم وقائمة الاستقبال'
        )}
        className="glass-surface rounded-2xl overflow-hidden"
      >
        <div className="flex flex-col gap-3 border-b border-[#DDE4EE] p-4 xl:flex-row xl:items-center xl:justify-between dark:border-white/10">
          <div
            role="tablist"
            aria-label={tx("Filter today's reception queue", 'تصفية قائمة استقبال اليوم')}
            className="flex flex-wrap items-center gap-1 rounded-xl bg-[#F4F6FA] p-1 border border-[#DDE4EE] dark:bg-[#0D1A2D] dark:border-white/10"
          >
            {FILTER_TABS.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeStatusFilter(tab.id)}
                  className={`typo-btn typo-label rounded-lg px-3 py-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                      : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
                  }`}
                >
                  {tx(tab.labelEn, tab.labelAr)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              className="flex items-center rounded-xl border border-[#DDE4EE] bg-[#F4F6FA] p-0.5 dark:border-white/10 dark:bg-[#0D1A2D]"
              role="group"
              aria-label={tx('Table density', 'كثافة الجدول')}
            >
              <button
                type="button"
                onClick={() => onChangeDensity('standard')}
                aria-pressed={density === 'standard'}
                className={`typo-btn typo-label flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                  density === 'standard'
                    ? 'bg-white text-[#101D31] shadow-xs dark:bg-[#1A2D49] dark:text-[#F4F6FA]'
                    : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tx('Standard', 'قياسي')}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeDensity('compact')}
                aria-pressed={density === 'compact'}
                className={`typo-btn typo-label rounded-lg px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                  density === 'compact'
                    ? 'bg-white text-[#101D31] shadow-xs dark:bg-[#1A2D49] dark:text-[#F4F6FA]'
                    : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5]'
                }`}
              >
                {tx('Compact', 'مضغوط')}
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenQuickRegister}
              className="typo-btn typo-control inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#168C83] px-3.5 text-[#168C83] hover:bg-[#E8F0E8] whitespace-nowrap shrink-0 dark:border-[#75C5B4] dark:text-[#75C5B4] dark:hover:bg-[#1D3732]"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{tx('Quick Register', 'تسجيل سريع')}</span>
            </button>

            <button
              type="button"
              onClick={onOpenWalkIn}
              className="typo-btn typo-control inline-flex h-10 items-center gap-2 rounded-lg bg-[#168C83] px-4 text-white hover:bg-[#176B67] whitespace-nowrap shrink-0"
            >
              <UserCheck className="h-4 w-4" aria-hidden="true" />
              <span>{tx('Walk-In Check-In', 'تسجيل حضور فوري')}</span>
            </button>
          </div>
        </div>

        {appointments.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]">
              {tx('No appointments match this filter', 'لا توجد مواعيد مطابقة للتصفية')}
            </p>
            <p className="typo-body mt-1 text-[#64748B] dark:text-[#B3C3BD]">
              {hasActiveFilters
                ? tx(
                    'Clear your status filter or search query to view all appointments for today.',
                    'امسح تصفية الحالة أو نص البحث لعرض جميع مواعيد اليوم.'
                  )
                : tx(
                    'Register a walk-in patient or book a new appointment.',
                    'سجّل حالة حضور فوري أو احجز موعداً جديداً.'
                  )}
            </p>
            <div className="mt-4 flex items-center gap-3">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="typo-btn typo-control h-9 rounded-lg border border-[#168C83] px-4 text-[#168C83] hover:bg-[#E8F0E8] dark:border-[#75C5B4] dark:text-[#75C5B4]"
                >
                  {tx('Clear Filters', 'مسح التصفية')}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenWalkIn}
                className="typo-btn typo-control h-9 rounded-lg bg-[#168C83] px-4 text-white hover:bg-[#176B67]"
              >
                {tx('Walk-In Check-In', 'تسجيل حضور فوري')}
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="typo-table-head border-b border-[#DDE4EE] bg-[#F8F7F4]/90 text-[#52637A] uppercase dark:border-white/10 dark:bg-[#0D1A2D]/70 dark:text-[#B8C4D5]">
                  <th className="py-3 ps-5 pe-3 text-start font-medium whitespace-nowrap">
                    {tx('Time', 'الوقت')}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {tx('Patient & Plan', 'المريض والخطة')}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {tx('Physiotherapist', 'أخصائي العلاج الطبيعي')}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {tx('Status', 'الحالة')}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {tx('Room / Type', 'الغرفة / النوع')}
                  </th>
                  <th className="py-3 ps-3 pe-5 text-end font-medium whitespace-nowrap">
                    {tx('Workflow Actions', 'إجراءات سير العمل')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EAE6] dark:divide-[#36504A]">
                {appointments.map((appt) => {
                  const patient = patientsById[appt.patientId];
                  const therapist = therapistsById[appt.therapistId];
                  const plan = appt.treatmentPlanId
                    ? plansById[appt.treatmentPlanId]
                    : undefined;
                  const planProgress = plan
                    ? getRemainingPlanSessions(plan, sessions)
                    : null;
                  const cellPad = isCompact ? 'py-2' : 'py-3.5';
                  const menuOpen = openMenuId === appt.id;

                  return (
                    <tr
                      key={appt.id}
                      className="transition-colors hover:bg-[#F7F9F7] dark:hover:bg-[#29423D]/50"
                    >
                      <td className={`${cellPad} ps-5 pe-3 align-middle whitespace-nowrap`}>
                        <div className="typo-body font-mono-data ltr-isolate font-medium text-[#202B2A] dark:text-[#F2F7F4] inline-block">
                          {formatHourTime(appt.startHour)}
                        </div>
                        {!isCompact && (
                          <div className="typo-helper font-mono-data text-[#64748B] dark:text-[#B3C3BD]">
                            {appt.durationMinutes} {tx('min', 'دقيقة')}
                          </div>
                        )}
                      </td>

                      <td className={`${cellPad} px-3 align-middle`}>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => patient && onOpenPatientEmr(patient.id)}
                            className="typo-body text-start font-medium text-[#202B2A] hover:text-[#168C83] dark:text-[#F2F7F4] dark:hover:text-[#75C5B4]"
                          >
                            {patient?.name ?? tx('Patient', 'مريض')}
                          </button>
                          {appt.isWalkIn && (
                            <span className="typo-label rounded bg-[#E8F0E8] px-1.5 py-0.5 font-semibold text-[#176B67] dark:bg-[#1D3732] dark:text-[#75C5B4]">
                              {tx('Walk-In', 'حضور فوري')}
                            </span>
                          )}
                        </div>
                        <div className="typo-helper mt-0.5 flex flex-wrap items-center gap-1.5 text-[#64748B] dark:text-[#B3C3BD]">
                          <span className="font-mono-data ltr-isolate">
                            {patient?.patientCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[230px]">
                            {appt.reason}
                          </span>
                          {planProgress && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-data text-[#168C83] dark:text-[#75C5B4]">
                                {planProgress.remainingCount} {tx('left', 'متبقية')}
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className={`${cellPad} px-3 align-middle whitespace-nowrap`}>
                        <div className="typo-body font-medium text-[#202B2A] dark:text-[#F2F7F4]">
                          {therapist?.name ?? tx('Assigned PT', 'الأخصائي المعين')}
                        </div>
                        {!isCompact && (
                          <div className="typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                            {therapist?.specialty}
                          </div>
                        )}
                      </td>

                      <td className={`${cellPad} px-3 align-middle whitespace-nowrap`}>
                        <StatusBadge status={appt.status} />
                      </td>

                      <td className={`${cellPad} px-3 align-middle whitespace-nowrap`}>
                        <span className="typo-label font-mono-data rounded border border-[#E4EAE6] bg-[#F7F9F7] px-2 py-1 text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]">
                          {translateRoom(appt.room, locale)}
                        </span>
                      </td>

                      <td className={`${cellPad} ps-3 pe-5 align-middle text-end whitespace-nowrap`}>
                        <div className="relative inline-flex items-center justify-end gap-2">
                          {appt.status === 'scheduled' && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAppointmentStatus(appt.id, 'checked-in')
                              }
                              className={`typo-btn typo-label rounded-lg border border-[#168C83] px-2.5 text-[#168C83] hover:bg-[#E8F0E8] dark:border-[#75C5B4] dark:text-[#75C5B4] dark:hover:bg-[#1D3732] ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              {tx('Check In', 'تسجيل الحضور')}
                            </button>
                          )}

                          {(appt.status === 'checked-in' ||
                            appt.status === 'waiting') && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAppointmentStatus(appt.id, 'in-session')
                              }
                              className={`typo-btn typo-label inline-flex items-center gap-1 rounded-lg bg-[#168C83] px-2.5 text-white hover:bg-[#176B67] ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              <Play className="h-3 w-3" />
                              <span>{tx('Start Session', 'بدء الجلسة')}</span>
                            </button>
                          )}

                          {appt.status === 'in-session' && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenSessionWorkspace(appt.sessionId)
                              }
                              className={`typo-btn typo-label inline-flex items-center gap-1 rounded-lg border border-[#168C83] px-2.5 text-[#168C83] hover:bg-[#E8F0E8] dark:border-[#75C5B4] dark:text-[#75C5B4] ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{tx('Document & Complete', 'توثيق وإنهاء')}</span>
                            </button>
                          )}

                          {appt.status === 'completed' && canOpenCashier && (
                            <button
                              type="button"
                              onClick={() => onOpenCashier(appt.sessionId)}
                              className={`typo-btn typo-label inline-flex items-center gap-1 rounded-lg bg-[#168C83] px-2.5 text-white hover:bg-[#176B67] ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              <span>{tx('Open Cashier', 'فتح الكاشير')}</span>
                            </button>
                          )}

                          {appt.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() =>
                                patient && onOpenPatientEmr(patient.id)
                              }
                              className={`typo-btn typo-label rounded-lg border border-[#E4EAE6] px-2.5 text-[#64748B] hover:text-[#202B2A] dark:border-[#36504A] dark:text-[#B3C3BD] ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              {tx('View EMR', 'عرض السجل')}
                            </button>
                          )}

                          <div className="relative">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenMenuId(menuOpen ? null : appt.id)
                              }
                              aria-expanded={menuOpen}
                              aria-label={tx(
                                `More actions for ${patient?.name ?? 'appointment'}`,
                                `المزيد من الإجراءات لـ ${patient?.name ?? 'الموعد'}`
                              )}
                              className={`typo-btn flex items-center justify-center rounded-lg border border-[#E4EAE6] bg-white text-[#64748B] hover:bg-[#F7F9F7] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#B3C3BD] dark:hover:bg-[#29423D] ${
                                isCompact ? 'h-8 w-8' : 'h-9 w-9'
                              }`}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>

                            {menuOpen && (
                              <div
                                role="menu"
                                className="absolute end-0 z-20 mt-1 w-48 rounded-lg border border-[#E4EAE6] bg-white p-1.5 text-start shadow-[0_4px_16px_-2px_rgba(24,59,58,0.08)] dark:border-[#36504A] dark:bg-[#29423D]"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    if (patient) onOpenPatientEmr(patient.id);
                                    setOpenMenuId(null);
                                  }}
                                  className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-[#202B2A] hover:bg-[#F7F9F7] dark:text-[#F2F7F4] dark:hover:bg-[#213633]"
                                >
                                  {tx('Open Patient EMR', 'فتح السجل الطبي')}
                                </button>
                                {appt.status === 'checked-in' && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onUpdateAppointmentStatus(appt.id, 'waiting');
                                      setOpenMenuId(null);
                                    }}
                                    className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-[#202B2A] hover:bg-[#F7F9F7] dark:text-[#F2F7F4] dark:hover:bg-[#213633]"
                                  >
                                    {tx('Move to Waiting Queue', 'نقل لقائمة الانتظار')}
                                  </button>
                                )}
                                {appt.sessionId && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onOpenSessionWorkspace(appt.sessionId);
                                      setOpenMenuId(null);
                                    }}
                                    className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-[#202B2A] hover:bg-[#F7F9F7] dark:text-[#F2F7F4] dark:hover:bg-[#213633]"
                                  >
                                    {tx('Open Treatment Session', 'فتح جلسة العلاج')}
                                  </button>
                                )}
                                {appt.status === 'completed' && canOpenCashier && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onOpenCashier(appt.sessionId);
                                      setOpenMenuId(null);
                                    }}
                                    className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-[#176B67] hover:bg-[#E8F0E8] dark:text-[#75C5B4] dark:hover:bg-[#1D3732]"
                                  >
                                    {tx('Open Cashier', 'فتح الكاشير')}
                                  </button>
                                )}
                                {appt.status !== 'completed' &&
                                  appt.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onUpdateAppointmentStatus(
                                          appt.id,
                                          'cancelled'
                                        );
                                        setOpenMenuId(null);
                                      }}
                                      className="typo-btn typo-label flex w-full items-center rounded-md px-2.5 py-1.5 text-[#991B1B] hover:bg-[#FEF2F2] dark:text-[#FCA5A5] dark:hover:bg-[#3B1C1D]"
                                    >
                                      {tx('Cancel Appointment', 'إلغاء الموعد')}
                                    </button>
                                  )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
