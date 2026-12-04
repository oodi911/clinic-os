import { useEffect, useState } from 'react';
import {
  Activity,
  Banknote,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Receipt,
  ScrollText,
  Settings,
  Stethoscope,
  Terminal,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { AuthUser, ScreenId, UserRole } from '../types/clinic';
import {
  canAccessScreen,
  canManageUsers,
} from '../utils/clinicLogic';
import { hasPermission } from '../utils/permissions';
import { useI18n } from '../i18n/I18nContext';
import { translateUserRole } from '../i18n/translations';

interface SidebarProps {
  activeScreen: ScreenId;
  onSelectScreen: (screen: ScreenId) => void;
  currentRole: UserRole;
  currentUser?: AuthUser | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout?: () => void;
  waitingCount: number;
}

interface NavItemDef {
  id: ScreenId;
  labelEn: string;
  labelAr: string;
  icon: typeof ClipboardList;
}

interface NavGroupDef {
  id: string;
  titleEn: string;
  titleAr: string;
  items: NavItemDef[];
}

const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'overview',
    titleEn: 'Home',
    titleAr: 'الرئيسية',
    items: [
      { id: 'overview', labelEn: 'Overview', labelAr: 'نظرة عامة', icon: LayoutDashboard },
    ],
  },
  {
    id: 'operations',
    titleEn: 'Operations',
    titleAr: 'العمليات',
    items: [
      { id: 'reception', labelEn: 'Reception', labelAr: 'لوحة الاستقبال', icon: ClipboardList },
      { id: 'appointments', labelEn: 'Appointments', labelAr: 'إدارة المواعيد', icon: CalendarDays },
    ],
  },
  {
    id: 'patient-care',
    titleEn: 'Patient Care',
    titleAr: 'رعاية المرضى',
    items: [
      { id: 'patients', labelEn: 'Patients & EMR', labelAr: 'المرضى والسجل الطبي', icon: Users },
      { id: 'doctor-workspace', labelEn: 'Doctor Workspace', labelAr: 'مساحة عمل الطبيب', icon: Stethoscope },
      { id: 'sessions', labelEn: 'Treatment Sessions', labelAr: 'جلسات العلاج', icon: Activity },
    ],
  },
  {
    id: 'financial-management',
    titleEn: 'Financial Management',
    titleAr: 'الإدارة المالية',
    items: [
      { id: 'cashier', labelEn: 'Cashier', labelAr: 'الكاشير', icon: CreditCard },
      { id: 'custody', labelEn: 'Cash Custody', labelAr: 'العهدة النقدية', icon: Banknote },
      { id: 'financials', labelEn: 'Financials & Reports', labelAr: 'المالية والتقارير', icon: Receipt },
    ],
  },
  {
    id: 'administration',
    titleEn: 'Administration',
    titleAr: 'الإدارة',
    items: [
      { id: 'users', labelEn: 'Staff & Roles', labelAr: 'الموظفون والصلاحيات', icon: UserCog },
      { id: 'settings', labelEn: 'Settings', labelAr: 'الإعدادات', icon: Settings },
      { id: 'audit', labelEn: 'Audit Log', labelAr: 'سجل التدقيق', icon: ScrollText },
      { id: 'monitoring', labelEn: 'Technical Monitoring', labelAr: 'المراقبة التقنية', icon: Terminal },
    ],
  },
];

const SIDEBAR_PREFERENCE_KEY = 'clinic-os-sidebar-collapsed';

function readSidebarCollapsedPreference(): boolean {
  try {
    const saved = window.localStorage.getItem(SIDEBAR_PREFERENCE_KEY);
    if (saved !== null) return saved === 'true';
    return window.matchMedia('(min-width: 768px) and (max-width: 1023px)').matches;
  } catch {
    return false;
  }
}

function isNavItemAllowed(
  role: UserRole,
  user: AuthUser | null | undefined,
  id: ScreenId
): boolean {
  if (id === 'users') {
    // Owner always; other roles only with an explicit staff-view or
    // permission-management grant. Role defaults never imply this screen.
    return (
      canManageUsers(role) ||
      hasPermission(role, user?.permissions ?? null, 'staff', 'view') ||
      hasPermission(role, user?.permissions ?? null, 'rolesPermissions', 'manage')
    );
  }
  return canAccessScreen(role, id);
}

export function Sidebar({
  activeScreen,
  onSelectScreen,
  currentRole,
  currentUser,
  mobileOpen,
  onCloseMobile,
  onLogout,
  waitingCount,
}: SidebarProps) {
  const { locale, tx } = useI18n();
  const [isCollapsed, setIsCollapsed] = useState(readSidebarCollapsedPreference);
  // Hover/focus expansion is ephemeral; manual collapse stays persisted.
  const [isHoverExpanded, setIsHoverExpanded] = useState(false);
  const isRail = isCollapsed && !mobileOpen && !isHoverExpanded;
  const isExpanded = !isRail;

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_PREFERENCE_KEY, String(isCollapsed));
    } catch {
      // Sidebar state remains usable when storage is unavailable.
    }
  }, [isCollapsed]);

  const handleSelect = (screen: ScreenId) => {
    onSelectScreen(screen);
    onCloseMobile();
  };

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => isNavItemAllowed(currentRole, currentUser, item.id)),
  })).filter((group) => group.items.length > 0);

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-scrim/40 backdrop-blur-[2px] lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        data-testid="clinic-sidebar"
        data-expanded={isExpanded ? 'true' : 'false'}
        aria-label={tx('Clinic OS Primary Navigation', 'القائمة الرئيسية لـ Clinic OS')}
        onMouseEnter={() => {
          if (isCollapsed && !mobileOpen) setIsHoverExpanded(true);
        }}
        onMouseLeave={() => setIsHoverExpanded(false)}
        onFocusCapture={() => {
          if (isCollapsed && !mobileOpen) setIsHoverExpanded(true);
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setIsHoverExpanded(false);
          }
        }}
        className={`glass-sidebar fixed inset-y-0 start-0 z-50 flex h-screen flex-col overflow-hidden border-e border-sidebar-line bg-sidebar text-deep-text transition-[width,transform] duration-200 ease-out md:static md:h-full md:translate-x-0 md:shrink-0 ${
          mobileOpen
            ? 'translate-x-0 w-[var(--sidebar-width-mobile)]'
            : 'max-md:hidden -translate-x-full rtl:translate-x-full md:rtl:translate-x-0'
        } ${
          isRail ? 'md:w-[var(--sidebar-width-rail)]' : 'md:w-[var(--sidebar-width-expanded)]'
        }`}
      >
        {/* Brand Block */}
        <div className={`nav-glass-panel sidebar-brand flex h-[var(--header-height)] shrink-0 items-center border-b border-sidebar-line ${isExpanded ? 'justify-between px-4' : 'flex-col justify-center px-2'}`}>
          <div className={`flex min-w-0 items-center ${isExpanded ? 'gap-3' : 'justify-center'}`}>
            <div className={`sidebar-brand-mark flex shrink-0 items-center justify-center rounded-control bg-clinical-teal text-white shadow-card ${isExpanded ? 'h-9 w-9' : 'h-8 w-8'}`}>
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M7 12h2.5l2-5 3 10 2-5H19"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx="12"
                  cy="12"
                  r="9"
                  stroke="currentColor"
                  strokeOpacity="0.55"
                  strokeWidth="1.5"
                />
              </svg>
            </div>
            <div className={`min-w-0 overflow-hidden transition-[opacity,width] duration-200 ${isExpanded ? 'w-auto opacity-100' : 'w-0 opacity-0'}`}>
              <span className="block typo-section-title text-deep-text whitespace-nowrap ltr-isolate text-start">
                Clinic OS
              </span>
              <span className="block typo-helper text-sidebar-muted whitespace-nowrap">
                {tx('Physiotherapy & Rehab', 'العلاج الطبيعي وإعادة التأهيل')}
              </span>
            </div>
          </div>

          <div className={`flex shrink-0 items-center ${isExpanded ? '' : 'justify-center'}`}>
            <button
              type="button"
              onClick={() => setIsCollapsed((collapsed) => !collapsed)}
              aria-label={isCollapsed ? tx('Expand navigation', 'توسيع القائمة') : tx('Collapse navigation', 'طي القائمة')}
              aria-expanded={!isCollapsed}
              title={isCollapsed ? tx('Expand navigation', 'توسيع القائمة') : tx('Collapse navigation', 'طي القائمة')}
              className={`nav-glass-item hidden items-center justify-center rounded-control text-sidebar-muted hover:bg-soft-sage hover:text-deep-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-teal/35 md:flex ${isExpanded ? 'h-9 w-9' : 'h-7 w-7'}`}
            >
              {locale === 'ar'
                ? isCollapsed ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />
                : isCollapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={tx('Close navigation menu', 'إغلاق قائمة التنقل')}
              className="nav-glass-item flex h-11 w-11 items-center justify-center rounded-control text-sidebar-muted hover:bg-soft-sage hover:text-deep-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-teal/35 md:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Grouped Navigation Links */}
        <nav className="sidebar-nav min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-3 py-4">
          {visibleGroups.map((group, groupIdx) => (
            <div
              key={group.id}
              className={
                groupIdx > 0
                  ? 'sidebar-group border-t border-sidebar-line pt-3'
                  : 'sidebar-group'
              }
            >
              <p className={`sidebar-group-label typo-label whitespace-nowrap px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-sidebar-muted ${isExpanded ? 'block' : 'hidden'}`}>
                {tx(group.titleEn, group.titleAr)}
              </p>

              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeScreen === item.id;
                  const label = tx(item.labelEn, item.labelAr);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`nav-item-${item.id}`}
                      data-active={isActive ? 'true' : undefined}
                      data-rail={isRail ? 'true' : undefined}
                      onClick={() => handleSelect(item.id)}
                      title={isRail ? label : undefined}
                      aria-label={label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`nav-glass-item typo-btn group relative flex h-11 w-full items-center rounded-control typo-control transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clinical-teal/35 ${
                        isRail ? 'justify-center px-0 md:px-0' : 'gap-3 px-3'
                      } ${
                        isActive
                          ? 'bg-sidebar-active text-sidebar-active-ink shadow-card'
                          : 'text-deep-text hover:bg-soft-sage/80 hover:text-deep-teal'
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="sidebar-active-rail absolute inset-y-1.5 start-0 w-[3px] rounded-e"
                        />
                      )}
                      <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                        <Icon
                          className={`h-[18px] w-[18px] ${
                            isActive
                              ? 'text-brand-gold'
                              : 'text-sidebar-muted group-hover:text-brand-gold'
                          }`}
                        />
                        {isRail && item.id === 'reception' && waitingCount > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute -end-1 -top-1 h-2 w-2 rounded-full border border-soft-surface bg-clinical-teal"
                          />
                        )}
                      </span>
                      <span className={`min-w-0 flex-1 truncate whitespace-nowrap text-start transition-[opacity,width] duration-200 ${isExpanded ? 'w-auto opacity-100' : 'w-0 overflow-hidden opacity-0'}`}>
                        {label}
                      </span>
                      {item.id === 'reception' && waitingCount > 0 && (
                        <span
                          className={`sidebar-wait-badge nav-glass-panel font-mono-data ltr-isolate typo-label shrink-0 rounded-full border border-clinical-teal/25 bg-soft-sage px-2 py-0.5 font-semibold text-deep-teal ${isExpanded ? 'inline-flex' : 'hidden'}`}
                        >
                          {waitingCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Active Authenticated Staff Summary */}
        <div className={`nav-glass-panel sidebar-profile shrink-0 border-t border-sidebar-line py-3 ${isExpanded ? 'px-4' : 'px-2'}`}>
          <div className={`flex min-w-0 items-center ${isExpanded ? 'gap-3' : 'justify-center'}`}>
            <span
              className="sidebar-avatar flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-mono-data font-semibold text-deep-teal"
              title={translateUserRole(currentRole, locale)}
            >
              {currentUser?.initials ??
                (
                  {
                    owner: 'AD',
                    admin: 'AD',
                    receptionist: 'RC',
                    therapist: 'PT',
                    hr: 'HR',
                    it_support: 'IT',
                    doctor: 'DR',
                    doctor_assistant: 'DA',
                    accountant: 'AC',
                  } as Record<UserRole, string>
                )[currentRole]}
            </span>
            <div className={`min-w-0 overflow-hidden transition-[opacity,width] duration-200 ${isExpanded ? 'w-auto opacity-100' : 'w-0 opacity-0'}`}>
              <p className="typo-label text-deep-text whitespace-nowrap truncate">
                {currentUser?.displayName ?? translateUserRole(currentRole, locale)}
              </p>
              <p className="typo-helper text-sidebar-muted whitespace-nowrap truncate">
                {translateUserRole(currentRole, locale)}
              </p>
            </div>
          </div>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              aria-label={tx('Logout', 'تسجيل الخروج')}
              title={tx('Logout', 'تسجيل الخروج')}
              className={`nav-glass-item mt-2 flex h-9 shrink-0 items-center rounded-control text-sidebar-muted hover:bg-soft-sage/80 hover:text-brand-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${
                isExpanded ? 'w-full justify-start gap-2 px-3' : 'w-9 justify-center px-0'
              }`}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              {isExpanded && <span className="text-sm font-medium">{tx('Logout', 'تسجيل الخروج')}</span>}
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
