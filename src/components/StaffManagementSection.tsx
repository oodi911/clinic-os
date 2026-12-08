import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  Pencil,
  Shield,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { StaffUserAccount, UserRole } from '../types/clinic';
import { useI18n } from '../i18n/I18nContext';
import { translateUserRole } from '../i18n/translations';
import {
  createStaffUser,
  fetchStaffUsers,
  resetStaffUserPassword,
  toggleStaffUserStatus,
  updateStaffUser,
} from '../services/userService';

interface StaffManagementSectionProps {
  currentRole: UserRole;
  currentUserId?: string;
}

const ALL_ROLES: UserRole[] = [
  'owner',
  'admin',
  'cashier',
  'receptionist',
  'therapist',
];

function roleBadgeClasses(role: UserRole): string {
  switch (role) {
    case 'owner':
      return 'border-[#D6B978]/50 bg-[#FDF8EC] text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]';
    case 'admin':
      return 'border-[#294F7F]/35 bg-[#EEF4FB] text-[#294F7F] dark:border-[#294F7F]/50 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]';
    case 'cashier':
      return 'border-[#168C83]/35 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/40 dark:bg-[#168C83]/20 dark:text-[#75C5B4]';
    case 'receptionist':
      return 'border-[#CBD5E1] bg-[#F1F5F9] text-[#334155] dark:border-white/15 dark:bg-[#1B2B44] dark:text-[#CBD5E1]';
    default:
      return 'border-[#A78BFA]/35 bg-[#F5F3FF] text-[#5B21B6] dark:border-[#A78BFA]/30 dark:bg-[#2E1F4F]/60 dark:text-[#DDD6FE]';
  }
}

export function StaffManagementSection({
  currentRole,
  currentUserId,
}: StaffManagementSectionProps) {
  const { locale, tx } = useI18n();
  const isOwner = currentRole === 'owner';

  const [users, setUsers] = useState<StaffUserAccount[]>([]);
  const [activeOwnerCount, setActiveOwnerCount] = useState(1);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // Create Staff Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('cashier');
  const [newPassword, setNewPassword] = useState('');
  const [newConfirmPassword, setNewConfirmPassword] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Edit Staff Modal State
  const [editingUser, setEditingUser] = useState<StaffUserAccount | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('cashier');
  const [editError, setEditError] = useState<string | null>(null);

  // Reset Password Modal State
  const [resetUser, setResetUser] = useState<StaffUserAccount | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);

  const translateApiError = useCallback(
    (code: string): string => {
      switch (code) {
        case 'ERR_DUPLICATE_USERNAME':
          return tx(
            'This username is already assigned to another staff account.',
            'اسم المستخدم مستخدم بالفعل لحساب موظف آخر.'
          );
        case 'ERR_INVALID_USERNAME':
          return tx(
            'Username must be 3–32 characters using lowercase letters, numbers, dots, hyphens, or underscores.',
            'يجب أن يتكون اسم المستخدم من 3 إلى 32 حرفاً (أحرف إنجليزية صغيرة أو أرقام أو . - _).'
          );
        case 'ERR_WEAK_PASSWORD':
          return tx(
            'Password must be at least 8 non-whitespace characters.',
            'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.'
          );
        case 'ERR_LAST_ACTIVE_OWNER':
          return tx(
            'Cannot demote or deactivate the last active Clinic Owner.',
            'لا يمكن تغيير دور أو تعطيل آخر مالك نشط للعيادة.'
          );
        case 'ERR_FORBIDDEN_OWNER_ONLY':
          return tx(
            'Only a Clinic Owner (Super Admin) can create or modify Owner accounts.',
            'فقط مالك العيادة (المدير الأعلى) يمكنه إنشاء أو تعديل حسابات المالكين.'
          );
        case 'ERR_CANNOT_DEACTIVATE_SELF':
          return tx(
            'You cannot deactivate your own active session account.',
            'لا يمكنك تعطيل حسابك الشخصي النشط حالياً.'
          );
        case 'ERR_INVALID_DISPLAY_NAME':
          return tx(
            'Display name must be at least 2 characters.',
            'يجب أن يتكون الاسم المعروض من حرفين على الأقل.'
          );
        case 'ERR_INVALID_TITLE':
          return tx(
            'Job title must be at least 2 characters.',
            'يجب أن يتكون المسمى الوظيفي من حرفين على الأقل.'
          );
        default:
          return tx(
            `Unable to complete staff account operation (${code}).`,
            `تعذر إتمام عملية إدارة حساب الموظف (${code}).`
          );
      }
    },
    [tx]
  );

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setBannerError(null);
    try {
      const data = await fetchStaffUsers();
      setUsers(data.users);
      setActiveOwnerCount(data.activeOwnerCount);
    } catch (err) {
      setBannerError(
        translateApiError(err instanceof Error ? err.message : 'ERR_USERS_FETCH_FAILED')
      );
    } finally {
      setLoading(false);
    }
  }, [translateApiError]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const canManageTarget = (target: StaffUserAccount): boolean => {
    if (target.role === 'owner' && !isOwner) return false;
    return true;
  };

  const isLastActiveOwner = (target: StaffUserAccount): boolean =>
    target.role === 'owner' && target.isActive && activeOwnerCount <= 1;

  const openCreateModal = () => {
    setNewUsername('');
    setNewDisplayName('');
    setNewTitle('');
    setNewRole('cashier');
    setNewPassword('');
    setNewConfirmPassword('');
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setCreateError(null);

    if (newPassword.length < 8) {
      setCreateError(translateApiError('ERR_WEAK_PASSWORD'));
      return;
    }
    if (newPassword !== newConfirmPassword) {
      setCreateError(
        tx('Passwords do not match.', 'كلمتا المرور غير متطابقتين.')
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await createStaffUser({
        username: newUsername.trim().toLowerCase(),
        displayName: newDisplayName.trim(),
        title: newTitle.trim(),
        role: newRole,
        password: newPassword,
      });
      setUsers((prev) => [...prev, res.user]);
      setActiveOwnerCount(res.activeOwnerCount);
      setNewPassword('');
      setNewConfirmPassword('');
      setCreateOpen(false);
      setBannerNotice(
        tx(
          `Staff account "${res.user.username}" created with role ${translateUserRole(res.user.role, 'en')}.`,
          `تم إنشاء حساب الموظف "${res.user.username}" بدور ${translateUserRole(res.user.role, 'ar')}.`
        )
      );
      await loadUsers();
    } catch (err) {
      setCreateError(
        translateApiError(err instanceof Error ? err.message : 'ERR_USER_CREATE_FAILED')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (target: StaffUserAccount) => {
    setEditingUser(target);
    setEditDisplayName(target.displayName);
    setEditTitle(target.title);
    setEditRole(target.role);
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || submitting) return;
    setEditError(null);
    setSubmitting(true);
    try {
      const res = await updateStaffUser(editingUser.id, {
        displayName: editDisplayName.trim(),
        title: editTitle.trim(),
        role: editRole,
      });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setActiveOwnerCount(res.activeOwnerCount);
      setEditingUser(null);
      setBannerNotice(
        tx(
          `Updated staff account "${res.user.username}".`,
          `تم تحديث حساب الموظف "${res.user.username}".`
        )
      );
      await loadUsers();
    } catch (err) {
      setEditError(
        translateApiError(err instanceof Error ? err.message : 'ERR_USER_UPDATE_FAILED')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openResetModal = (target: StaffUserAccount) => {
    setResetUser(target);
    setResetPassword('');
    setResetConfirmPassword('');
    setResetError(null);
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser || submitting) return;
    setResetError(null);

    if (resetPassword.length < 8) {
      setResetError(translateApiError('ERR_WEAK_PASSWORD'));
      return;
    }
    if (resetPassword !== resetConfirmPassword) {
      setResetError(
        tx('Passwords do not match.', 'كلمتا المرور غير متطابقتين.')
      );
      return;
    }

    setSubmitting(true);
    try {
      await resetStaffUserPassword(resetUser.id, resetPassword);
      const targetName = resetUser.username;
      setResetPassword('');
      setResetConfirmPassword('');
      setResetUser(null);
      setBannerNotice(
        tx(
          `Password reset for "${targetName}". All other active sessions for this account were revoked.`,
          `تمت إعادة تعيين كلمة المرور للحساب "${targetName}" وإلغاء جلساته النشطة.`
        )
      );
    } catch (err) {
      setResetError(
        translateApiError(err instanceof Error ? err.message : 'ERR_PASSWORD_RESET_FAILED')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (target: StaffUserAccount) => {
    if (submitting) return;
    setBannerError(null);
    setBannerNotice(null);
    setSubmitting(true);
    try {
      const nextActive = !target.isActive;
      const res = await toggleStaffUserStatus(target.id, nextActive);
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setActiveOwnerCount(res.activeOwnerCount);
      setBannerNotice(
        nextActive
          ? tx(
              `Reactivated staff account "${res.user.username}".`,
              `تم إعادة تفعيل حساب الموظف "${res.user.username}".`
            )
          : tx(
              `Deactivated staff account "${res.user.username}" and revoked active sessions.`,
              `تم تعطيل حساب الموظف "${res.user.username}" وإلغاء جلساته النشطة.`
            )
      );
      await loadUsers();
    } catch (err) {
      setBannerError(
        translateApiError(err instanceof Error ? err.message : 'ERR_USER_STATUS_FAILED')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const activeCount = users.filter((u) => u.isActive).length;
  const inactiveCount = users.length - activeCount;

  return (
    <section
      data-testid="staff-management-section"
      className="glass-surface relative overflow-hidden rounded-2xl p-6 space-y-5"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#101D31] via-[#294F7F] to-[#D6B978]" />

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#294F7F]/25 bg-[#EEF4FB] text-[#294F7F] dark:border-[#294F7F]/45 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
              {tx('Staff & Role Management', 'إدارة الطاقم والصلاحيات')}
            </h2>
            <p className="typo-helper mt-0.5 text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                'Create clinic staff accounts, assign roles across all 5 access tiers, reset passwords securely, and deactivate accounts with full audit trails.',
                'إنشاء حسابات طاقم العيادة، وتعيين الأدوار عبر المستويات الخمسة، وإعادة تعيين كلمات المرور بأمان، وتعطيل الحسابات مع سجل تدقيق كامل.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#168C83]/30 bg-[#E9F5F2] px-2.5 py-1 typo-label text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
            <UserCheck className="h-3.5 w-3.5" />
            <span>
              {tx(`${activeCount} Active`, `${activeCount} نشط`)}
            </span>
          </span>
          {inactiveCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDE4EE] bg-[#F8F7F4] px-2.5 py-1 typo-label text-[#52637A] dark:border-white/10 dark:bg-[#0E1B2F] dark:text-[#B8C4D5]">
              <span>
                {tx(`${inactiveCount} Inactive`, `${inactiveCount} معطل`)}
              </span>
            </span>
          )}
          <button
            type="button"
            data-testid="open-create-staff-btn"
            onClick={openCreateModal}
            className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#101D31] px-3.5 text-white shadow-xs transition-colors hover:bg-[#1B2F4D] dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
          >
            <UserPlus className="h-4 w-4 text-[#D6B978]" />
            <span>{tx('Add Staff Account', 'إضافة حساب موظف')}</span>
          </button>
        </div>
      </div>

      {/* Feedback alerts */}
      {bannerError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 typo-label text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{bannerError}</span>
        </div>
      )}
      {bannerNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[#168C83]/35 bg-[#E9F5F2] px-4 py-3 typo-label text-[#176B67] dark:border-[#168C83]/40 dark:bg-[#168C83]/20 dark:text-[#75C5B4]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{bannerNotice}</span>
        </div>
      )}

      {/* Staff Directory Table */}
      <div className="overflow-x-auto rounded-xl border border-[#DDE4EE] bg-white/85 dark:border-white/10 dark:bg-[#0E1B2F]/80">
        <table className="w-full min-w-[680px] border-collapse text-start">
          <thead>
            <tr className="border-b border-[#DDE4EE] bg-[#F8F7F4]/90 text-[11px] font-semibold uppercase tracking-wider text-[#52637A] dark:border-white/10 dark:bg-[#101D31]/70 dark:text-[#B8C4D5]">
              <th className="px-4 py-3 text-start">{tx('Staff Member', 'الموظف')}</th>
              <th className="px-4 py-3 text-start">{tx('Username', 'اسم المستخدم')}</th>
              <th className="px-4 py-3 text-start">{tx('Role', 'الدور')}</th>
              <th className="px-4 py-3 text-start">{tx('Status', 'الحالة')}</th>
              <th className="px-4 py-3 text-end">{tx('Actions', 'الإجراءات')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DDE4EE]/70 dark:divide-white/8">
            {loading ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-6 text-center typo-helper text-[#52637A] dark:text-[#B8C4D5]"
                >
                  {tx('Loading clinic staff directory...', 'جارٍ تحميل قائمة طاقم العيادة...')}
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-6 text-center typo-helper text-[#52637A] dark:text-[#B8C4D5]"
                >
                  {tx('No staff accounts found.', 'لا توجد حسابات موظفين.')}
                </td>
              </tr>
            ) : (
              users.map((u) => {
                const editable = canManageTarget(u);
                const lastOwner = isLastActiveOwner(u);
                const isSelf = currentUserId === u.id;
                const disableToggle =
                  submitting || !editable || (u.isActive && (lastOwner || isSelf));

                return (
                  <tr
                    key={u.id}
                    data-testid={`staff-row-${u.username}`}
                    className={`transition-colors hover:bg-[#F8F7F4]/70 dark:hover:bg-[#132238]/60 ${
                      !u.isActive ? 'opacity-65' : ''
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DDE4EE] bg-gradient-to-br from-[#101D31] to-[#294F7F] typo-label font-semibold text-[#F8F7F4] dark:border-white/15">
                          {u.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="typo-control font-semibold text-[#101D31] dark:text-[#F4F6FA] truncate">
                              {u.displayName}
                            </p>
                            {isSelf && (
                              <span className="rounded bg-[#EEF4FB] px-1.5 py-0.5 text-[10px] font-semibold text-[#294F7F] dark:bg-[#294F7F]/30 dark:text-[#C5D8F2]">
                                {tx('You', 'أنت')}
                              </span>
                            )}
                          </div>
                          <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5] truncate">
                            {u.title}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <span className="font-mono-data ltr-isolate typo-label text-[#101D31] dark:text-[#E2E8F0]">
                        {u.username}
                      </span>
                    </td>

                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 typo-label ${roleBadgeClasses(
                          u.role
                        )}`}
                      >
                        <Shield className="h-3 w-3" />
                        <span>{translateUserRole(u.role, locale)}</span>
                      </span>
                    </td>

                    <td className="px-4 py-3">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 typo-label text-[#176B67] dark:border-[#168C83]/40 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                          {tx('Active', 'نشط')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#F87171]/40 bg-[#FEF2F2] px-2 py-0.5 typo-label text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/70 dark:text-[#FCA5A5]">
                          {tx('Deactivated', 'معطل')}
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {!editable ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-[#D6B978]/40 bg-[#FDF8EC] px-2.5 py-1 typo-helper text-[#8A6920] dark:border-[#D6B978]/30 dark:bg-[#D6B978]/10 dark:text-[#E8CF96]">
                            <Lock className="h-3 w-3" />
                            <span>{tx('Owner Only', 'للمالك فقط')}</span>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              disabled={submitting}
                              title={tx('Edit profile & role', 'تعديل البيانات والدور')}
                              className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2.5 text-[#101D31] transition-colors hover:border-[#294F7F] hover:bg-[#F1F5FA] disabled:opacity-50 dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>{tx('Edit', 'تعديل')}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openResetModal(u)}
                              disabled={submitting}
                              title={tx('Reset password', 'إعادة تعيين كلمة المرور')}
                              className="typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border border-[#DDE4EE] bg-white px-2.5 text-[#294F7F] transition-colors hover:border-[#294F7F] hover:bg-[#F1F5FA] disabled:opacity-50 dark:border-white/12 dark:bg-[#132238] dark:text-[#C5D8F2] dark:hover:bg-[#1A2D49]"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              <span>{tx('Password', 'كلمة المرور')}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleToggleActive(u)}
                              disabled={disableToggle}
                              title={
                                lastOwner && u.isActive
                                  ? tx(
                                      'Last active Owner cannot be deactivated',
                                      'لا يمكن تعطيل آخر مالك نشط'
                                    )
                                  : isSelf && u.isActive
                                    ? tx(
                                        'Cannot deactivate your own account',
                                        'لا يمكنك تعطيل حسابك النشط'
                                      )
                                    : u.isActive
                                      ? tx('Deactivate account', 'تعطيل الحساب')
                                      : tx('Reactivate account', 'إعادة تفعيل الحساب')
                              }
                              className={`typo-btn typo-label inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                                u.isActive
                                  ? 'border-[#F87171]/45 bg-white text-[#991B1B] hover:bg-[#FEF2F2] dark:border-[#F87171]/35 dark:bg-[#132238] dark:text-[#FCA5A5] dark:hover:bg-[#3B1C1D]/60'
                                  : 'border-[#168C83]/40 bg-[#E9F5F2] text-[#176B67] hover:bg-[#D5ECE6] dark:border-[#168C83]/45 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                              }`}
                            >
                              {u.isActive ? (
                                <>
                                  <UserX className="h-3.5 w-3.5" />
                                  <span>{tx('Deactivate', 'تعطيل')}</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3.5 w-3.5" />
                                  <span>{tx('Activate', 'تفعيل')}</span>
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Create Staff Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#081321]/65 p-4 backdrop-blur-xs"
        >
          <div className="glass-surface relative w-full max-w-lg overflow-hidden rounded-2xl p-6 shadow-2xl">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#101D31] via-[#294F7F] to-[#D6B978]" />
            <div className="mb-4 flex items-center justify-between">
              <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                {tx('Create Staff Account', 'إنشاء حساب موظف جديد')}
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label={tx('Close dialog', 'إغلاق')}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52637A] hover:bg-[#F1F5FA] dark:text-[#B8C4D5] dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {createError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 typo-label text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
              >
                {createError}
              </div>
            )}

            <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Full Name', 'الاسم الكامل')}
                  </label>
                  <input
                    type="text"
                    required
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder={tx('e.g. Mariam Adel', 'مثال: مريم عادل')}
                    className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Username', 'اسم المستخدم')}
                  </label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="mariam.cashier"
                    className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 font-mono-data ltr-isolate typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Role', 'الدور الوظيفي')}
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  >
                    {ALL_ROLES.filter((r) => isOwner || r !== 'owner').map((r) => (
                      <option key={r} value={r}>
                        {translateUserRole(r, locale)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Job Title', 'المسمى الوظيفي')}
                  </label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder={tx('e.g. Shift Cashier', 'مثال: أمين صندوق الفترة الصباحية')}
                    className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Initial Password (min 8 chars)', 'كلمة المرور (8 أحرف على الأقل)')}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
                <div>
                  <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                    {tx('Confirm Password', 'تأكيد كلمة المرور')}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newConfirmPassword}
                    onChange={(e) => setNewConfirmPassword(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="typo-btn typo-label h-10 rounded-xl border border-[#DDE4EE] bg-white px-4 text-[#52637A] hover:bg-[#F8F7F4] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="typo-btn typo-label h-10 rounded-xl bg-[#101D31] px-4 text-white shadow-xs hover:bg-[#1B2F4D] disabled:opacity-50 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
                >
                  {submitting
                    ? tx('Creating...', 'جارٍ الإنشاء...')
                    : tx('Create Account', 'إنشاء الحساب')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Staff & Role Modal */}
      {editingUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#081321]/65 p-4 backdrop-blur-xs"
        >
          <div className="glass-surface relative w-full max-w-md overflow-hidden rounded-2xl p-6 shadow-2xl">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#101D31] via-[#294F7F] to-[#D6B978]" />
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Edit Staff & Role', 'تعديل بيانات ودور الموظف')}
                </h3>
                <p className="font-mono-data ltr-isolate typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {editingUser.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label={tx('Close dialog', 'إغلاق')}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52637A] hover:bg-[#F1F5FA] dark:text-[#B8C4D5] dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 typo-label text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
              >
                {editError}
              </div>
            )}

            <form onSubmit={(e) => void handleEditSubmit(e)} className="space-y-3.5">
              <div>
                <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Full Name', 'الاسم الكامل')}
                </label>
                <input
                  type="text"
                  required
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div>
                <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Job Title', 'المسمى الوظيفي')}
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div>
                <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Assigned Role', 'الدور المعيّن')}
                </label>
                <select
                  value={editRole}
                  disabled={isLastActiveOwner(editingUser)}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none disabled:opacity-60 dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                >
                  {ALL_ROLES.filter((r) => isOwner || r !== 'owner').map((r) => (
                    <option key={r} value={r}>
                      {translateUserRole(r, locale)}
                    </option>
                  ))}
                </select>
                {isLastActiveOwner(editingUser) && (
                  <p className="mt-1 typo-helper text-[#8A6920] dark:text-[#E8CF96]">
                    {tx(
                      'Role locked: this is the last active Owner account.',
                      'الدور مقفل: هذا هو آخر حساب مالك نشط للعيادة.'
                    )}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="typo-btn typo-label h-10 rounded-xl border border-[#DDE4EE] bg-white px-4 text-[#52637A] hover:bg-[#F8F7F4] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="typo-btn typo-label h-10 rounded-xl bg-[#101D31] px-4 text-white shadow-xs hover:bg-[#1B2F4D] disabled:opacity-50 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
                >
                  {submitting
                    ? tx('Saving...', 'جارٍ الحفظ...')
                    : tx('Save Changes', 'حفظ التغييرات')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#081321]/65 p-4 backdrop-blur-xs"
        >
          <div className="glass-surface relative w-full max-w-md overflow-hidden rounded-2xl p-6 shadow-2xl">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#168C83] via-[#294F7F] to-[#D6B978]" />
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Reset Staff Password', 'إعادة تعيين كلمة مرور الموظف')}
                </h3>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {resetUser.displayName} ({resetUser.username})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetUser(null)}
                aria-label={tx('Close dialog', 'إغلاق')}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#52637A] hover:bg-[#F1F5FA] dark:text-[#B8C4D5] dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {resetError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 typo-label text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]"
              >
                {resetError}
              </div>
            )}

            <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-3.5">
              <div>
                <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('New Password (min 8 chars)', 'كلمة المرور الجديدة (8 أحرف على الأقل)')}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div>
                <label className="mb-1 block typo-label text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Confirm New Password', 'تأكيد كلمة المرور الجديدة')}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={resetConfirmPassword}
                  onChange={(e) => setResetConfirmPassword(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#DDE4EE] bg-white/95 px-3 typo-control text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {tx(
                  'The new password is hashed server-side using salted scrypt and all active sessions for this user are revoked immediately.',
                  'يتم تشفير كلمة المرور الجديدة عبر الخادم باستخدام scrypt وإلغاء جميع الجلسات النشطة لهذا الحساب فوراً.'
                )}
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetUser(null)}
                  className="typo-btn typo-label h-10 rounded-xl border border-[#DDE4EE] bg-white px-4 text-[#52637A] hover:bg-[#F8F7F4] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="typo-btn typo-label h-10 rounded-xl bg-[#168C83] px-4 text-white shadow-xs hover:bg-[#176B67] disabled:opacity-50"
                >
                  {submitting
                    ? tx('Resetting...', 'جارٍ التعيين...')
                    : tx('Reset Password', 'تأكيد إعادة التعيين')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
