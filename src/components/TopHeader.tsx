import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  MoreVertical,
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
  TechnicalIssue,
  TherapistStatus,
} from '../types/clinic';
import { PractitionerAvatar } from './PractitionerAvatar';
import { PhysioSyncGlyph } from './ui/PhysioLoaders';
import { PWAInstallButton } from './PWAInstallButton';
import { useI18n } from '../i18n/I18nContext';
import {
  canAccessTechnicalMonitoring,
} from '../utils/clinicLogic';
import { computeMonitoringHeaderSummary } from '../utils/monitoringBadge';
import { isListNavigationKey, moveListIndex } from '../utils/listNavigation';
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
  technicalIssues?: TechnicalIssue[];
  demoMode?: boolean;
}

const LIVE_STATUS_OPTIONS: Array<{
  value: TherapistStatus;
  dotColor: string;
}> = [
  { value: 'available', dotColor: 'bg-primary' },
  { value: 'in-session', dotColor: 'bg-info' },
  { value: 'home-visit', dotColor: 'bg-warning' },
  { value: 'off-duty', dotColor: 'bg-ink-muted' },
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
  technicalIssues = [],
  demoMode = false,
}: TopHeaderProps) {
  const { locale, setLocale, tx } = useI18n();
  const monitoringSummary = computeMonitoringHeaderSummary(
    currentUser.role,
    technicalIssues
  );
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileOverflowOpen, setMobileOverflowOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeQuickIndex, setActiveQuickIndex] = useState(-1);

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

  useEffect(() => {
    setActiveQuickIndex(-1);
  }, [searchQuery, quickMatches.length]);

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (searchQuery) onChangeSearch('');
      setActiveQuickIndex(-1);
      setSearchFocused(false);
      return;
    }

    if (event.key === 'Enter' && activeQuickIndex >= 0) {
      const match = quickMatches[activeQuickIndex];
      if (match) {
        event.preventDefault();
        onJumpToPatient(match.id);
        setSearchFocused(false);
      }
      return;
    }

    if (!isListNavigationKey(event.key)) return;
    const nextIndex = moveListIndex(activeQuickIndex, quickMatches.length, event.key);
    setActiveQuickIndex(nextIndex);
    if (nextIndex >= 0) event.preventDefault();
  };

  return (
    <header
      data-testid="clinic-top-header"
      className="glass-header sticky top-0 z-30 flex h-[var(--header-height)] items-center justify-between gap-2 sm:gap-3 border-b border-line px-2.5 sm:px-4 lg:px-5"
    >
      {/* Start: Mobile Drawer Trigger + Brand Compact + Global Patient Search */}
      <div className="flex flex-1 items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label={tx('Open navigation menu', 'فتح قائمة التنقل')}
          className="header-glass-control typo-btn flex h-11 w-11 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border border-line text-ink hover:bg-canvas md:hidden dark:border-line dark:text-ink dark:hover:bg-surface-elevated"
        >
          <Menu className="h-[18px] w-[18px]" />
        </button>

        <span className="typo-control font-semibold text-ink dark:text-accent-text truncate md:hidden">
          Clinic OS
        </span>

        <div className="relative hidden md:block w-full max-w-[380px]">
          <label htmlFor="global-clinic-search" className="sr-only">
            {tx('Search patients, IDs, or diagnoses', 'ابحث عن المرضى أو أرقام الملفات أو التشخيص')}
          </label>
          <Search className="pointer-events-none absolute start-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-ink-muted dark:text-ink-muted" />
          <input
            ref={searchInputRef}
            id="global-clinic-search"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={searchFocused && quickMatches.length > 0}
            aria-controls="global-clinic-search-results"
            aria-activedescendant={
              activeQuickIndex >= 0
                ? `global-clinic-search-option-${activeQuickIndex}`
                : undefined
            }
            autoComplete="off"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
            onChange={(e) => onChangeSearch(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={tx(
              'Search patient, ID, or diagnosis...',
              'ابحث عن مريض، رقم ملف، أو تشخيص...'
            )}
            className="header-glass-control typo-control h-9 w-full rounded-control border border-line bg-surface ps-9 pe-14 text-ink placeholder:text-ink-muted transition-shadow focus:border-primary focus:outline-none focus:shadow-focus dark:focus:border-accent-text"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onChangeSearch('')}
              aria-label={tx('Clear search', 'مسح البحث')}
              className="absolute end-2.5 top-1/2 z-10 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink dark:text-ink-muted dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <kbd className="typo-label pointer-events-none absolute end-2.5 top-1/2 z-10 -translate-y-1/2 rounded border border-line bg-canvas px-1.5 py-0.5 font-mono-data text-ink-muted dark:border-line dark:bg-surface dark:text-ink-muted">
              <span className="ltr-isolate">⌘K</span>
            </kbd>
          )}

          {searchFocused && quickMatches.length > 0 && (
            <div
              id="global-clinic-search-results"
              role="listbox"
              aria-label={tx('Patient search results', 'نتائج البحث عن المرضى')}
              className="header-glass-popover glass-panel-strong absolute start-0 end-0 mt-1.5 rounded-lg border border-line bg-white p-1.5 shadow-card dark:border-line dark:bg-surface-elevated"
            >
              <p className="typo-label px-2.5 py-1 text-ink-muted dark:text-ink-muted">
                {tx('Open Patient EMR', 'فتح السجل الطبي للمريض')}
                <span className="ms-2 font-mono-data text-ink-faint">
                  ↑↓ {tx('to navigate', 'للتنقل')}
                </span>
              </p>
              {quickMatches.map((match, index) => (
                <button
                  key={match.id}
                  id={`global-clinic-search-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={activeQuickIndex === index}
                  onMouseEnter={() => setActiveQuickIndex(index)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onJumpToPatient(match.id);
                    setActiveQuickIndex(-1);
                    setSearchFocused(false);
                  }}
                  className={`header-glass-row flex w-full items-center justify-between rounded-md px-2.5 py-2 text-start ${
                    activeQuickIndex === index
                      ? 'bg-success-bg dark:bg-success-bg'
                      : 'hover:bg-canvas dark:hover:bg-surface'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="typo-control text-ink dark:text-ink">
                      {match.name}
                    </span>
                    <span className="typo-helper ms-2 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                      {match.patientCode}
                    </span>
                  </div>
                  <span className="typo-helper ms-2 truncate max-w-[160px] text-primary dark:text-accent-text">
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
        {demoMode && (
          <span
            data-testid="demo-mode-indicator"
            title={tx(
              'Isolated Demo Environment — sample data only; live clinic records are separate.',
              'بيئة عرض تجريبي معزولة — بيانات تجريبية فقط ومنفصلة عن بيانات العيادة الحقيقية.'
            )}
            className="typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-warning-line bg-warning-bg px-2.5 font-semibold text-warning whitespace-nowrap shrink-0 dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning"
          >
            <span
              className="h-1.5 w-1.5 rounded-full bg-warning shrink-0"
              aria-hidden="true"
            />
            <span>{tx('DEMO', 'تجريبي')}</span>
          </span>
        )}

        {/* Sync / Connectivity Indicator */}
        <button
          type="button"
          onClick={onOpenSyncDrawer}
          data-testid="connectivity-indicator"
          aria-label={tx('Offline and synchronization status', 'حالة الاتصال والمزامنة')}
          className={`typo-btn typo-label flex h-11 w-11 sm:h-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg border sm:px-2.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            connectivityStatus === 'sync-error'
              ? 'border-danger-line bg-danger-bg text-danger dark:border-danger-line/40 dark:bg-danger-bg dark:text-danger'
              : connectivityStatus === 'offline'
                ? 'border-line-strong bg-canvas text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted'
                : connectivityStatus === 'pending-sync'
                  ? 'border-warning-line bg-warning-bg text-warning dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning'
                  : 'border-line-strong bg-success-bg text-accent-text dark:border-line dark:bg-success-bg dark:text-accent-text'
          }`}
        >
          {connectivityStatus === 'online' && <Wifi className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />}
          {connectivityStatus === 'offline' && <WifiOff className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />}
          {connectivityStatus === 'pending-sync' && (
            <PhysioSyncGlyph active className="shrink-0" />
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
          className="header-glass-tray flex h-11 sm:h-9 items-center rounded-lg border border-line bg-canvas p-0.5 shrink-0 dark:border-line dark:bg-canvas"
        >
          <button
            type="button"
            onClick={() => setLocale('en')}
            aria-pressed={locale === 'en'}
            data-active={locale === 'en' ? 'true' : undefined}
            className={`header-glass-segment typo-btn typo-label inline-flex h-9 sm:h-7 min-w-[38px] sm:min-w-[66px] items-center justify-center rounded-md px-2 whitespace-nowrap transition-colors ${
              locale === 'en'
                ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated dark:text-accent-text'
                : 'text-ink-muted hover:text-ink dark:text-ink-muted dark:hover:text-white'
            }`}
          >
            <span className="hidden sm:inline">English</span>
            <span className="sm:hidden">EN</span>
          </button>
          <button
            type="button"
            onClick={() => setLocale('ar')}
            aria-pressed={locale === 'ar'}
            data-active={locale === 'ar' ? 'true' : undefined}
            className={`header-glass-segment typo-btn typo-label inline-flex h-9 sm:h-7 min-w-[38px] sm:min-w-[66px] items-center justify-center rounded-md px-2 whitespace-nowrap transition-colors ${
              locale === 'ar'
                ? 'bg-white text-accent-text shadow-xs dark:bg-surface-elevated dark:text-accent-text'
                : 'text-ink-muted hover:text-ink dark:text-ink-muted dark:hover:text-white'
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
              className="header-glass-control typo-btn typo-label flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-ink hover:bg-canvas transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-line dark:bg-surface dark:text-ink dark:hover:bg-surface-elevated"
            >
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${currentStatusOption.dotColor}`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline whitespace-nowrap">
                {translateTherapistLiveStatus(liveStatus, locale)}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-ink-muted dark:text-ink-muted shrink-0" />
            </button>

            {statusMenuOpen && (
              <div
                role="menu"
                className="header-glass-popover absolute end-0 mt-1.5 w-72 rounded-xl border border-line bg-white p-1.5 shadow-card dark:border-line dark:bg-surface-elevated"
              >
                <p className="typo-label px-2.5 py-1 text-ink-muted dark:text-ink-muted">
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
                    data-active={opt.value === liveStatus ? 'true' : undefined}
                    className={`header-glass-row typo-btn flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors ${
                      opt.value === liveStatus
                        ? 'bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text'
                        : 'text-ink hover:bg-canvas dark:text-ink dark:hover:bg-surface'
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
                      <span className="typo-helper block text-ink-muted dark:text-ink-muted">
                        {getTherapistStatusHelper(opt.value, locale)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Technical Monitoring Icon & Severity Badge (owner / admin / it_support ONLY) */}
          {monitoringSummary.visible && onOpenMonitoring && (
            <button
              type="button"
              data-testid="header-monitoring-button"
              onClick={onOpenMonitoring}
              title={
                monitoringSummary.openCount > 0
                  ? tx(
                      `Technical Monitoring — ${monitoringSummary.openCount} open issue(s), highest severity: ${monitoringSummary.highestSeverity}`,
                      `المراقبة التقنية — ${monitoringSummary.openCount} مشكلة مفتوحة، أعلى خطورة: ${monitoringSummary.highestSeverity}`
                    )
                  : tx(
                      'Technical Monitoring — All systems healthy',
                      'المراقبة التقنية — جميع الأنظمة تعمل بشكل سليم'
                    )
              }
              aria-label={
                monitoringSummary.openCount > 0
                  ? tx(
                      `Technical Monitoring (${monitoringSummary.openCount} open issues)`,
                      `المراقبة التقنية (${monitoringSummary.openCount} مشكلات مفتوحة)`
                    )
                  : tx('Technical Monitoring', 'المراقبة التقنية')
              }
              className={`header-glass-control typo-btn relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                monitoringSummary.tone === 'critical' || monitoringSummary.tone === 'high'
                  ? 'border-danger-line bg-danger-bg text-danger hover:opacity-90'
                  : monitoringSummary.tone === 'medium'
                    ? 'border-warning-line bg-warning-bg text-warning hover:opacity-90'
                    : 'border-line bg-white text-ink-muted hover:bg-canvas hover:text-ink dark:border-line dark:bg-surface dark:text-ink-muted dark:hover:bg-surface-elevated'
              }`}
            >
              <Terminal className="h-[17px] w-[17px]" />
              {monitoringSummary.openCount > 0 && (
                <span
                  data-testid="header-monitoring-badge"
                  data-severity={monitoringSummary.highestSeverity ?? 'Low'}
                  className={`absolute -end-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none tabular-nums shadow-xs ${
                    monitoringSummary.tone === 'critical' || monitoringSummary.tone === 'high'
                      ? 'bg-danger text-white dark:text-[#0A1422]'
                      : monitoringSummary.tone === 'medium'
                        ? 'bg-warning text-white dark:text-[#0A1422]'
                        : 'bg-primary text-white dark:text-[#0A1422]'
                  }`}
                >
                  {monitoringSummary.openCount > 99 ? '99+' : monitoringSummary.openCount}
                </span>
              )}
            </button>
          )}

          {/* Theme Control */}
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={
              darkMode
                ? tx('Switch to light mode', 'التبديل إلى الوضع النهاري')
                : tx('Switch to dark mode', 'التبديل إلى الوضع الليلي')
            }
            className="header-glass-control typo-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink hover:bg-canvas transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-line dark:bg-surface dark:text-ink dark:hover:bg-surface-elevated"
          >
            {darkMode ? (
              <Sun className="h-[18px] w-[18px] text-accent-text" />
            ) : (
              <Moon className="h-[18px] w-[18px] text-ink-muted" />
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
              className="header-glass-control typo-btn relative flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-white text-ink hover:bg-canvas transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-line dark:bg-surface dark:text-ink dark:hover:bg-surface-elevated"
            >
              <Bell className="h-[18px] w-[18px] text-ink-muted dark:text-ink-muted" />
              {waitingAppointments.length > 0 && (
                <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-warning dark:bg-warning" />
              )}
            </button>

            {notifOpen && (
              <div className="header-glass-popover absolute end-0 mt-1.5 w-80 rounded-lg border border-line bg-white p-3 shadow-card dark:border-line dark:bg-surface-elevated">
                <div className="flex items-center justify-between pb-2 border-b border-line dark:border-line">
                  <span className="typo-label font-semibold text-ink dark:text-ink">
                    {tx('Waiting & Checked-In Patients', 'المرضى بالانتظار والمسجلين للحضور')}
                  </span>
                  <span className="typo-helper font-mono-data text-ink-muted dark:text-ink-muted">
                    {tx(
                      `${waitingAppointments.length} ready`,
                      `${waitingAppointments.length} جاهز`
                    )}
                  </span>
                </div>
                {waitingAppointments.length === 0 ? (
                  <p className="typo-helper py-4 text-center text-ink-muted dark:text-ink-muted">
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
                          className="w-full rounded-lg border border-warning-line/60 bg-warning-bg p-2.5 text-start transition-colors hover:bg-warning-bg dark:border-warning-line/30 dark:bg-warning-bg dark:hover:bg-warning-bg"
                        >
                          <div className="flex items-center justify-between">
                            <span className="typo-label font-semibold text-warning dark:text-warning">
                              {pat?.name ?? tx('Patient', 'مريض')}
                            </span>
                            <span className="typo-helper font-mono-data text-warning dark:text-warning">
                              {translateRoom(appt.room, locale)}
                            </span>
                          </div>
                          <p className="typo-helper mt-0.5 text-ink dark:text-ink line-clamp-1">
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
          <div className="relative shrink-0 ps-1.5 border-s border-line dark:border-line" ref={accountRef}>
            <button
              type="button"
              data-testid="authenticated-user-trigger"
              onClick={() => setAccountMenuOpen((o) => !o)}
              aria-expanded={accountMenuOpen}
              aria-label={tx('Authenticated staff account', 'حساب الموظف المسجل')}
              className="header-glass-control typo-btn flex h-9 items-center gap-2 rounded-lg px-1.5 hover:bg-canvas transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:hover:bg-surface-elevated"
            >
              <PractitionerAvatar
                name={currentUser.displayName}
                initials={currentUser.initials}
                avatarUrl={currentUser.avatarUrl}
                size="sm"
              />
              <div className="hidden xl:block text-start leading-tight">
                <p className="typo-label font-semibold text-ink dark:text-ink whitespace-nowrap">
                  {currentUser.displayName}
                </p>
                <p className="typo-helper text-ink-muted dark:text-ink-muted whitespace-nowrap">
                  {translateUserRole(currentUser.role, locale)}
                </p>
              </div>
              <ChevronDown className="h-3.5 w-3.5 text-ink-muted dark:text-ink-muted shrink-0" />
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                className="header-glass-popover absolute end-0 mt-1.5 w-64 rounded-xl border border-line bg-white p-2 shadow-card space-y-1.5 dark:border-line dark:bg-surface-elevated"
              >
                <div className="header-glass-inset rounded-lg bg-canvas px-3 py-2 dark:bg-canvas">
                  <p className="typo-label font-semibold text-ink dark:text-ink">
                    {currentUser.displayName}
                  </p>
                  <div className="mt-0.5 flex items-center gap-1.5 typo-helper text-primary dark:text-accent-text">
                    <Shield className="h-3.5 w-3.5 shrink-0" />
                    <span>{translateUserRole(currentUser.role, locale)}</span>
                  </div>
                  <p className="mt-0.5 font-mono-data ltr-isolate typo-helper text-ink-muted dark:text-ink-muted">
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
                    className="header-glass-row typo-btn flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start typo-label text-ink hover:bg-canvas dark:text-ink dark:hover:bg-surface"
                  >
                    <Terminal className="h-4 w-4 text-primary" />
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
                  className="typo-btn flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start typo-label text-danger hover:bg-danger-bg dark:text-danger dark:hover:bg-danger-bg"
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
            className="header-glass-control typo-btn relative flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-white text-ink dark:border-line dark:bg-canvas dark:text-ink"
          >
            <MoreVertical className="h-5 w-5" />
            {(waitingAppointments.length > 0 ||
              (monitoringSummary.visible && monitoringSummary.openCount > 0)) && (
              <span
                className={`absolute end-2 top-2 h-2 w-2 rounded-full ${
                  monitoringSummary.tone === 'critical' || monitoringSummary.tone === 'high'
                    ? 'bg-danger'
                    : 'bg-warning'
                }`}
              />
            )}
          </button>

          {mobileOverflowOpen && (
            <div className="header-glass-popover absolute end-0 mt-2 w-72 rounded-xl border border-line bg-white p-2.5 shadow-xl space-y-2 dark:border-line dark:bg-surface-elevated">
              <div className="header-glass-inset rounded-lg bg-canvas px-3 py-2 dark:bg-canvas">
                <p className="typo-label font-semibold">{currentUser.displayName}</p>
                <p className="typo-helper text-primary dark:text-accent-text">
                  {translateUserRole(currentUser.role, locale)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  onToggleDarkMode();
                  setMobileOverflowOpen(false);
                }}
                className="header-glass-row flex h-11 w-full items-center justify-between rounded-lg border border-line px-3 typo-label dark:border-line"
              >
                <span>
                  {darkMode
                    ? tx('Switch to Light Mode', 'التبديل للوضع النهاري')
                    : tx('Switch to Dark Mode', 'التبديل للوضع الليلي')}
                </span>
                {darkMode ? <Sun className="h-4 w-4 text-accent-text" /> : <Moon className="h-4 w-4" />}
              </button>

              <div className="space-y-1">
                <p className="px-1 typo-helper text-ink-muted dark:text-ink-muted">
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
                      data-active={opt.value === liveStatus ? 'true' : undefined}
                      className={`header-glass-row flex h-11 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                        opt.value === liveStatus
                          ? 'border-primary bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text'
                          : 'border-line dark:border-line'
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${opt.dotColor}`} />
                      <span className="truncate">{translateTherapistLiveStatus(opt.value, locale)}</span>
                    </button>
                  ))}
                </div>
              </div>

              {monitoringSummary.visible && onOpenMonitoring && (
                <button
                  type="button"
                  data-testid="mobile-header-monitoring-button"
                  onClick={() => {
                    onOpenMonitoring();
                    setMobileOverflowOpen(false);
                  }}
                  className="header-glass-row flex h-11 w-full items-center justify-between rounded-lg border border-line px-3 typo-label dark:border-line"
                >
                  <span className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-primary" />
                    <span>{tx('Technical Monitoring', 'المراقبة التقنية')}</span>
                  </span>
                  {monitoringSummary.openCount > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                        monitoringSummary.tone === 'critical' || monitoringSummary.tone === 'high'
                          ? 'bg-danger-bg text-danger'
                          : monitoringSummary.tone === 'medium'
                            ? 'bg-warning-bg text-warning'
                            : 'bg-primary-soft text-primary'
                      }`}
                    >
                      {monitoringSummary.openCount}
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                data-testid="mobile-logout-button"
                onClick={() => {
                  setMobileOverflowOpen(false);
                  onLogout();
                }}
                className="flex h-11 w-full items-center gap-2 rounded-lg bg-danger-bg px-3 typo-label text-danger dark:bg-danger-bg dark:text-danger"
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
