import { useEffect, useState } from 'react';
import {
  Activity,
  Banknote,
  CalendarDays,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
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
import { canAccessScreen } from '../utils/clinicLogic';
import { useI18n } from '../i18n/I18nContext';
import { translateUserRole } from '../i18n/translations';
import { PractitionerAvatar } from './PractitionerAvatar';

const SIDEBAR_PIN_KEY = 'clinic-os-sidebar-pinned';

interface SidebarProps {
  activeScreen: ScreenId;
  onSelectScreen: (screen: ScreenId) => void;
  currentRole: UserRole;
  currentUser?: AuthUser | null;
  onLogout?: () => void;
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
      { id: 'overview', labelEn: 'Overview', labelAr: 'نظرة عامة', icon: LayoutDashboard },
      { id: 'reception', labelEn: 'Reception Board', labelAr: 'لوحة الاستقبال', icon: ClipboardList },
      { id: 'appointments', labelEn: 'Appointments', labelAr: 'إدارة المواعيد', icon: CalendarDays },
    ],
  },
  {
    id: 'patient-care',
    titleEn: 'Patient Care',
    titleAr: 'رعاية المرضى',
    items: [
      { id: 'doctor-workspace', labelEn: 'Doctor Workspace', labelAr: 'مساحة الطبيب', icon: Stethoscope },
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
      { id: 'users', labelEn: 'Users & Roles', labelAr: 'المستخدمون والصلاحيات', icon: UserCog },
      { id: 'audit', labelEn: 'Audit Log', labelAr: 'سجل التدقيق', icon: ScrollText },
      { id: 'settings', labelEn: 'Settings', labelAr: 'الإعدادات', icon: Settings },
      { id: 'monitoring', labelEn: 'Technical Monitoring', labelAr: 'المراقبة التقنية', icon: Terminal },
    ],
  },
];

function isNavItemAllowed(role: UserRole, id: ScreenId): boolean {
  return canAccessScreen(role, id);
}

export function Sidebar({
  activeScreen,
  onSelectScreen,
  currentRole,
  currentUser,
  onLogout,
  mobileOpen,
  onCloseMobile,
  waitingCount,
}: SidebarProps) {
  const { locale, tx } = useI18n();
  const [desktopPinned, setDesktopPinned] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_PIN_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [desktopHovered, setDesktopHovered] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_PIN_KEY, String(desktopPinned));
    } catch {
      // ignore storage errors
    }
  }, [desktopPinned]);

  const isDesktopExpanded = desktopPinned || desktopHovered;

  const handleSelect = (screen: ScreenId) => {
    onSelectScreen(screen);
    onCloseMobile();
  };

  const handleTogglePin = () => {
    setDesktopPinned((prev) => {
      const next = !prev;
      if (!next) {
        setDesktopHovered(false);
      }
      return next;
    });
  };

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => isNavItemAllowed(currentRole, item.id)),
  })).filter((group) => group.items.length > 0);

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#081321]/65 backdrop-blur-[2px] lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        data-testid="clinic-sidebar"
        data-expanded={isDesktopExpanded ? 'true' : 'false'}
        data-pinned={desktopPinned ? 'true' : 'false'}
        onMouseEnter={() => setDesktopHovered(true)}
        onMouseLeave={() => setDesktopHovered(false)}
        aria-label={tx('Clinic OS Primary Navigation', 'القائمة الرئيسية لـ Clinic OS')}
        className={`group/sidebar fixed inset-y-0 start-0 z-50 flex flex-col bg-[linear-gradient(180deg,#13233A_0%,#0F1C30_55%,#0C1727_100%)] text-white shadow-[inset_-1px_0_0_rgba(255,255,255,0.08),10px_0_32px_rgba(8,18,34,0.16)] transition-[width,transform] duration-200 ease-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileOpen
            ? 'translate-x-0 w-[264px]'
            : 'max-lg:hidden -translate-x-full rtl:translate-x-full lg:rtl:translate-x-0'
        } ${
          isDesktopExpanded ? 'lg:w-[260px]' : 'lg:w-[72px]'
        } shrink-0 border-e border-white/10 overflow-hidden`}
      >
        {/* Brand Header + Manual Pin/Collapse Control */}
        <div className="flex h-16 items-center justify-between gap-2 px-4 border-b border-white/10 bg-white/[0.025] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#294F7F] to-[#1A3557] text-[#F8F7F4] shadow-[0_6px_16px_rgba(4,12,27,0.35)] ring-1 ring-[#D6B978]/35">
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
                  stroke="#D6B978"
                  strokeWidth="1.45"
                />
              </svg>
            </div>
            <div
              className={`min-w-0 transition-opacity duration-150 ${
                mobileOpen || isDesktopExpanded
                  ? 'opacity-100'
                  : 'lg:opacity-0 lg:w-0 lg:overflow-hidden'
              }`}
            >
              <span className="block typo-section-title text-white whitespace-nowrap ltr-isolate text-start">
                Clinic OS
              </span>
              <span className="block typo-helper text-[#B8C4D5] whitespace-nowrap">
                {tx('Clinical Operations Suite', 'نظام إدارة العيادات المتكامل')}
              </span>
            </div>
          </div>

          {/* Desktop Pin / Collapse Toggle */}
          <button
            type="button"
            data-testid="sidebar-collapse-toggle"
            onClick={handleTogglePin}
            aria-pressed={desktopPinned}
            aria-label={
              desktopPinned
                ? tx('Collapse navigation sidebar', 'طي القائمة الجانبية')
                : tx('Pin navigation sidebar expanded', 'تثبيت القائمة الجانبية مفتوحة')
            }
            title={
              desktopPinned
                ? tx('Collapse sidebar', 'طي القائمة')
                : tx('Keep sidebar expanded', 'تثبيت القائمة مفتوحة')
            }
            className={`hidden lg:flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#B8C4D5]/15 bg-transparent text-[#B8C4D5] hover:bg-[#B8C4D5]/15 hover:text-white transition-all ${
              isDesktopExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none w-0 border-0 overflow-hidden'
            }`}
          >
            {desktopPinned ? (
              <PanelLeftClose className="h-4 w-4 rtl:rotate-180" />
            ) : (
              <PanelLeftOpen className="h-4 w-4 rtl:rotate-180" />
            )}
          </button>

          {/* Mobile Drawer Close */}
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={tx('Close navigation menu', 'إغلاق قائمة التنقل')}
            className="flex h-10 w-10 items-center justify-center rounded-lg bg-transparent text-[#B8C4D5] hover:bg-[#B8C4D5]/15 hover:text-white lg:hidden shrink-0"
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
                groupIdx > 0 ? 'border-t border-white/[0.08] pt-3' : undefined
              }
            >
              <p
                className={`typo-label px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#B8C4D5]/75 whitespace-nowrap ${
                  mobileOpen || isDesktopExpanded ? 'block' : 'lg:hidden'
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
                      title={!isDesktopExpanded && !mobileOpen ? label : undefined}
                      aria-label={label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`typo-btn group relative flex h-11 lg:h-10 w-full items-center gap-3 rounded-xl px-3.5 typo-control transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B978] ${
                        isActive
                          ? 'bg-gradient-to-r from-[#294F7F] via-[#244670] to-[#1D395D] text-[#FFFDF7] shadow-[0_8px_20px_rgba(3,12,28,0.28)] ring-1 ring-[#D6B978]/30'
                          : 'bg-transparent text-[#C7D2E2] hover:bg-[#B8C4D5]/12 hover:text-white'
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute start-0 top-2 bottom-2 w-[3px] rounded-e bg-[#D6B978]"
                        />
                      )}
                      <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                        <Icon
                          className={`h-[18px] w-[18px] ${
                            isActive
                              ? 'text-[#EED79B]'
                              : 'text-[#B8C4D5] group-hover:text-white'
                          }`}
                        />
                        {!isDesktopExpanded &&
                          !mobileOpen &&
                          item.id === 'reception' &&
                          waitingCount > 0 && (
                            <span
                              aria-hidden="true"
                              className="absolute -end-1 -top-1 h-2 w-2 rounded-full bg-[#D6B978]"
                            />
                          )}
                      </span>
                      <span
                        className={`flex-1 text-start whitespace-nowrap truncate transition-opacity duration-150 ${
                          mobileOpen || isDesktopExpanded
                            ? 'opacity-100'
                            : 'lg:opacity-0 lg:w-0'
                        }`}
                      >
                        {label}
                      </span>
                      {item.id === 'reception' && waitingCount > 0 && (
                        <span
                          className={`font-mono-data ltr-isolate typo-helper font-semibold text-[#F0D99F] bg-[#D6B978]/15 border border-[#D6B978]/35 rounded-md px-1.5 py-0.5 tabular-nums shrink-0 ${
                            mobileOpen || isDesktopExpanded
                              ? 'inline-flex'
                              : 'lg:hidden'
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

        {/* Active Authenticated Staff Summary & Accessible Logout */}
        <div className="border-t border-white/10 bg-white/[0.03] px-3 py-3 shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2.5 px-1 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              {currentUser?.avatarUrl ? (
                <PractitionerAvatar
                  name={currentUser.displayName}
                  initials={currentUser.initials}
                  avatarUrl={currentUser.avatarUrl}
                  size="sm"
                />
              ) : (
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#294F7F] to-[#1B304C] ring-1 ring-[#D6B978]/30 text-[11px] font-mono-data font-semibold text-[#F0D79B]"
                  title={translateUserRole(currentRole, locale)}
                >
                  {currentUser?.initials ??
                    (currentRole === 'owner'
                      ? 'AD'
                      : currentRole === 'receptionist'
                        ? 'RC'
                        : 'PT')}
                </span>
              )}
              <div
                className={`min-w-0 transition-opacity duration-150 ${
                  mobileOpen || isDesktopExpanded
                    ? 'opacity-100'
                    : 'lg:opacity-0 lg:w-0 lg:overflow-hidden'
                }`}
              >
                <p className="typo-label font-semibold text-white whitespace-nowrap truncate">
                  {currentUser?.displayName ?? translateUserRole(currentRole, locale)}
                </p>
                <p className="typo-helper text-[#B8C4D5] whitespace-nowrap truncate">
                  {translateUserRole(currentRole, locale)}
                </p>
              </div>
            </div>
          </div>

          {onLogout && (
            <button
              type="button"
              data-testid="sidebar-logout-button"
              onClick={() => {
                onCloseMobile();
                onLogout();
              }}
              title={tx('Sign Out', 'تسجيل الخروج')}
              aria-label={tx('Sign Out', 'تسجيل الخروج')}
              className={`typo-btn flex h-9 w-full items-center rounded-lg border border-[#F87171]/25 bg-[#991B1B]/20 text-[#FCA5A5] hover:bg-[#991B1B]/35 hover:border-[#F87171]/45 hover:text-white transition-colors ${
                mobileOpen || isDesktopExpanded
                  ? 'justify-start gap-2.5 px-3'
                  : 'justify-center px-0'
              }`}
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span
                className={`typo-helper font-semibold whitespace-nowrap ${
                  mobileOpen || isDesktopExpanded ? 'inline' : 'lg:hidden'
                }`}
              >
                {tx('Sign Out', 'تسجيل الخروج')}
              </span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
