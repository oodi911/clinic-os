import test from 'node:test';
import assert from 'node:assert/strict';
import type { UserRole } from '../types/clinic.ts';
import {
  PERMISSION_ACTIONS,
  PERMISSION_MODULES,
  canAssignRole,
  canModifyUserPermissions,
  defaultPermissionsForRole,
  effectivePermissions,
  hasPermission,
  isDelegatableBy,
  isRolePermissionChangeAudit,
  type PermissionActor,
  type PermissionOverrides,
} from './permissions.ts';

const actor = (
  id: string,
  role: UserRole,
  permissions?: PermissionOverrides
): PermissionActor => ({ id, role, permissions });

test('owner holds every permission and stored overrides cannot reduce it', () => {
  const owner = effectivePermissions('owner', { cashier: [], staff: [] });
  for (const module of PERMISSION_MODULES) {
    assert.deepEqual(owner[module], PERMISSION_ACTIONS);
  }
  assert.equal(canAssignRole('owner', 'admin'), true);
  assert.equal(canAssignRole('owner', 'owner'), false);
  assert.equal(canAssignRole('admin', 'admin'), false);
});

test('existing role defaults preserve current operational boundaries', () => {
  const admin = defaultPermissionsForRole('admin');
  const receptionist = defaultPermissionsForRole('receptionist');
  const therapist = defaultPermissionsForRole('therapist');

  assert.equal(hasPermission('admin', null, 'financialReports', 'view'), true);
  assert.equal(hasPermission('admin', null, 'staff', 'view'), false);
  assert.equal(hasPermission('admin', null, 'rolesPermissions', 'manage'), false);

  assert.equal(hasPermission('receptionist', null, 'cashier', 'create'), true);
  assert.equal(hasPermission('receptionist', null, 'emr', 'edit'), false);
  assert.equal(hasPermission('receptionist', null, 'doctorWorkspace', 'view'), false);

  assert.equal(hasPermission('therapist', null, 'doctorWorkspace', 'edit'), true);
  assert.equal(hasPermission('therapist', null, 'cashier', 'view'), false);
  assert.equal(hasPermission('therapist', null, 'financialReports', 'view'), false);

  // Defaults are copied, never shared/mutable across callers.
  admin.cashier = [];
  assert.equal(hasPermission('admin', null, 'cashier', 'view'), true);
  assert.ok(receptionist.reception && therapist.sessions);
});

test('delegation cannot exceed the actor own authority', () => {
  const owner = actor('usr-owner', 'owner');
  const admin = actor('usr-admin', 'admin');
  const target = { id: 'usr-target', role: 'receptionist' as UserRole };

  assert.equal(
    canModifyUserPermissions(owner, target, { cashier: ['manage'] }),
    true
  );
  assert.equal(
    canModifyUserPermissions(owner, { id: 'x', role: 'owner' }, { cashier: ['view'] }),
    false
  );
  assert.equal(
    canModifyUserPermissions(owner, { id: 'usr-owner', role: 'admin' }, { cashier: ['view'] }),
    false
  );
  assert.equal(
    canModifyUserPermissions(admin, target, { cashier: ['view'] }),
    false
  );

  const delegatedAdmin = actor('usr-admin', 'admin', {
    rolesPermissions: ['manage'],
    cashier: ['view', 'create'],
  });
  assert.equal(
    canModifyUserPermissions(delegatedAdmin, target, { cashier: ['view'] }),
    true
  );
  assert.equal(
    isDelegatableBy(delegatedAdmin, 'cashier', 'manage'),
    false
  );
  assert.equal(
    canModifyUserPermissions(delegatedAdmin, target, { cashier: ['manage'] }),
    false
  );
  assert.equal(
    canModifyUserPermissions(delegatedAdmin, target, { staff: ['manage'] }),
    false
  );
  assert.equal(
    canModifyUserPermissions(delegatedAdmin, { id: 'usr-admin', role: 'receptionist' }, {}),
    false
  );
});

test('role and permission feed excludes security events and password events', () => {
  assert.equal(
    isRolePermissionChangeAudit({ entityType: 'rbac', action: 'access_denied' }),
    false
  );
  assert.equal(
    isRolePermissionChangeAudit({ entityType: 'auth', action: 'password_reset' }),
    false
  );
  assert.equal(
    isRolePermissionChangeAudit({ entityType: 'auth', action: 'password_change' }),
    false
  );
  assert.equal(
    isRolePermissionChangeAudit({ entityType: 'user', action: 'user_create' }),
    true
  );
  assert.equal(
    isRolePermissionChangeAudit({ entityType: 'role', action: 'role_change' }),
    true
  );
  assert.equal(
    isRolePermissionChangeAudit({ entityType: 'rbac', action: 'permission_change' }),
    true
  );
  assert.equal(
    isRolePermissionChangeAudit({ entityType: 'rbac', action: 'permission_grant' }),
    true
  );
  assert.equal(
    isRolePermissionChangeAudit({ entityType: 'rbac', action: 'permission_revoke' }),
    true
  );
});
