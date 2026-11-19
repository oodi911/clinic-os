import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  MoreVertical,
  RefreshCw,
  Search,
  Shield,
  Sun,
  Terminal,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  Appointment,
  AuthUser,
  ConnectivityStatus,
  Patient,
  TherapistStatus,
} from '../types/clinic';
import { PractitionerAvatar } from './PractitionerAvatar';
import { PWAInstallButton } from './PWAInstallButton';
import { useI18n } from '../i18n/I18nContext';
import {
  canAccessTechnicalMonitoring,
} from '../utils/clinicLogic';
import {
  getTherapistStatusHelper,
  translateConnectivityShort,
  translateRoom,
  translateTherapistLiveStatus,
  translateUserRole,
} from '../i18n/translations';

interface TopHeaderProps {
  searchQuery: string;
  onChangeSearch: (query: string) => void;
  liveStatus: TherapistStatus;
  onChangeLiveStatus: (status: TherapistStatus) => void;
  currentUser: AuthUser;
  onLogout: () => void;
  onOpenMonitoring?: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenMobileNav: () => void;
  patients: Patient[];
  waitingAppointments: Appointment[];
  onJumpToPatient: (patientId: string) => void;
  connectivityStatus: ConnectivityStatus;
  pendingSyncCount: number;
  conflictCount: number;
  onOpenSyncDrawer: () => void;
}

const LIVE_STATUS_OPTIONS: Array<{
  value: TherapistStatus;
  dotColor: string;
}> = [
  { value: 'available', dotColor: 'bg-[#168C83]' },
  { value: 'in-session', dotColor: 'bg-[#0369A1]' },
  { value: 'home-visit', dotColor: 'bg-[#D97706]' },
  { value: 'off-duty', dotColor: 'bg-[#64748B]' },
];

export function TopHeader({
  searchQuery,
  onChangeSearch,
  liveStatus,
  onChangeLiveStatus,
  currentUser,
  onLogout,
  onOpenMonitoring,
  darkMode,
  onToggleDarkMode,
  onOpenMobileNav,
  patients,
  waitingAppointments,
  onJumpToPatient,
  connectivityStatus,
  pendingSyncCount,
  conflictCount,
  onOpenSyncDrawer,
}: TopHeaderProps) {
  const { locale, setLocale, tx } = useI18n();
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileOverflowOpen, setMobileOverflowOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const mobileOverflowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (statusRef.current && !statusRef.current.contains(target)) {
        setStatusMenuOpen(false);
      }
      if (accountRef.current && !accountRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (mobileOverflowRef.current && !mobileOverflowRef.current.contains(target)) {
        setMobileOverflowOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const currentStatusOption =
    LIVE_STATUS_OPTIONS.find((s) => s.value === liveStatus) ?? LIVE_STATUS_OPTIONS[0];

  const patientsById = Object.fromEntries(patients.map((p) => [p.id, p]));

  const quickMatches =
    searchQuery.trim().length > 0
      ? patients
          .filter(
            (p) =>
              p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
              p.patientCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
              p.diagnosis.toLowerCase().includes(searchQuery.toLowerCase())
          )
          .slice(0, 5)
      : [];

  return (
    <header
      data-testid="clinic-top-header"
      className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 sm:gap-3 border-b border-[#E4EAE6] bg-white px-2.5 sm:px-4 lg:px-6 dark:border-[#36504A] dark:bg-[#213633]"
    >
      {/* Start: Mobile Drawer Trigger + Brand Compact + Global Patient Search */}
      <div className="flex flex-1 items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label={tx('Open navigation menu', 'فتح قائمة التنقل')}
          className="typo-btn flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border border-[#E4EAE6] text-[#202B2A] hover:bg-[#F7F9F7] md:hidden dark:border-[#36504A] dark:text-[#F2F7F4] dark:hover:bg-[#29423D]"
        >
          <Menu className="h-[18px] w-[18px]" />
        </button>

        <span className="typo-control font-semibold text-[#183B3A] dark:text-[#75C5B4] truncate md:hidden">
          Clinic OS
        </span>

        <div className="relative hidden md:block w-full max-w-[380px]">
          <label htmlFor="global-clinic-search" className="sr-only">
            {tx('Search patients, IDs, or diagnoses', 'ابحث عن المرضى أو أرقام الملفات أو التشخيص')}
          </label>
          <Search className="pointer-events-none absolute start-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#64748B] dark:text-[#B3C3BD]" />
          <input
            ref={searchInputRef}
            id="global-clinic-search"
            type="text"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder={tx(
              'Search patient, ID, or diagnosis...',
              'ابحث عن مريض، رقم ملف، أو تشخيص...'
            )}
            className="typo-control h-9 w-full rounded-lg border border-[#E4EAE6] bg-white ps-9 pe-14 text-[#202B2A] placeholder:text-[#64748B] transition-shadow focus:border-[#168C83] focus:outline-none focus:shadow-[0_0_0_3px_rgba(22,140,131,0.15)] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4] dark:placeholder:text-[#B3C3BD] dark:focus:border-[#75C5B4]"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onChangeSearch('')}
              aria-label={tx('Clear search', 'مسح البحث')}
              className="absolute end-2.5 top-1/2 z-10 -translate-y-1/2 rounded p-1 text-[#64748B] hover:text-[#202B2A] dark:text-[#B3C3BD] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className="typo-label pointer-events-none absolute end-2.5 top-1/2 z-10 -translate-y-1/2 rounded border border-[#E4EAE6] bg-[#F7F9F7] px-1.5 py-0.5 font-mono-data text-[#64748B] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#B3C3BD]">
              <span className="ltr-isolate">⌘K</span>
            </kbd>
          )}

          {searchFocused && quickMatches.length > 0 && (
            <div className="absolute start-0 end-0 mt-1.5 rounded-lg border border-[#E4EAE6] bg-white p-1.5 shadow-[0_4px_16px_-2px_rgba(24,59,58,0.08)] dark:border-[#36504A] dark:bg-[#29423D]">
              <p className="typo-label px-2.5 py-1 text-[#64748B] dark:text-[#B3C3BD]">
                {tx('Open Patient EMR', 'فتح السجل الطبي للمريض')}
              </p>
              {quickMatches.map((match) => (
                <button
                  key={match.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onJumpToPatient(match.id);
                    setSearchFocused(false);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-start hover:bg-[#F7F9F7] dark:hover:bg-[#213633]"
                >
                  <div className="min-w-0">
                    <span className="typo-control text-[#202B2A] dark:text-[#F2F7F4]">
                      {match.name}
                    </span>
                    <span className="typo-helper ms-2 font-mono-data ltr-isolate text-[#64748B] dark:text-[#B3C3BD]">
                      {match.patientCode}
                    </span>
                  </div>
                  <span className="typo-helper ms-2 truncate max-w-[160px] text-[#168C83] dark:text-[#75C5B4]">
                    {match.diagnosis}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* End: Consistent Utility Controls Across Viewports */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Sync / Connectivity Indicator */}
        <button
          type="button"
          onClick={onOpenSyncDrawer}
          data-testid="connectivity-indicator"
          aria-label={tx('Offline and synchronization status', 'حالة الاتصال والمزامنة')}
          className={`typo-btn typo-label flex h-11 w-11 sm:h-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg border sm:px-2.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] ${
            connectivityStatus === 'sync-error'
              ? 'border-[#F87171] bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]'
              : connectivityStatus === 'offline'
                ? 'border-[#CBD5E1] bg-[#F1F5F9] text-[#475569] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#B3C3BD]'
                : connectivityStatus === 'pending-sync'
                  ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#92400E] dark:border-[#FCD34D]/40 dark:bg-[#382A13] dark:text-[#FCD34D]'
                  : 'border-[#A8BDA8] bg-[#E8F0E8] text-[#176B67] dark:border-[#36504A] dark:bg-[#1D3732] dark:text-[#75C5B4]'
          }`}
        >
          {connectivityStatus === 'online' && <Wifi className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />}
          {connectivityStatus === 'offline' && <WifiOff className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />}
          {connectivityStatus === 'pending-sync' && (
            <RefreshCw className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0 animate-spin" />
          )}
          {connectivityStatus === 'sync-error' && (
            <AlertTriangle className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
          )}
          <span className="hidden xl:inline">
            {translateConnectivityShort(
              connectivityStatus,
              pendingSyncCount,
              conflictCount,
              locale
            )}
          </span>
        </button>

        {/* Equal-Weight Segmented Language Switcher: English | العربية */}
        <div
          data-testid="language-switcher"
          role="group"
          aria-label={tx('Interface language', 'لغة الواجهة')}
          className="flex h-11 sm:h-9 items-center rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] p-0.5 shrink-0 dark:border-[#36504A] dark:bg-[#172927]"
        >
          <button
            type="button"
            onClick={() => setLocale('en')}
            aria-pressed={locale === 'en'}
            className={`typo-btn typo-label inline-flex h-9 sm:h-7 min-w-[38px] sm:min-w-[66px] items-center justify-center rounded-md px-2 whitespace-nowrap transition-colors ${
              locale === 'en'
                ? 'bg-white text-[#176B67] shadow-xs dark:bg-[#29423D] dark:text-[#75C5B4]'
                : 'text-[#64748B] hover:text-[#202B2A] dark:text-[#B3C3BD] dark:hover:text-white'
            }`}
          >
            <span className="hidden sm:inline">English</span>
            <span className="sm:hidden">EN</span>
          </button>
          <button
            type="button"
            onClick={() => setLocale('ar')}
            aria-pressed={locale === 'ar'}
            className={`typo-btn typo-label inline-flex h-9 sm:h-7 min-w-[38px] sm:min-w-[66px] items-center justify-center rounded-md px-2 whitespace-nowrap transition-colors ${
              locale === 'ar'
                ? 'bg-white text-[#176B67] shadow-xs dark:bg-[#29423D] dark:text-[#75C5B4]'
                : 'text-[#64748B] hover:text-[#202B2A] dark:text-[#B3C3BD] dark:hover:text-white'
            }`}
          >
            <span className="hidden sm:inline">العربية</span>
            <span className="sm:hidden">ع</span>
          </button>
        </div>

        {/* Desktop & Tablet Controls (>=640px) */}
        <div className="hidden sm:flex items-center gap-1.5">
          <PWAInstallButton compact />

          {/* Therapist Availability Status */}
          <div className="relative shrink-0" ref={statusRef}>
            <button
              type="button"
              data-testid="therapist-status-trigger"
              onClick={() => setStatusMenuOpen((o) => !o)}
              aria-expanded={statusMenuOpen}
              aria-label={tx('Therapist availability status', 'حالة توفر الأخصائي')}
              title={getTherapistStatusHelper(liveStatus, locale)}
              className="typo-btn typo-label flex h-9 items-center gap-1.5 rounded-lg border border-[#E4EAE6] bg-white px-2.5 text-[#202B2A] hover:bg-[#F7F9F7] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4] dark:hover:bg-[#29423D]"
            >
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${currentStatusOption.dotColor}`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline whitespace-nowrap">
                {translateTherapistLiveStatus(liveStatus, locale)}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-[#64748B] dark:text-[#B3C3BD] shrink-0" />
            </button>

            {statusMenuOpen && (
              <div
                role="menu"
                className="absolute end-0 mt-1.5 w-72 rounded-xl border border-[#E4EAE6] bg-white p-1.5 shadow-[0_4px_16px_-2px_rgba(24,59,58,0.08)] dark:border-[#36504A] dark:bg-[#29423D]"
              >
                <p className="typo-label px-2.5 py-1 text-[#64748B] dark:text-[#B3C3BD]">
                  {tx('Therapist Availability Status', 'حالة توفر الأخصائي')}
                </p>
                {LIVE_STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onChangeLiveStatus(opt.value);
                      setStatusMenuOpen(false);
                    }}
                    className={`typo-btn flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors ${
                      opt.value === liveStatus
                        ? 'bg-[#E8F0E8] text-[#176B67] dark:bg-[#1D3732] dark:text-[#75C5B4]'
                        : 'text-[#202B2A] hover:bg-[#F7F9F7] dark:text-[#F2F7F4] dark:hover:bg-[#213633]'
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${opt.dotColor}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <span className="typo-label block font-semibold">
                        {translateTherapistLiveStatus(opt.value, locale)}
                      </span>
                      <span className="typo-helper block text-[#64748B] dark:text-[#B3C3BD]">
                        {getTherapistStatusHelper(opt.value, locale)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Theme Control */}
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={
              darkMode
                ? tx('Switch to light mode', 'التبديل إلى الوضع النهاري')
                : tx('Switch to dark mode', 'التبديل إلى الوضع الليلي')
            }
            className="typo-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E4EAE6] bg-white text-[#202B2A] hover:bg-[#F7F9F7] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4] dark:hover:bg-[#29423D]"
          >
            {darkMode ? (
              <Sun className="h-[18px] w-[18px] text-[#75C5B4]" />
            ) : (
              <Moon className="h-[18px] w-[18px] text-[#64748B]" />
            )}
          </button>

          {/* Notifications */}
          <div className="relative shrink-0" ref={notifRef}>
            <button
              type="button"
              onClick={() => setNotifOpen((o) => !o)}
              aria-expanded={notifOpen}
              aria-label={tx(
                `Waiting patients (${waitingAppointments.length})`,
                `المرضى في الانتظار (${waitingAppointments.length})`
              )}
              className="typo-btn relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4EAE6] bg-white text-[#202B2A] hover:bg-[#F7F9F7] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] dark:border-[#36504A] dark:bg-[#213633] dark:text-[#F2F7F4] dark:hover:bg-[#29423D]"
            >
              <Bell className="h-[18px] w-[18px] text-[#64748B] dark:text-[#B3C3BD]" />
              {waitingAppointments.length > 0 && (
                <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-[#D97706] dark:bg-[#FCD34D]" />
              )}
            </button>

            {notifOpen && (
              <div className="absolute end-0 mt-1.5 w-80 rounded-lg border border-[#E4EAE6] bg-white p-3 shadow-[0_4px_16px_-2px_rgba(24,59,58,0.08)] dark:border-[#36504A] dark:bg-[#29423D]">
                <div className="flex items-center justify-between pb-2 border-b border-[#E4EAE6] dark:border-[#36504A]">
                  <span className="typo-label font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                    {tx('Waiting & Checked-In Patients', 'المرضى بالانتظار والمسجلين للحضور')}
                  </span>
                  <span className="typo-helper font-mono-data text-[#64748B] dark:text-[#B3C3BD]">
                    {tx(
                      `${waitingAppointments.length} ready`,
                      `${waitingAppointments.length} جاهز`
                    )}
                  </span>
                </div>
                {waitingAppointments.length === 0 ? (
                  <p className="typo-helper py-4 text-center text-[#64748B] dark:text-[#B3C3BD]">
                    {tx(
                      'No patients currently waiting in reception.',
                      'لا يوجد مرضى في قائمة الانتظار حالياً.'
                    )}
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {waitingAppointments.map((appt) => {
                      const pat = patientsById[appt.patientId];
                      return (
                        <button
                          key={appt.id}
                          type="button"
                          onClick={() => {
                            if (pat) onJumpToPatient(pat.id);
                            setNotifOpen(false);
                          }}
                          className="w-full rounded-lg border border-[#FCD34D]/60 bg-[#FFFBEB] p-2.5 text-start transition-colors hover:bg-[#FEF3C7] dark:border-[#FCD34D]/30 dark:bg-[#382A13] dark:hover:bg-[#493719]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="typo-label font-semibold text-[#92400E] dark:text-[#FCD34D]">
                              {pat?.name ?? tx('Patient', 'مريض')}
                            </span>
                            <span className="typo-helper font-mono-data text-[#92400E] dark:text-[#FCD34D]">
                              {translateRoom(appt.room, locale)}
                            </span>
                          </div>
                          <p className="typo-helper mt-0.5 text-[#202B2A] dark:text-[#F2F7F4] line-clamp-1">
                            {appt.reason}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Authenticated Staff Profile & Sign Out Menu */}
          <div className="relative shrink-0 ps-1.5 border-s border-[#E4EAE6] dark:border-[#36504A]" ref={accountRef}>
            <button
              type="button"
              data-testid="authenticated-user-trigger"
              onClick={() => setAccountMenuOpen((o) => !o)}
              aria-expanded={accountMenuOpen}
              aria-label={tx('Authenticated staff account', 'حساب الموظف المسجل')}
              className="typo-btn flex h-9 items-center gap-2 rounded-lg px-1.5 hover:bg-[#F7F9F7] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168C83] dark:hover:bg-[#29423D]"
            >
              <PractitionerAvatar
                name={currentUser.displayName}
                initials={currentUser.initials}
                avatarUrl={currentUser.avatarUrl}
                size="sm"
              />
              <div className="hidden xl:block text-start leading-tight">
                <p className="typo-label font-semibold text-[#202B2A] dark:text-[#F2F7F4] whitespace-nowrap">
                  {currentUser.displayName}
                </p>
                <p className="typo-helper text-[#64748B] dark:text-[#B3C3BD] whitespace-nowrap">
                  {translateUserRole(currentUser.role, locale)}
                </p>
              </div>
              <ChevronDown className="h-3.5 w-3.5 text-[#64748B] dark:text-[#B3C3BD] shrink-0" />
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                className="absolute end-0 mt-1.5 w-64 rounded-xl border border-[#E4EAE6] bg-white p-2 shadow-[0_4px_16px_-2px_rgba(24,59,58,0.08)] space-y-1.5 dark:border-[#36504A] dark:bg-[#29423D]"
              >
                <div className="rounded-lg bg-[#F7F9F7] px-3 py-2 dark:bg-[#172927]">
                  <p className="typo-label font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                    {currentUser.displayName}
                  </p>
                  <div className="mt-0.5 flex items-center gap-1.5 typo-helper text-[#168C83] dark:text-[#75C5B4]">
                    <Shield className="h-3.5 w-3.5 shrink-0" />
                    <span>{translateUserRole(currentUser.role, locale)}</span>
                  </div>
                  <p className="mt-0.5 font-mono-data ltr-isolate typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                    @{currentUser.username}
                  </p>
                </div>

                {canAccessTechnicalMonitoring(currentUser.role) && onOpenMonitoring && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onOpenMonitoring();
                      setAccountMenuOpen(false);
                    }}
                    className="typo-btn flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start typo-label text-[#202B2A] hover:bg-[#F7F9F7] dark:text-[#F2F7F4] dark:hover:bg-[#213633]"
                  >
                    <Terminal className="h-4 w-4 text-[#168C83]" />
                    <span>{tx('Technical Monitoring Center', 'مركز المراقبة التقنية')}</span>
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  data-testid="logout-button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onLogout();
                  }}
                  className="typo-btn flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start typo-label text-[#991B1B] hover:bg-[#FEF2F2] dark:text-[#FCA5A5] dark:hover:bg-[#3B1C1D]"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>{tx('Sign Out / Switch Account', 'تسجيل الخروج / تبديل الحساب')}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Compact Overflow Menu (<640px) — keeps header single row with >=44px hit targets */}
        <div className="relative sm:hidden" ref={mobileOverflowRef}>
          <button
            type="button"
            onClick={() => setMobileOverflowOpen((o) => !o)}
            aria-expanded={mobileOverflowOpen}
            aria-label={tx('More header controls', 'المزيد من الخيارات')}
            className="typo-btn relative flex h-11 w-11 items-center justify-center rounded-lg border border-[#E4EAE6] bg-white text-[#202B2A] dark:border-[#36504A] dark:bg-[#172927] dark:text-[#F2F7F4]"
          >
            <MoreVertical className="h-5 w-5" />
            {waitingAppointments.length > 0 && (
              <span className="absolute end-2 top-2 h-2 w-2 rounded-full bg-[#D97706]" />
            )}
          </button>

          {mobileOverflowOpen && (
            <div className="absolute end-0 mt-2 w-72 rounded-xl border border-[#E4EAE6] bg-white p-2.5 shadow-xl space-y-2 dark:border-[#36504A] dark:bg-[#29423D]">
              <div className="rounded-lg bg-[#F7F9F7] px-3 py-2 dark:bg-[#172927]">
                <p className="typo-label font-semibold">{currentUser.displayName}</p>
                <p className="typo-helper text-[#168C83] dark:text-[#75C5B4]">
                  {translateUserRole(currentUser.role, locale)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  onToggleDarkMode();
                  setMobileOverflowOpen(false);
                }}
                className="flex h-11 w-full items-center justify-between rounded-lg border border-[#E4EAE6] px-3 typo-label dark:border-[#36504A]"
              >
                <span>
                  {darkMode
                    ? tx('Switch to Light Mode', 'التبديل للوضع النهاري')
                    : tx('Switch to Dark Mode', 'التبديل للوضع الليلي')}
                </span>
                {darkMode ? <Sun className="h-4 w-4 text-[#75C5B4]" /> : <Moon className="h-4 w-4" />}
              </button>

              <div className="space-y-1">
                <p className="px-1 typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                  {tx('Availability Status', 'حالة التوفر')}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {LIVE_STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChangeLiveStatus(opt.value);
                        setMobileOverflowOpen(false);
                      }}
                      className={`flex h-11 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                        opt.value === liveStatus
                          ? 'border-[#168C83] bg-[#E8F0E8] text-[#176B67] dark:bg-[#1D3732] dark:text-[#75C5B4]'
                          : 'border-[#E4EAE6] dark:border-[#36504A]'
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${opt.dotColor}`} />
                      <span className="truncate">{translateTherapistLiveStatus(opt.value, locale)}</span>
                    </button>
                  ))}
                </div>
              </div>

              {canAccessTechnicalMonitoring(currentUser.role) && onOpenMonitoring && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenMonitoring();
                    setMobileOverflowOpen(false);
                  }}
                  className="flex h-11 w-full items-center gap-2 rounded-lg border border-[#E4EAE6] px-3 typo-label dark:border-[#36504A]"
                >
                  <Terminal className="h-4 w-4 text-[#168C83]" />
                  <span>{tx('Technical Monitoring', 'المراقبة التقنية')}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="mobile-logout-button"
                onClick={() => {
                  setMobileOverflowOpen(false);
                  onLogout();
                }}
                className="flex h-11 w-full items-center gap-2 rounded-lg bg-[#FEF2F2] px-3 typo-label text-[#991B1B] dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
              >
                <LogOut className="h-4 w-4" />
                <span>{tx('Sign Out / Switch Account', 'تسجيل الخروج / تبديل الحساب')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
