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
  Receipt,
  Settings,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { AuthUser, ScreenId, UserRole } from '../types/clinic';
import {
  canAccessCashier,
  canAccessCustody,
  canAccessFinancials,
  canAccessTechnicalMonitoring,
} from '../utils/clinicLogic';
import { useI18n } from '../i18n/I18nContext';
import { translateUserRole } from '../i18n/translations';

interface SidebarProps {
  activeScreen: ScreenId;
  onSelectScreen: (screen: ScreenId) => void;
  currentRole: UserRole;
  currentUser?: AuthUser | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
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
      { id: 'settings', labelEn: 'Settings', labelAr: 'الإعدادات', icon: Settings },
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

function isNavItemAllowed(role: UserRole, id: ScreenId): boolean {
  if (id === 'cashier') return canAccessCashier(role);
  if (id === 'custody') return canAccessCustody(role);
  if (id === 'financials') return canAccessFinancials(role);
  if (id === 'monitoring') return canAccessTechnicalMonitoring(role);
  return true;
}

export function Sidebar({
  activeScreen,
  onSelectScreen,
  currentRole,
  currentUser,
  mobileOpen,
  onCloseMobile,
  waitingCount,
}: SidebarProps) {
  const { locale, tx } = useI18n();
  const [isCollapsed, setIsCollapsed] = useState(readSidebarCollapsedPreference);
  const isExpanded = mobileOpen || !isCollapsed;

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
    items: group.items.filter((item) => isNavItemAllowed(currentRole, item.id)),
  })).filter((group) => group.items.length > 0);

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#183B3A]/45 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        data-testid="clinic-sidebar"
        data-expanded={!isCollapsed ? 'true' : 'false'}
        aria-label={tx('Clinic OS Primary Navigation', 'القائمة الرئيسية لـ Clinic OS')}
        className={`fixed inset-y-0 start-0 z-50 flex flex-col overflow-hidden border-e border-[#29423D] bg-[#183B3A] text-white transition-[width,transform] duration-200 ease-out md:static md:translate-x-0 md:shrink-0 ${
          mobileOpen
            ? 'translate-x-0 w-[264px]'
            : 'max-md:hidden -translate-x-full rtl:translate-x-full md:rtl:translate-x-0'
        } ${
          isCollapsed ? 'md:w-[72px]' : 'md:w-[260px]'
        }`}
      >
        {/* Brand Block */}
        <div className={`flex h-16 shrink-0 items-center border-b border-white/10 ${isExpanded ? 'justify-between px-4' : 'flex-col justify-center px-2'}`}>
          <div className={`flex min-w-0 items-center ${isExpanded ? 'gap-3' : 'justify-center'}`}>
            <div className={`flex shrink-0 items-center justify-center rounded-lg bg-[#168C83] text-white ${isExpanded ? 'h-9 w-9' : 'h-8 w-8'}`}>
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
                  stroke="#75C5B4"
                  strokeWidth="1.5"
                />
              </svg>
            </div>
            <div className={`min-w-0 overflow-hidden transition-[opacity,width] duration-200 ${mobileOpen || !isCollapsed ? 'w-auto opacity-100' : 'w-0 opacity-0'}`}>
              <span className="block typo-section-title text-white whitespace-nowrap ltr-isolate text-start">
                Clinic OS
              </span>
              <span className="block typo-helper text-[#A8BDA8] whitespace-nowrap">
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
              className={`hidden items-center justify-center rounded-lg text-[#A8BDA8] hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#75C5B4] md:flex ${isExpanded ? 'h-10 w-10' : 'h-7 w-7'}`}
            >
              {locale === 'ar'
                ? isCollapsed ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />
                : isCollapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={tx('Close navigation menu', 'إغلاق قائمة التنقل')}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[#A8BDA8] hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#75C5B4] md:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Grouped Navigation Links */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 space-y-3">
          {visibleGroups.map((group, groupIdx) => (
            <div
              key={group.id}
              className={
                groupIdx > 0 ? 'border-t border-white/10 pt-3' : undefined
              }
            >
              <p className={`typo-label whitespace-nowrap px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#A8BDA8]/80 ${mobileOpen || !isCollapsed ? 'block' : 'hidden'}`}>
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
                      onClick={() => handleSelect(item.id)}
                      title={isCollapsed && !mobileOpen ? label : undefined}
                      aria-label={label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`typo-btn group relative flex h-11 w-full items-center rounded-lg typo-control transition-[color,background-color,padding] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#75C5B4] ${
                        isCollapsed && !mobileOpen ? 'justify-center px-0 md:px-0' : 'gap-3 px-3.5'
                      } ${
                        isActive
                          ? 'bg-white/10 text-white'
                          : 'text-[#A8BDA8] hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute start-0 top-1.5 bottom-1.5 w-[3px] rounded-e bg-[#75C5B4]"
                        />
                      )}
                      <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                        <Icon
                          className={`h-[18px] w-[18px] ${
                            isActive
                              ? 'text-[#75C5B4]'
                              : 'text-[#A8BDA8] group-hover:text-white'
                          }`}
                        />
                        {isCollapsed && !mobileOpen && item.id === 'reception' && waitingCount > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute -end-1 -top-1 h-2 w-2 rounded-full bg-[#FCD34D]"
                          />
                        )}
                      </span>
                      <span className={`min-w-0 flex-1 truncate whitespace-nowrap text-start transition-[opacity,width] duration-200 ${mobileOpen || !isCollapsed ? 'w-auto opacity-100' : 'w-0 overflow-hidden opacity-0'}`}>
                        {label}
                      </span>
                      {item.id === 'reception' && waitingCount > 0 && (
                        <span
                          className={`font-mono-data ltr-isolate typo-label shrink-0 rounded border border-[#FCD34D]/40 bg-[#382A13] px-1.5 py-0.5 font-semibold tabular-nums text-[#FCD34D] ${mobileOpen || !isCollapsed ? 'inline-flex' : 'hidden'}`}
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
        <div className={`shrink-0 border-t border-white/10 py-3 ${isExpanded ? 'px-4' : 'px-2'}`}>
          <div className={`flex min-w-0 items-center ${isExpanded ? 'gap-3' : 'justify-center'}`}>
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[11px] font-mono-data font-semibold text-[#75C5B4]"
              title={translateUserRole(currentRole, locale)}
            >
              {currentUser?.initials ??
                (currentRole === 'owner'
                  ? 'AD'
                  : currentRole === 'receptionist'
                    ? 'RC'
                    : 'PT')}
            </span>
            <div className={`min-w-0 overflow-hidden transition-[opacity,width] duration-200 ${mobileOpen || !isCollapsed ? 'w-auto opacity-100' : 'w-0 opacity-0'}`}>
              <p className="typo-label text-white whitespace-nowrap truncate">
                {currentUser?.displayName ?? translateUserRole(currentRole, locale)}
              </p>
              <p className="typo-helper text-[#A8BDA8] whitespace-nowrap truncate">
                {translateUserRole(currentRole, locale)}
              </p>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
