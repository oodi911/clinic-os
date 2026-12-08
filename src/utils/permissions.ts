import type { AuditLogEntry, UserRole } from '../types/clinic';

/**
 * Structured permission catalog for Clinic OS.
 *
 * This module is storage-agnostic: it defines role defaults and pure
 * evaluation/delegation helpers. Per-user overrides are persisted in
 * `users.permissions_json` and supplied on `AuthUser`; role-name checks in
 * clinicLogic.ts remain the baseline for screens not yet mapped to a module.
 */

export const PERMISSION_MODULES = [
  'dashboard',
  'reception',
  'appointments',
  'patients',
  'emr',
  'doctorWorkspace',
  'sessions',
  'documentation',
  'cashier',
  'custody',
  'invoices',
  'financialReports',
  'staff',
  'rolesPermissions',
  'hr',
  'technicalSupport',
  'settings',
  'auditLogs',
  'monitoring',
] as const;

export type PermissionModule = (typeof PERMISSION_MODULES)[number];

export const PERMISSION_ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'export',
  'manage',
] as const;

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/** Stored shape: module → allowed actions. Absent module means no actions. */
export type PermissionOverrides = Partial<
  Record<PermissionModule, readonly PermissionAction[]>
>;

export interface PermissionActor {
  id: string;
  role: UserRole;
  permissions?: PermissionOverrides | null;
}

const ALL_ACTIONS: readonly PermissionAction[] = PERMISSION_ACTIONS;

const OWNER_PERMISSIONS: PermissionOverrides = Object.fromEntries(
  PERMISSION_MODULES.map((module) => [module, ALL_ACTIONS])
) as PermissionOverrides;

const ADMIN_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  reception: ['view', 'create', 'edit', 'manage'],
  appointments: ['view', 'create', 'edit', 'delete', 'manage'],
  patients: ['view', 'create', 'edit', 'manage'],
  emr: ['view', 'create', 'edit', 'export', 'manage'],
  doctorWorkspace: ['view', 'create', 'edit', 'manage'],
  sessions: ['view', 'create', 'edit', 'manage'],
  documentation: ['view', 'create', 'edit', 'manage'],
  cashier: ['view', 'create', 'edit', 'manage'],
  custody: ['view', 'create', 'edit', 'approve', 'manage'],
  invoices: ['view', 'create', 'edit', 'export', 'manage'],
  financialReports: ['view', 'export'],
  // Staff and permission administration is not implicit for Admin. It can
  // only be delegated by the Owner, and only within the Owner's own grants.
  staff: [],
  rolesPermissions: [],
  hr: [],
  technicalSupport: [],
  settings: ['view', 'edit', 'manage'],
  auditLogs: ['view', 'export'],
  monitoring: ['view'],
};

const RECEPTIONIST_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  reception: ['view', 'create', 'edit', 'manage'],
  appointments: ['view', 'create', 'edit', 'manage'],
  patients: ['view', 'create', 'edit'],
  emr: ['view'],
  sessions: ['view'],
  documentation: ['view'],
  cashier: ['view', 'create', 'edit', 'manage'],
  custody: ['view', 'create', 'edit'],
  invoices: ['view', 'create', 'edit', 'export'],
  financialReports: ['view', 'export'],
  settings: ['view'],
};

const THERAPIST_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  reception: ['view'],
  appointments: ['view'],
  patients: ['view'],
  emr: ['view', 'create', 'edit'],
  doctorWorkspace: ['view', 'create', 'edit', 'manage'],
  sessions: ['view', 'create', 'edit', 'manage'],
  documentation: ['view', 'create', 'edit', 'manage'],
  settings: ['view'],
};

const HR_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  reception: ['view'],
  appointments: ['view'],
  patients: ['view'],
  staff: ['view'],
  hr: ['view', 'create', 'edit', 'manage'],
  settings: ['view'],
  auditLogs: ['view'],
};

const IT_SUPPORT_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  technicalSupport: ['view', 'create', 'edit', 'manage'],
  monitoring: ['view'],
  settings: ['view', 'edit'],
  auditLogs: ['view'],
};

const DOCTOR_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  reception: ['view'],
  appointments: ['view'],
  patients: ['view'],
  emr: ['view', 'create', 'edit'],
  doctorWorkspace: ['view', 'create', 'edit', 'manage'],
  sessions: ['view', 'create', 'edit'],
  documentation: ['view', 'create', 'edit'],
  settings: ['view'],
};

const DOCTOR_ASSISTANT_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  reception: ['view'],
  appointments: ['view', 'create', 'edit'],
  patients: ['view'],
  emr: ['view', 'create', 'edit'],
  doctorWorkspace: ['view', 'create', 'edit'],
  sessions: ['view', 'create', 'edit'],
  documentation: ['view', 'create', 'edit'],
  settings: ['view'],
};

const ACCOUNTANT_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  cashier: ['view'],
  custody: ['view'],
  invoices: ['view', 'create', 'edit', 'export', 'manage'],
  financialReports: ['view', 'export'],
  settings: ['view'],
};

const CASHIER_PERMISSIONS: PermissionOverrides = {
  dashboard: ['view'],
  cashier: ['view', 'create', 'edit', 'manage'],
  custody: ['view', 'create', 'edit'],
  invoices: ['view', 'create', 'edit', 'export'],
  settings: ['view'],
};

const ROLE_DEFAULTS: Record<UserRole, PermissionOverrides> = {
  owner: OWNER_PERMISSIONS,
  admin: ADMIN_PERMISSIONS,
  cashier: CASHIER_PERMISSIONS,
  receptionist: RECEPTIONIST_PERMISSIONS,
  therapist: THERAPIST_PERMISSIONS,
  hr: HR_PERMISSIONS,
  it_support: IT_SUPPORT_PERMISSIONS,
  doctor: DOCTOR_PERMISSIONS,
  doctor_assistant: DOCTOR_ASSISTANT_PERMISSIONS,
  accountant: ACCOUNTANT_PERMISSIONS,
};

/** Default template for an existing role. Never mutates the stored template. */
export function defaultPermissionsForRole(role: UserRole): PermissionOverrides {
  return { ...ROLE_DEFAULTS[role] };
}

/**
 * Effective permissions. Owner always retains full authority; stored overrides
 * can never reduce it. For other roles an explicit override replaces that
 * module's default actions.
 */
export function effectivePermissions(
  role: UserRole,
  overrides?: PermissionOverrides | null
): PermissionOverrides {
  if (role === 'owner') return { ...OWNER_PERMISSIONS };
  const base = defaultPermissionsForRole(role);
  if (!overrides) return base;
  for (const module of PERMISSION_MODULES) {
    if (overrides[module] !== undefined) base[module] = overrides[module];
  }
  return base;
}

export function hasPermission(
  role: UserRole,
  overrides: PermissionOverrides | null | undefined,
  module: PermissionModule,
  action: PermissionAction
): boolean {
  return (effectivePermissions(role, overrides)[module] ?? []).includes(action);
}

/** An actor may only grant actions they personally hold, unless they are Owner. */
export function isDelegatableBy(
  actor: PermissionActor,
  module: PermissionModule,
  action: PermissionAction
): boolean {
  if (actor.role === 'owner') return true;
  return hasPermission(actor.role, actor.permissions, module, action);
}

/**
 * Delegation boundary check for permission management.
 * Owner is protected, self-granting is forbidden, and Admin must hold the
 * explicit permission-management grant before touching another account.
 */
export function canModifyUserPermissions(
  actor: PermissionActor,
  target: Pick<PermissionActor, 'id' | 'role'>,
  requested: PermissionOverrides
): boolean {
  if (target.role === 'owner') return false;
  if (actor.id === target.id) return false;
  if (actor.role === 'owner') return true;
  if (!hasPermission(actor.role, actor.permissions, 'rolesPermissions', 'manage')) {
    return false;
  }
  for (const module of PERMISSION_MODULES) {
    for (const action of requested[module] ?? []) {
      if (!isDelegatableBy(actor, module, action)) return false;
    }
  }
  return true;
}

/** Role escalation / Owner protection guard, independent of stored role lists. */
export function canAssignRole(actorRole: UserRole, nextRole: UserRole): boolean {
  if (actorRole !== 'owner') return false;
  return nextRole !== 'owner';
}

const ROLE_PERMISSION_CHANGE_ACTIONS = new Set<AuditLogEntry['action']>([
  'user_create',
  'role_change',
  'permission_change',
  'permission_grant',
  'permission_revoke',
]);

/**
 * Narrow feed for the Staff & Roles page. Generic `access_denied` records are
 * security events and must not appear under role/permission changes.
 */
export function isRolePermissionChangeAudit(
  log: Pick<AuditLogEntry, 'entityType' | 'action'>
): boolean {
  return (
    ['user', 'role', 'rbac'].includes(log.entityType) &&
    ROLE_PERMISSION_CHANGE_ACTIONS.has(log.action)
  );
}
