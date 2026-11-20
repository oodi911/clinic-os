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
import { getOperationalNow } from '../utils/appointmentStatus';
import { TODAY_DATE } from '../data/clinicSeed';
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
  canManageFlow: boolean;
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
  { id: 'confirmed', labelEn: 'Confirmed', labelAr: 'مؤكد' },
  { id: 'late', labelEn: 'Late', labelAr: 'متأخر' },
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
  canManageFlow,
  onOpenCashier,
  onUpdateTherapistStatus,
  onClearFilters,
  hasActiveFilters,
}: ReceptionBoardProps) {
  const { locale, tx } = useI18n();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const therapistsById = Object.fromEntries(therapists.map((t) => [t.id, t]));
  const isCompact = density === 'compact';
  const clinicNow = getOperationalNow(TODAY_DATE);

  return (
    <div className="space-y-5">
      {/* Room & Therapist Availability Strip */}
      <section
        aria-label={tx(
          'Treatment room and therapist availability',
          'توفر غرف العلاج وأخصائيي العلاج الطبيعي'
        )}
        className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start"
      >
        {/* Two Treatment Rooms */}
        <div className="rounded-lg border border-[#E4EAE6] bg-white p-4 shadow-[0_1px_2px_rgba(24,59,58,0.04)] xl:col-span-4 dark:border-[#36504A] dark:bg-[#213633]">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]">
              {tx('Treatment Room Availability', 'توفر غرف العلاج')}
            </h2>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#E8F0E8] text-[#176B67] dark:bg-[#1D3732] dark:text-[#75C5B4]">
              <DoorOpen className="h-4 w-4" />
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="flex min-h-[86px] flex-col justify-between rounded-md border border-[#E4EAE6] bg-[#F7F9F7] p-3 dark:border-[#36504A] dark:bg-[#172927]">
              <div className="flex items-center justify-between gap-1">
                <span className="typo-label font-mono-data font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                  {translateRoom('Room 1', locale)}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 typo-helper font-semibold whitespace-nowrap ${
                    summary.room1Busy
                      ? 'border-[#7DD3FC] bg-[#E0F2FE] text-[#0369A1] dark:border-[#38BDF8]/40 dark:bg-[#152E3D] dark:text-[#38BDF8]'
                      : 'border-[#A8BDA8]/70 bg-[#E8F0E8] text-[#176B67] dark:border-[#75C5B4]/40 dark:bg-[#1D3732] dark:text-[#75C5B4]'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${summary.room1Busy ? 'bg-[#0369A1] dark:bg-[#38BDF8]' : 'bg-[#168C83]'}`} />
                  {summary.room1Busy
                    ? tx('In Session', 'في جلسة')
                    : tx('Available', 'متاحة')}
                </span>
              </div>
              <p className="typo-helper mt-1 text-[#64748B] dark:text-[#B3C3BD]">
                {tx('Orthopedic & Manual Bay', 'جناح العظام والعلاج اليدوي')}
              </p>
            </div>

            <div className="flex min-h-[86px] flex-col justify-between rounded-md border border-[#E4EAE6] bg-[#F7F9F7] p-3 dark:border-[#36504A] dark:bg-[#172927]">
              <div className="flex items-center justify-between gap-1">
                <span className="typo-label font-mono-data font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                  {translateRoom('Room 2', locale)}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 typo-helper font-semibold whitespace-nowrap ${
                    summary.room2Busy
                      ? 'border-[#7DD3FC] bg-[#E0F2FE] text-[#0369A1] dark:border-[#38BDF8]/40 dark:bg-[#152E3D] dark:text-[#38BDF8]'
                      : 'border-[#A8BDA8]/70 bg-[#E8F0E8] text-[#176B67] dark:border-[#75C5B4]/40 dark:bg-[#1D3732] dark:text-[#75C5B4]'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${summary.room2Busy ? 'bg-[#0369A1] dark:bg-[#38BDF8]' : 'bg-[#168C83]'}`} />
                  {summary.room2Busy
                    ? tx('In Session', 'في جلسة')
                    : tx('Available', 'متاحة')}
                </span>
              </div>
              <p className="typo-helper mt-1 text-[#64748B] dark:text-[#B3C3BD]">
                {tx('Sports & Rehab Gym', 'صالة الرياضة وإعادة التأهيل')}
              </p>
            </div>
          </div>
        </div>

        {/* Therapist Availability */}
        <div className="rounded-lg border border-[#E4EAE6] bg-white p-4 shadow-[0_1px_2px_rgba(24,59,58,0.04)] xl:col-span-8 dark:border-[#36504A] dark:bg-[#213633]">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]">
              {tx('Therapist Availability', 'توفر أخصائيي العلاج الطبيعي')}
            </h2>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#E8F0E8] text-[#176B67] dark:bg-[#1D3732] dark:text-[#75C5B4]">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {therapists.map((t) => (
              <div
                key={t.id}
                className="flex min-w-0 flex-col gap-3 rounded-md border border-[#E4EAE6] bg-[#F7F9F7] p-3 dark:border-[#36504A] dark:bg-[#172927]"
              >
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PractitionerAvatar
                      name={t.name}
                      initials={t.initials}
                      avatarUrl={t.avatarUrl}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="typo-body truncate font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                        {t.name}
                      </p>
                      <p className="typo-helper truncate text-[#64748B] dark:text-[#B3C3BD]">
                        {translateRoom(t.assignedRoom, locale)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 typo-helper font-semibold ${
                      t.status === 'available'
                        ? 'border-[#A8BDA8]/70 bg-[#E8F0E8] text-[#176B67] dark:border-[#75C5B4]/40 dark:bg-[#1D3732] dark:text-[#75C5B4]'
                        : t.status === 'in-session'
                          ? 'border-[#7DD3FC] bg-[#E0F2FE] text-[#0369A1] dark:border-[#38BDF8]/40 dark:bg-[#152E3D] dark:text-[#38BDF8]'
                          : t.status === 'home-visit'
                            ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#92400E] dark:border-[#FCD34D]/50 dark:bg-[#382A13] dark:text-[#FCD34D]'
                            : 'border-[#CBD5E1] bg-[#F1F5F9] text-[#475569] dark:border-[#36504A] dark:bg-[#243336] dark:text-[#B3C3BD]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        t.status === 'available'
                          ? 'bg-[#168C83]'
                          : t.status === 'in-session'
                            ? 'bg-[#0369A1]'
                            : t.status === 'home-visit'
                              ? 'bg-[#D97706]'
                              : 'bg-[#64748B]'
                      }`}
                    />
                    {translateTherapistStatus(t.status, locale)}
                  </span>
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
                  className="typo-control h-10 w-full min-w-0 rounded-md border border-[#E4EAE6] bg-white px-2.5 text-[#202B2A] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4]"
                >
                  <option value="available">{translateTherapistStatus('available', locale)}</option>
                  <option value="in-session">{translateTherapistStatus('in-session', locale)}</option>
                  <option value="home-visit">{translateTherapistStatus('home-visit', locale)}</option>
                  <option value="off-duty">{translateTherapistStatus('off-duty', locale)}</option>
                </select>
                <p className="typo-helper text-[#64748B] dark:text-[#B3C3BD]">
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
        className="rounded-lg border border-[#E4EAE6] bg-white shadow-[0_1px_2px_rgba(24,59,58,0.04)] dark:border-[#36504A] dark:bg-[#213633]"
      >
        <div className="flex flex-col gap-3 border-b border-[#E4EAE6] p-3 sm:p-4 xl:flex-row xl:items-center xl:justify-between dark:border-[#36504A]">
          <div
            role="tablist"
            aria-label={tx("Filter today's reception queue", 'تصفية قائمة استقبال اليوم')}
            className="flex w-full max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] p-1 dark:border-[#36504A] dark:bg-[#172927] xl:w-auto"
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
                  className={`typo-btn typo-label shrink-0 rounded-md px-3 py-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] ${
                    active
                      ? 'bg-[#168C83] text-white shadow-xs dark:bg-[#176B67] dark:text-white'
                      : 'text-[#64748B] hover:text-[#202B2A] dark:text-[#B3C3BD] dark:hover:text-[#F2F7F4]'
                  }`}
                >
                  {tx(tab.labelEn, tab.labelAr)}
                </button>
              );
            })}
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5 xl:justify-end">
            <div
              className="flex shrink-0 items-center rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] p-0.5 dark:border-[#36504A] dark:bg-[#172927]"
              role="group"
              aria-label={tx('Table density', 'كثافة الجدول')}
            >
              <button
                type="button"
                onClick={() => onChangeDensity('standard')}
                aria-pressed={density === 'standard'}
                className={`typo-btn typo-label flex items-center gap-1.5 rounded-md px-2.5 py-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] ${
                  density === 'standard'
                    ? 'bg-white text-[#202B2A] shadow-xs dark:bg-[#29423D] dark:text-[#F2F7F4]'
                    : 'text-[#64748B] hover:text-[#202B2A] dark:text-[#B3C3BD]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tx('Standard', 'قياسي')}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeDensity('compact')}
                aria-pressed={density === 'compact'}
                className={`typo-btn typo-label rounded-md px-2.5 py-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] ${
                  density === 'compact'
                    ? 'bg-white text-[#202B2A] shadow-xs dark:bg-[#29423D] dark:text-[#F2F7F4]'
                    : 'text-[#64748B] hover:text-[#202B2A] dark:text-[#B3C3BD]'
                }`}
              >
                {tx('Compact', 'مضغوط')}
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenQuickRegister}
              className="typo-btn typo-control inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-[#168C83] px-3.5 text-[#168C83] whitespace-nowrap hover:bg-[#E8F0E8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] dark:border-[#75C5B4] dark:text-[#75C5B4] dark:hover:bg-[#1D3732]"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{tx('Quick Register', 'تسجيل سريع')}</span>
            </button>

            <button
              type="button"
              onClick={onOpenWalkIn}
              className="typo-btn typo-control inline-flex h-10 shrink-0 items-center gap-2 rounded-md bg-[#168C83] px-4 text-white whitespace-nowrap hover:bg-[#176B67] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#75C5B4] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#213633]"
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
          <div className="overflow-x-auto overscroll-x-contain">
            <table className="w-full min-w-[1080px] border-collapse text-start">
              <thead>
                <tr className="typo-label border-b border-[#E4EAE6] bg-[#F7F9F7]/70 text-[#64748B] dark:border-[#36504A] dark:bg-[#172927]/60 dark:text-[#B3C3BD]">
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
                            className="typo-body text-start font-semibold text-[#202B2A] decoration-[#168C83]/50 decoration-1 underline-offset-2 hover:text-[#168C83] hover:underline dark:text-[#F2F7F4] dark:hover:text-[#75C5B4]"
                          >
                            {patient?.name ?? tx('Patient', 'مريض')}
                          </button>
                          {appt.isWalkIn && (
                            <span className="typo-label rounded border border-[#A8BDA8]/60 bg-[#E8F0E8] px-1.5 py-0.5 font-semibold text-[#176B67] dark:border-[#75C5B4]/40 dark:bg-[#1D3732] dark:text-[#75C5B4]">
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
                        <StatusBadge
                          status={appt.status}
                          appointment={appt}
                          now={clinicNow}
                        />
                      </td>

                      <td className={`${cellPad} px-3 align-middle whitespace-nowrap`}>
                        <span className="typo-label font-mono-data rounded border border-[#E4EAE6] bg-[#F7F9F7] px-2 py-1 text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]">
                          {translateRoom(appt.room, locale)}
                        </span>
                      </td>

                      <td className={`${cellPad} ps-3 pe-5 align-middle text-end whitespace-nowrap`}>
                        <div className="relative inline-flex items-center justify-end gap-2">
                          {canManageFlow && appt.status === 'scheduled' && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAppointmentStatus(appt.id, 'confirmed')
                              }
                              className={`typo-btn typo-label rounded-lg border border-appt-green-line bg-appt-green-bg px-2.5 text-appt-green ${
                                isCompact ? 'h-8' : 'h-9'
                              }`}
                            >
                              {tx('Confirm', 'تأكيد')}
                            </button>
                          )}

                          {canManageFlow &&
                            (appt.status === 'scheduled' ||
                              appt.status === 'confirmed') && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateAppointmentStatus(appt.id, 'late')
                                }
                                className={`typo-btn typo-label rounded-lg border border-appt-yellow-line bg-appt-yellow-bg px-2.5 text-appt-yellow ${
                                  isCompact ? 'h-8' : 'h-9'
                                }`}
                              >
                                {tx('Mark Late', 'تسجيل تأخر')}
                              </button>
                            )}

                          {canManageFlow &&
                            (appt.status === 'scheduled' ||
                              appt.status === 'confirmed' ||
                              appt.status === 'late') && (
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
