import { useState } from 'react';
import {
  Activity,
  Banknote,
  CalendarDays,
  ClipboardList,
  CreditCard,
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
  const [desktopHovered, setDesktopHovered] = useState(false);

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
          className="fixed inset-0 z-40 bg-[#081321]/65 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        data-testid="clinic-sidebar"
        data-expanded={desktopHovered ? 'true' : 'false'}
        onMouseEnter={() => setDesktopHovered(true)}
        onMouseMove={() => {
          if (!desktopHovered) setDesktopHovered(true);
        }}
        onMouseLeave={() => setDesktopHovered(false)}
        aria-label={tx('Clinic OS Primary Navigation', 'القائمة الرئيسية لـ Clinic OS')}
        className={`group/sidebar fixed inset-y-0 start-0 z-50 flex flex-col bg-[linear-gradient(180deg,#14243B_0%,#0E1B2E_52%,#101D31_100%)] text-white shadow-[inset_-1px_0_0_rgba(255,255,255,0.08),8px_0_28px_rgba(10,20,38,0.12)] transition-[width,transform] duration-200 ease-out lg:static lg:translate-x-0 ${
          mobileOpen
            ? 'translate-x-0 w-[264px]'
            : 'max-lg:hidden -translate-x-full rtl:translate-x-full lg:rtl:translate-x-0'
        } ${
          desktopHovered ? 'lg:w-[260px]' : 'lg:w-[72px]'
        } lg:hover:w-[260px] shrink-0 border-e border-white/10 overflow-hidden`}
      >
        {/* Brand Block */}
        <div className="flex h-16 items-center justify-between px-4 border-b border-white/10 bg-white/[0.025] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#294F7F] to-[#193455] text-[#F7F4EC] shadow-[0_5px_16px_rgba(4,12,27,0.28)] ring-1 ring-white/15">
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
            <div
              className={`min-w-0 transition-opacity duration-150 ${
                mobileOpen
                  ? 'opacity-100'
                  : desktopHovered
                    ? 'lg:opacity-100'
                    : 'lg:opacity-0 lg:w-0 lg:overflow-hidden lg:group-hover/sidebar:opacity-100 lg:group-hover/sidebar:w-auto'
              }`}
            >
              <span className="block typo-section-title text-white whitespace-nowrap ltr-isolate text-start">
                Clinic OS
              </span>
              <span className="block typo-helper text-[#B8C4D5] whitespace-nowrap">
                {tx('Physiotherapy & Rehab', 'العلاج الطبيعي وإعادة التأهيل')}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={tx('Close navigation menu', 'إغلاق قائمة التنقل')}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[#B8C4D5] hover:bg-white/10 hover:text-white lg:hidden shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Grouped Navigation Links */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 space-y-3">
          {visibleGroups.map((group, groupIdx) => (
            <div
              key={group.id}
              className={
                groupIdx > 0 ? 'border-t border-white/[0.09] pt-3' : undefined
              }
            >
              <p
                className={`typo-label px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#B8C4D5]/80 whitespace-nowrap ${
                  mobileOpen
                    ? 'block'
                    : desktopHovered
                      ? 'lg:block'
                      : 'lg:hidden lg:group-hover/sidebar:block'
                }`}
              >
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
                      title={!desktopHovered && !mobileOpen ? label : undefined}
                      aria-label={label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`typo-btn group relative flex h-11 lg:h-10 w-full items-center gap-3 rounded-lg px-3.5 typo-control transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#75C5B4] ${
                        isActive
                          ? 'bg-gradient-to-r from-[#294F7F] via-[#24466F] to-[#1D385A] text-[#FFFDF7] shadow-[0_8px_20px_rgba(3,12,28,0.22)] ring-1 ring-white/15'
                          : 'text-[#B8C4D5] hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute start-0 top-1.5 bottom-1.5 w-[3px] rounded-e bg-[#D6B978]"
                        />
                      )}
                      <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                        <Icon
                          className={`h-[18px] w-[18px] ${
                            isActive
                              ? 'text-[#F0D79B]'
                              : 'text-[#B8C4D5] group-hover:text-white'
                          }`}
                        />
                        {!desktopHovered && !mobileOpen && item.id === 'reception' && waitingCount > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute -end-1 -top-1 h-2 w-2 rounded-full bg-[#FCD34D] lg:group-hover/sidebar:hidden"
                          />
                        )}
                      </span>
                      <span
                        className={`flex-1 text-start whitespace-nowrap truncate transition-opacity duration-150 ${
                          mobileOpen
                            ? 'opacity-100'
                            : desktopHovered
                              ? 'lg:opacity-100'
                              : 'lg:opacity-0 lg:w-0 lg:group-hover/sidebar:opacity-100 lg:group-hover/sidebar:w-auto'
                        }`}
                      >
                        {label}
                      </span>
                      {item.id === 'reception' && waitingCount > 0 && (
                        <span
                          className={`font-mono-data ltr-isolate typo-label font-semibold text-[#E8CF91] bg-[#3B321F] border border-[#D6B978]/35 rounded px-1.5 py-0.5 tabular-nums shrink-0 ${
                            mobileOpen
                              ? 'inline-flex'
                              : desktopHovered
                                ? 'lg:inline-flex'
                                : 'lg:hidden lg:group-hover/sidebar:inline-flex'
                          }`}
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
        <div className="border-t border-white/10 bg-white/[0.025] px-4 py-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#2A466A] to-[#1B304C] ring-1 ring-white/15 text-[11px] font-mono-data font-semibold text-[#F0D79B]"
              title={translateUserRole(currentRole, locale)}
            >
              {currentUser?.initials ??
                (currentRole === 'owner'
                  ? 'AD'
                  : currentRole === 'receptionist'
                    ? 'RC'
                    : 'PT')}
            </span>
            <div
              className={`min-w-0 transition-opacity duration-150 ${
                mobileOpen
                  ? 'opacity-100'
                  : desktopHovered
                    ? 'lg:opacity-100'
                    : 'lg:opacity-0 lg:w-0 lg:overflow-hidden lg:group-hover/sidebar:opacity-100 lg:group-hover/sidebar:w-auto'
              }`}
            >
              <p className="typo-label text-white whitespace-nowrap truncate">
                {currentUser?.displayName ?? translateUserRole(currentRole, locale)}
              </p>
              <p className="typo-helper text-[#B8C4D5] whitespace-nowrap truncate">
                {translateUserRole(currentRole, locale)}
              </p>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
