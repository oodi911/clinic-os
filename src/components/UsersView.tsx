import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  Plus,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import {
  AuditLogEntry,
  AuthUser,
  StaffUser,
  UserRole,
} from '../types/clinic';
import { useI18n } from '../i18n/I18nContext';
import {
  type AppLocale,
  translatePermissionAction,
  translatePermissionModule,
  translateStaffManagementError,
  translateUserRole,
} from '../i18n/translations';
import { TODAY_DATE } from '../data/clinicSeed';
import { requiresTherapistLink } from '../utils/clinicLogic';
import {
  canAssignRole,
  canModifyUserPermissions,
  effectivePermissions,
  isRolePermissionChangeAudit,
  PERMISSION_ACTIONS,
  PERMISSION_MODULES,
  type PermissionOverrides,
} from '../utils/permissions';

interface UsersViewProps {
  currentUser: AuthUser;
  users: StaffUser[];
  auditLogs: AuditLogEntry[];
  canCreateUsers: boolean;
  canChangeRoles: boolean;
  canManagePermissions: boolean;
  onCreateUser: (payload: {
    username: string;
    displayName: string;
    password: string;
    role: UserRole;
    employeeId?: string;
    therapistId?: string;
    title?: string;
  }) => Promise<void>;
  onChangeRole: (userId: string, role: UserRole) => Promise<void>;
  onUpdatePermissions: (userId: string, permissions: PermissionOverrides) => Promise<void>;
  onResetPassword: (userId: string, password: string) => Promise<void>;
}

const ASSIGNABLE_ROLES: UserRole[] = [
  'admin',
  'cashier',
  'receptionist',
  'therapist',
  'hr',
  'it_support',
  'doctor',
  'doctor_assistant',
  'accountant',
];

/** Show only the event time; the clinic date comes from the shared TODAY_DATE. */
function formatAuditTime(timestamp: string, locale: AppLocale): string {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return '--:--';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed);
}

interface PermissionMatrixProps {
  role: UserRole;
  overrides: PermissionOverrides | null;
  disabled: boolean;
  onChange: (next: PermissionOverrides) => void;
  testIdPrefix: string;
}

function PermissionMatrix({
  role,
  overrides,
  disabled,
  onChange,
  testIdPrefix,
}: PermissionMatrixProps) {
  const { locale, tx } = useI18n();
  const [draft, setDraft] = useState<PermissionOverrides>(() =>
    effectivePermissions(role, overrides)
  );

  const toggle = (module: (typeof PERMISSION_MODULES)[number], action: (typeof PERMISSION_ACTIONS)[number]) => {
    if (disabled) return;
    const current = draft[module] ?? [];
    const nextActions = current.includes(action)
      ? current.filter((item) => item !== action)
      : [...current, action];
    const next: PermissionOverrides = { ...draft };
    if (nextActions.length === 0) delete next[module];
    else next[module] = nextActions;
    setDraft(next);
    onChange(next);
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-canvas dark:border-line dark:bg-canvas">
      <table className="w-full min-w-[720px] text-start" data-testid={`${testIdPrefix}-permissions`}>
        <thead>
          <tr className="border-b border-line text-ink-muted dark:border-line dark:text-ink-muted">
            <th className="typo-helper px-3 py-2 text-start font-semibold">
              {tx('Module', 'الوحدة')}
            </th>
            {PERMISSION_ACTIONS.map((action) => (
              <th key={action} className="typo-helper px-2 py-2 text-center font-semibold">
                {translatePermissionAction(action, locale)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PERMISSION_MODULES.map((module) => (
            <tr key={module} className="border-b border-line last:border-0 dark:border-line">
              <td className="typo-helper whitespace-nowrap px-3 py-2 text-ink dark:text-ink">
                {translatePermissionModule(module, locale)}
              </td>
              {PERMISSION_ACTIONS.map((action) => (
                <td key={action} className="px-2 py-2 text-center">
                  <input
                    type="checkbox"
                    aria-label={`${module}:${action}`}
                    data-testid={`${testIdPrefix}-${module}-${action}`}
                    disabled={disabled}
                    checked={(draft[module] ?? []).includes(action)}
                    onChange={() => toggle(module, action)}
                    className="h-4 w-4 accent-primary disabled:opacity-50"
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function UsersView({
  currentUser,
  users,
  auditLogs,
  canCreateUsers,
  canChangeRoles,
  canManagePermissions,
  onCreateUser,
  onChangeRole,
  onUpdatePermissions,
  onResetPassword,
}: UsersViewProps) {
  const { locale, tx } = useI18n();
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    username: '',
    displayName: '',
    password: '',
    role: 'receptionist' as UserRole,
    employeeId: '',
    therapistId: '',
    title: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [editingPermissionsFor, setEditingPermissionsFor] = useState<string | null>(null);
  const [permissionDraft, setPermissionDraft] = useState<PermissionOverrides>({});
  const [resetPasswordFor, setResetPasswordFor] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const permissionTarget =
    users.find((user) => user.id === editingPermissionsFor) ?? null;
  const permissionsEditable = Boolean(
    permissionTarget &&
      canManagePermissions &&
      permissionTarget.id !== currentUser.id &&
      canModifyUserPermissions(
        currentUser,
        { id: permissionTarget.id, role: permissionTarget.role },
        effectivePermissions(permissionTarget.role, permissionTarget.permissions)
      )
  );

  const recentAdminActions = useMemo(
    () => auditLogs.filter(isRolePermissionChangeAudit).slice(0, 8),
    [auditLogs]
  );

  const setField = (key: keyof typeof form, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleCreate = async () => {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await onCreateUser({
        username: form.username,
        displayName: form.displayName,
        password: form.password,
        role: form.role,
        employeeId: form.employeeId || undefined,
        ...(requiresTherapistLink(form.role)
          ? { therapistId: form.therapistId || undefined }
          : {}),
        title: form.title || undefined,
      });
      setForm({
        username: '',
        displayName: '',
        password: '',
        role: 'receptionist',
        employeeId: '',
        therapistId: '',
        title: '',
      });
      setShowCreate(false);
      setSuccess(
        tx(
          'Staff account created. The new user must change the temporary password at first login.',
          'تم إنشاء حساب الموظف. يجب على المستخدم تغيير كلمة المرور المؤقتة عند الدخول الأول.'
        )
      );
    } catch (err) {
      setError(
        translateStaffManagementError(
          err instanceof Error ? err.message : 'ERR_USER_CREATE_FAILED',
          locale
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (user: StaffUser, nextRole: UserRole) => {
    if (nextRole === user.role) return;
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await onChangeRole(user.id, nextRole);
      setSuccess(
        tx('Role updated and active sessions revoked.', 'تم تحديث الدور وإلغاء الجلسات النشطة.')
      );
    } catch (err) {
      setError(
        translateStaffManagementError(
          err instanceof Error ? err.message : 'ERR_ROLE_CHANGE_FAILED',
          locale
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const startPermissionEdit = (user: StaffUser) => {
    setError('');
    setSuccess('');
    setPermissionDraft(effectivePermissions(user.role, user.permissions));
    setEditingPermissionsFor(user.id);
    setResetPasswordFor(null);
  };

  const handlePermissionSave = async (user: StaffUser) => {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await onUpdatePermissions(user.id, permissionDraft);
      setEditingPermissionsFor(null);
      setSuccess(
        tx('Permissions updated and active sessions revoked.', 'تم تحديث الصلاحيات وإلغاء الجلسات النشطة.')
      );
    } catch (err) {
      setError(
        translateStaffManagementError(
          err instanceof Error ? err.message : 'ERR_PERMISSION_DENIED',
          locale
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (user: StaffUser) => {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await onResetPassword(user.id, resetPassword);
      setResetPassword('');
      setResetPasswordFor(null);
      setSuccess(
        tx('Temporary password reissued. Active sessions were revoked.', 'تم إصدار كلمة مرور مؤقتة جديدة وإلغاء الجلسات النشطة.')
      );
    } catch (err) {
      setError(
        translateStaffManagementError(
          err instanceof Error ? err.message : 'ERR_WEAK_PASSWORD',
          locale
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="users-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-ink dark:text-ink">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <span className="typo-helper text-ink-muted dark:text-ink-muted">
            {tx(
              'The Owner account is protected. Staff creation and role changes remain Owner-only; permission delegation is limited to grants the acting user personally holds.',
              'حساب المالك محمي. إنشاء الموظفين وتغيير الأدوار حصراً للمالك، في حين يقتصر منح الصلاحيات على ما يملكه المستخدم الحالي فعلياً.'
            )}
          </span>
        </div>
        {canCreateUsers && (
          <button
            type="button"
            data-testid="create-user-btn"
            disabled={busy}
            onClick={() => {
              setError('');
              setSuccess('');
              setShowCreate((v) => !v);
            }}
            className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-white hover:bg-primary-hover disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {tx('New Staff Account', 'حساب موظف جديد')}
          </button>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-danger bg-danger-bg px-4 py-3 text-danger dark:border-danger dark:bg-danger-bg">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="typo-helper">{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-start gap-2 rounded-xl border border-success bg-success-bg px-4 py-3 text-success dark:border-success dark:bg-success-bg">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="typo-helper">{success}</span>
        </div>
      )}

      {showCreate && canCreateUsers && (
        <div className="rounded-xl border border-line bg-surface p-5 dark:border-line dark:bg-surface">
          <h3 className="typo-section-title mb-4 text-ink dark:text-ink">
            {tx('Create Staff Account', 'إنشاء حساب موظف')}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                ['username', tx('Username', 'اسم المستخدم'), 'text'],
                ['displayName', tx('Display Name', 'الاسم المعروض'), 'text'],
                ['password', tx('Temporary Password', 'كلمة مرور مؤقتة'), 'password'],
                ['employeeId', tx('Employee ID (optional)', 'رقم الموظف (اختياري)'), 'text'],
                [
                  'therapistId',
                  tx('Therapist ID (required)', 'رقم الأخصائي (مطلوب)'),
                  'text',
                ],
                ['title', tx('Title (optional)', 'المسمى (اختياري)'), 'text'],
              ] as const
            )
              .filter(
                ([key]) => key !== 'therapistId' || requiresTherapistLink(form.role)
              )
              .map(([key, label, type]) => (
                <label key={key} className="block">
                  <span className="typo-label mb-1 block text-ink-muted dark:text-ink-muted">
                    {label}
                  </span>
                  <input
                    data-testid={`new-user-${key}`}
                    type={type}
                    value={form[key]}
                    onChange={(e) => setField(key, e.target.value)}
                    className="typo-body w-full rounded-lg border border-line bg-canvas px-3 py-2 text-ink outline-none focus:border-primary dark:border-line dark:bg-canvas dark:text-ink"
                  />
                </label>
              ))}
            <label className="block">
              <span className="typo-label mb-1 block text-ink-muted dark:text-ink-muted">
                {tx('Role', 'الدور')}
              </span>
              <select
                data-testid="new-user-role"
                value={form.role}
                onChange={(e) => {
                  const role = e.target.value as UserRole;
                  setForm((prev) => ({
                    ...prev,
                    role,
                    therapistId: requiresTherapistLink(role) ? prev.therapistId : '',
                  }));
                }}
                className="typo-body w-full rounded-lg border border-line bg-canvas px-3 py-2 text-ink outline-none focus:border-primary dark:border-line dark:bg-canvas dark:text-ink"
              >
                {ASSIGNABLE_ROLES.filter((role) => canAssignRole(currentUser.role, role)).map(
                  (role) => (
                    <option key={role} value={role}>
                      {translateUserRole(role, locale)}
                    </option>
                  )
                )}
              </select>
            </label>
          </div>
          <p className="typo-helper mt-4 text-ink-muted dark:text-ink-muted">
            {tx(
              'The account starts with role-based permissions. Custom overrides can be set after creation in the Permissions column.',
              'يبدأ الحساب بصلاحيات الدور الافتراضية، ويمكن تخصيصها لاحقاً من عمود الصلاحيات.'
            )}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="typo-btn typo-label h-9 rounded-lg border border-line px-4 text-ink hover:bg-canvas dark:border-line dark:text-ink"
            >
              {tx('Cancel', 'إلغاء')}
            </button>
            <button
              type="button"
              data-testid="confirm-create-user-btn"
              disabled={busy}
              onClick={handleCreate}
              className="typo-btn typo-label h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {tx('Create Account', 'إنشاء الحساب')}
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface dark:border-line dark:bg-surface">
        <table className="w-full min-w-[760px] text-start" data-testid="users-table">
          <thead>
            <tr className="border-b border-line bg-canvas text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted">
              <th className="typo-label px-4 py-3 text-start font-semibold">
                {tx('Staff Member', 'الموظف')}
              </th>
              <th className="typo-label px-4 py-3 text-start font-semibold">
                {tx('Username', 'اسم المستخدم')}
              </th>
              <th className="typo-label px-4 py-3 text-start font-semibold">
                {tx('Role', 'الدور')}
              </th>
              <th className="typo-label px-4 py-3 text-start font-semibold">
                {tx('Permissions', 'الصلاحيات')}
              </th>
              <th className="typo-label px-4 py-3 text-start font-semibold">
                {tx('Status', 'الحالة')}
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const isSelf = user.id === currentUser.id;
              const isOwner = user.role === 'owner';
              const roleLocked = isSelf || isOwner || !canChangeRoles;
              const permissionsEditable =
                canManagePermissions &&
                !isSelf &&
                canModifyUserPermissions(
                  currentUser,
                  { id: user.id, role: user.role },
                  effectivePermissions(user.role, user.permissions)
                );
              return (
                <tr
                  key={user.id}
                  className="border-b border-line last:border-0 dark:border-line"
                >
                  <td className="typo-body px-4 py-3 text-ink dark:text-ink">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-bg text-primary">
                        <span className="typo-label font-semibold">{user.initials}</span>
                      </div>
                      <div>
                        <div className="font-semibold">{user.displayName}</div>
                        {isSelf && (
                          <div className="typo-helper text-ink-muted dark:text-ink-muted">
                            {tx('You', 'أنت')}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="typo-body px-4 py-3 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                    {user.username}
                  </td>
                  <td className="px-4 py-3">
                    {roleLocked ? (
                      <span className="typo-label inline-flex items-center gap-1 rounded-md border border-line-strong bg-canvas px-2 py-1 text-ink dark:border-line dark:bg-canvas dark:text-ink">
                        {isOwner && <Lock className="h-3 w-3 text-primary" />}
                        {translateUserRole(user.role, locale)}
                      </span>
                    ) : (
                      <select
                        data-testid={`user-role-select-${user.id}`}
                        value={user.role}
                        disabled={busy}
                        onChange={(e) =>
                          handleRoleChange(user, e.target.value as UserRole)
                        }
                        className="typo-label rounded-lg border border-line bg-canvas px-2 py-1.5 text-ink outline-none focus:border-primary disabled:opacity-50 dark:border-line dark:bg-canvas dark:text-ink"
                      >
                        {ASSIGNABLE_ROLES.filter((role) =>
                          canAssignRole(currentUser.role, role)
                        ).map((role) => (
                          <option key={role} value={role}>
                            {translateUserRole(role, locale)}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      data-testid={`edit-permissions-${user.id}`}
                      disabled={!permissionsEditable || busy}
                      onClick={() => startPermissionEdit(user)}
                      className="typo-label rounded-lg border border-line px-2 py-1.5 text-ink hover:bg-canvas disabled:opacity-50 dark:border-line dark:text-ink"
                    >
                      {isOwner
                        ? tx('Owner (full)', 'المالك (كامل)')
                        : permissionsEditable
                          ? tx('Edit', 'تعديل')
                          : tx('View only', 'عرض فقط')}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      {isOwner ? (
                        <span className="typo-label inline-flex items-center gap-1 rounded-md bg-primary-bg px-2 py-1 text-primary">
                          <ShieldCheck className="h-3 w-3" />
                          {tx('Protected Owner', 'المالك المحمي')}
                        </span>
                      ) : user.mustChangePassword ? (
                        <span className="typo-label inline-flex items-center gap-1 rounded-md bg-danger-bg px-2 py-1 text-danger">
                          <KeyRound className="h-3 w-3" />
                          {tx('Password change pending', 'بانتظار تغيير كلمة المرور')}
                        </span>
                      ) : (
                        <span className="typo-label inline-flex items-center gap-1 rounded-md bg-success-bg px-2 py-1 text-success">
                          <UserCog className="h-3 w-3" />
                          {tx('Active', 'نشط')}
                        </span>
                      )}
                      {canCreateUsers && !isSelf && !isOwner && (
                        <button
                          type="button"
                          data-testid={`reset-password-${user.id}`}
                          disabled={busy}
                          onClick={() => {
                            setError('');
                            setSuccess('');
                            setResetPasswordFor(user.id);
                            setResetPassword('');
                            setEditingPermissionsFor(null);
                          }}
                          className="typo-helper text-primary hover:underline"
                        >
                          {tx('Reissue temporary password', 'إصدار كلمة مرور مؤقتة')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editingPermissionsFor && (
        <div className="rounded-xl border border-line bg-surface p-5 dark:border-line dark:bg-surface">
          <h3 className="typo-section-title mb-2 text-ink dark:text-ink">
            {tx('Granular Permissions', 'الصلاحيات التفصيلية')}
          </h3>
          <p className="typo-helper mb-4 text-ink-muted dark:text-ink-muted">
            {tx(
              'Checked actions replace this role\'s defaults for the selected modules. Saving revokes the user\'s active sessions.',
              'الإجراءات المحددة تحل محل افتراضيات الدور للوحدات المختارة، ويؤدي الحفظ إلى إلغاء جلسات المستخدم النشطة.'
            )}
          </p>
          <PermissionMatrix
            role={permissionTarget?.role ?? 'therapist'}
            overrides={permissionTarget?.permissions ?? null}
            disabled={!permissionsEditable}
            onChange={setPermissionDraft}
            testIdPrefix={`permissions-${editingPermissionsFor}`}
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingPermissionsFor(null)}
              className="typo-btn typo-label h-9 rounded-lg border border-line px-4 text-ink hover:bg-canvas dark:border-line dark:text-ink"
            >
              {tx('Cancel', 'إلغاء')}
            </button>
            <button
              type="button"
              disabled={busy || !permissionsEditable}
              onClick={() => {
                const target = users.find((user) => user.id === editingPermissionsFor);
                if (target) void handlePermissionSave(target);
              }}
              className="typo-btn typo-label h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {tx('Save Permissions', 'حفظ الصلاحيات')}
            </button>
          </div>
        </div>
      )}

      {resetPasswordFor && (
        <div className="rounded-xl border border-line bg-surface p-5 dark:border-line dark:bg-surface">
          <h3 className="typo-section-title mb-4 text-ink dark:text-ink">
            {tx('Reissue Temporary Password', 'إصدار كلمة مرور مؤقتة')}
          </h3>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block min-w-[240px] flex-1">
              <span className="typo-label mb-1 block text-ink-muted dark:text-ink-muted">
                {tx('New temporary password', 'كلمة المرور المؤقتة الجديدة')}
              </span>
              <input
                type="password"
                data-testid="reset-password-input"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                className="typo-body w-full rounded-lg border border-line bg-canvas px-3 py-2 text-ink outline-none focus:border-primary dark:border-line dark:bg-canvas dark:text-ink"
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const target = users.find((user) => user.id === resetPasswordFor);
                if (target) void handleResetPassword(target);
              }}
              className="typo-btn typo-label h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {tx('Reissue', 'إصدار')}
            </button>
            <button
              type="button"
              onClick={() => setResetPasswordFor(null)}
              className="typo-btn typo-label h-9 rounded-lg border border-line px-4 text-ink hover:bg-canvas dark:border-line dark:text-ink"
            >
              {tx('Cancel', 'إلغاء')}
            </button>
          </div>
        </div>
      )}

      <div
        className="rounded-xl border border-line bg-surface p-5 dark:border-line dark:bg-surface"
        data-testid="recent-role-permission-changes"
      >
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="typo-section-title text-ink dark:text-ink">
            {tx('Recent Role & Permission Changes', 'آخر تغييرات الأدوار والصلاحيات')}
          </h3>
          <span className="typo-helper text-ink-muted dark:text-ink-muted">
            {tx('Clinic date', 'تاريخ العيادة')}:{' '}
            <span className="font-mono-data ltr-isolate">{TODAY_DATE}</span>
          </span>
        </div>
        {recentAdminActions.length > 0 ? (
          <div className="space-y-2">
            {recentAdminActions.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 last:border-0 dark:border-line"
              >
                <span className="typo-body text-ink dark:text-ink">{log.summary}</span>
                <span className="typo-helper text-ink-muted dark:text-ink-muted">
                  {log.actor} · {formatAuditTime(log.timestamp, locale)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p
            className="typo-body text-ink-muted dark:text-ink-muted"
            data-testid="role-permission-empty"
          >
            {tx(
              'No role or permission changes recorded yet.',
              'لم تُسجّل أي تغييرات في الأدوار أو الصلاحيات بعد.'
            )}
          </p>
        )}
      </div>
    </div>
  );
}
