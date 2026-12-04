import express from 'express';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type {
  AuthUser,
  CashHandover,
  ClinicSettings,
  CurrencyCode,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PendingSyncOperation,
  RefundChannel,
  StaffUser,
  TechnicalIssue,
  TechnicalIssueStatus,
  TreatmentPlan,
  UserRole,
} from './src/types/clinic.ts';
import {
  ClinicDatabase,
  getClinicDatabase,
  sanitizeLogString,
  verifyPassword,
} from './server/database.ts';
import { isDemoAccountIdentity } from './server/demoAccounts.ts';
import {
  canDelegatePermissions,
  projectPatientForRole,
  validateUserCreation,
  validateUserRoleChange,
} from './server/authorization.ts';
import {
  canModifyUserPermissions,
  hasPermission,
  PERMISSION_ACTIONS,
  PERMISSION_MODULES,
  type PermissionAction,
  type PermissionOverrides,
} from './src/utils/permissions.ts';
import {
  canCollectPayments,
  getPaymentErrorMessage,
  projectClinicSettingsForRole,
  resolveCustodyCurrency,
  resolveEmployeeId,
} from './src/utils/clinicLogic.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE_NAME = 'clinic_os_session';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 8;
// Production HTTPS gets Secure by default; local HTTP stays usable.
// SESSION_COOKIE_SECURE=true can opt in; =false can explicitly opt out.
const SESSION_COOKIE_SECURE =
  process.env.SESSION_COOKIE_SECURE === 'true' ||
  (IS_PROD && process.env.SESSION_COOKIE_SECURE !== 'false');

interface AuthenticatedRequest extends express.Request {
  clinicUser?: AuthUser;
  clinicSessionId?: string;
}

function parseCookies(headerValue: string | undefined): Record<string, string> {
  if (!headerValue) return {};
  const result: Record<string, string> = {};
  for (const part of headerValue.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = decodeURIComponent(part.slice(0, eqIdx).trim());
    const val = decodeURIComponent(part.slice(eqIdx + 1).trim());
    if (key) result[key] = val;
  }
  return result;
}

function extractSessionToken(req: express.Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim() || null;
  }
  return null;
}

export function setSessionCookie(
  res: express.Response,
  sessionId: string,
  secure = SESSION_COOKIE_SECURE
): void {
  const attributes = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${60 * 60 * 12}`,
    ...(secure ? ['Secure'] : []),
  ];
  res.setHeader('Set-Cookie', attributes.join('; '));
}

export function clearSessionCookie(res: express.Response, secure = SESSION_COOKIE_SECURE): void {
  res.setHeader(
    'Set-Cookie',
    [
      `${SESSION_COOKIE_NAME}=`,
      'HttpOnly',
      'SameSite=Lax',
      'Path=/',
      'Max-Age=0',
      ...(secure ? ['Secure'] : []),
    ].join('; ')
  );
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function recordServerMonitoringIssue(database: ClinicDatabase, params: {
  category: TechnicalIssue['category'];
  severity: TechnicalIssue['severity'];
  module: string;
  description: string;
  errorCode: string;
  deviceId?: string;
}): void {
  try {
    database.upsertTechnicalIssue({
      id: createId('iss'),
      timestamp: new Date().toISOString(),
      category: params.category,
      severity: params.severity,
      module: sanitizeLogString(params.module),
      description: sanitizeLogString(params.description),
      errorCode: sanitizeLogString(params.errorCode),
      status: 'Open',
      assignee: 'Clinic Admin',
      resolutionNotes: '',
      deviceId: params.deviceId,
    });
  } catch {
    // non-fatal telemetry fallback
  }
}

function requireAuth(database: ClinicDatabase) {
  return (
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void => {
  const token = extractSessionToken(req);
  if (!token) {
    res.status(401).json({
      ok: false,
      errorCode: 'ERR_AUTH_REQUIRED',
      error: 'Authentication session required.',
    });
    return;
  }
  const session = database.getSessionUser(token);
  if (!session) {
    clearSessionCookie(res);
    res.status(401).json({
      ok: false,
      errorCode: 'ERR_SESSION_INVALID',
      error: 'Session expired or invalid. Please sign in again.',
    });
    return;
  }
  if (
    session.user.mustChangePassword &&
    !['/api/auth/change-password', '/api/auth/logout', '/api/auth/session'].includes(req.path)
  ) {
    res.status(403).json({
      ok: false,
      errorCode: 'ERR_PASSWORD_CHANGE_REQUIRED',
      error: 'A temporary password must be changed before using Clinic OS.',
    });
    return;
  }
  req.clinicUser = session.user;
  req.clinicSessionId = session.sessionId;
  next();
  };
}

function requireRole(database: ClinicDatabase, ...allowedRoles: UserRole[]) {
  return (
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void => {
    const user = req.clinicUser;
    if (!user) {
      res.status(401).json({
        ok: false,
        errorCode: 'ERR_AUTH_REQUIRED',
        error: 'Authentication required.',
      });
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      const deviceId =
        typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id']
          : 'server-api';
      database.appendAuditLog({
        id: createId('aud'),
        timestamp: new Date().toISOString(),
        actor: user.displayName,
        actorRole: user.role,
        deviceId,
        entityType: 'rbac',
        entityId: req.path,
        action: 'access_denied',
        summary: `Blocked unauthorized ${req.method} ${req.path} attempt by role ${user.role}`,
        result: 'Failure',
        errorCode: 'ERR_FORBIDDEN_ROLE',
      });
      recordServerMonitoringIssue(database, {
        category: 'Auth',
        severity: 'High',
        module: `RBAC:${req.path}`,
        description: `Unauthorized role ${user.role} blocked from ${req.method} ${req.path}`,
        errorCode: 'ERR_FORBIDDEN_ROLE',
        deviceId,
      });
      res.status(403).json({
        ok: false,
        errorCode: 'ERR_FORBIDDEN_ROLE',
        error: `Role '${user.role}' is not authorized to perform this action.`,
      });
      return;
    }
    next();
  };
}

/**
 * Explicit collection-rights gate. Owners/receptionists are implicit; Admins
 * need a per-user grant stored in clinic settings. Role-only middleware is not
 * sufficient, so every money-touching endpoint stacks this after requireRole.
 */
function requireCollectPermission(database: ClinicDatabase) {
  return (
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void => {
    const user = req.clinicUser;
    if (!user) {
      res.status(401).json({
        ok: false,
        errorCode: 'ERR_AUTH_REQUIRED',
        error: 'Authentication required.',
      });
      return;
    }
    const permission = database.getClinicSettings().paymentPermissions;
    if (!canCollectPayments(user.role, permission, user.id)) {
      const deviceId =
        typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id']
          : 'server-api';
      database.appendAuditLog({
        id: createId('aud'),
        timestamp: new Date().toISOString(),
        actor: user.displayName,
        actorRole: user.role,
        deviceId,
        entityType: 'rbac',
        entityId: req.path,
        action: 'access_denied',
        summary: `Blocked collection attempt without explicit permission by role ${user.role}`,
        result: 'Failure',
        errorCode: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
      });
      recordServerMonitoringIssue(database, {
        category: 'Auth',
        severity: 'High',
        module: `RBAC:${req.path}`,
        description: `Role ${user.role} lacks explicit collection permission for ${req.method} ${req.path}`,
        errorCode: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
        deviceId,
      });
      res.status(403).json({
        ok: false,
        errorCode: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
        error: 'Explicit collection permission is required for this action.',
      });
      return;
    }
    next();
  };
}

function mapDomainErrorStatus(code: string): number {
  if (code === 'ERR_INVALID_CURRENT_PASSWORD') return 401;
  if (
    code === 'ERR_PASSWORD_CHANGE_REQUIRED' ||
    code === 'ERR_PASSWORD_REUSE' ||
    code === 'ERR_SELF_PASSWORD_RESET'
  ) {
    return 409;
  }
  if (
    code === 'ERR_INVOICE_NOT_FOUND' ||
    code === 'ERR_CUSTODY_ACCOUNT_NOT_FOUND' ||
    code === 'ERR_COLLECTION_REQUEST_NOT_FOUND' ||
    code === 'ERR_SESSION_NOT_FOUND' ||
    code === 'ERR_PAYMENT_NOT_FOUND' ||
    code === 'ERR_PAYMENT_METHOD_NOT_FOUND'
  ) {
    return 404;
  }
  if (code.startsWith('ERR_FORBIDDEN')) {
    return 403;
  }
  if (code.startsWith('ERR_')) {
    return 400;
  }
  return 500;
}

function parsePermissionsInput(value: unknown): PermissionOverrides {
  if (!value || typeof value !== 'object') return {};
  const input = value as Record<string, unknown>;
  const result: PermissionOverrides = {};
  for (const module of PERMISSION_MODULES) {
    const raw = input[module];
    if (!Array.isArray(raw)) continue;
    const actions = raw.filter((action): action is PermissionAction =>
      PERMISSION_ACTIONS.includes(action as PermissionAction)
    );
    if (actions.length > 0) result[module] = actions;
  }
  return result;
}

export function createClinicApp(database: ClinicDatabase = getClinicDatabase()) {
  const clinicDb = database;
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  // Health Check
  app.get('/api/health', (_req, res) => {
    const dbHealth = clinicDb.checkHealth();
    res.status(dbHealth.ok ? 200 : 503).json({
      ok: dbHealth.ok,
      sqliteOk: dbHealth.sqliteOk,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Public staff list for quick-fill convenience (usernames/roles only, NO passwords)
  app.get('/api/auth/demo-accounts', (_req, res) => {
    if (!clinicDb.demoAccountsEnabled) {
      res.status(404).json({ ok: false, errorCode: 'ERR_DEMO_MODE_DISABLED' });
      return;
    }
    res.json({
      ok: true,
      accounts: clinicDb.listDemoAccounts(),
    });
  });

  // Real Password-Verified Authentication
  app.post('/api/auth/login', (req, res) => {
    const body = req.body as { username?: string; password?: string };
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const deviceId =
      typeof req.headers['x-device-id'] === 'string'
        ? req.headers['x-device-id']
        : 'web-client';

    if (!username || !password) {
      res.status(400).json({
        ok: false,
        errorCode: 'ERR_CREDENTIALS_REQUIRED',
        error: 'Username and password are required.',
      });
      return;
    }

    // Persistent server-side throttle shared across processes/instances.
    // Hash the normalized username so raw usernames are not stored.
    const rateKey = crypto
      .createHash('sha256')
      .update(`clinic-login:${username}`)
      .digest('hex');

    if (clinicDb.isLoginRateLimited(rateKey, LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS)) {
      res.status(429).json({
        ok: false,
        errorCode: 'ERR_LOGIN_RATE_LIMITED',
        error: 'Too many failed sign-in attempts. Please try again later.',
      });
      return;
    }

    const row = clinicDb.getUserByUsername(username);
    const isDisabledDemoAccount =
      row !== null &&
      !clinicDb.demoAccountsEnabled &&
      isDemoAccountIdentity(row);
    if (!row || isDisabledDemoAccount || !verifyPassword(password, row.password_hash)) {
      clinicDb.recordLoginFailure(rateKey, LOGIN_WINDOW_MS);
      clinicDb.appendAuditLog({
        id: createId('aud'),
        timestamp: new Date().toISOString(),
        actor: sanitizeLogString(username || 'unknown'),
        actorRole: 'system',
        deviceId,
        entityType: 'auth',
        entityId: sanitizeLogString(username || 'unknown'),
        action: 'login',
        summary: `Failed sign-in attempt for username ${sanitizeLogString(username)}`,
        result: 'Failure',
        errorCode: 'ERR_INVALID_CREDENTIALS',
      });
      recordServerMonitoringIssue(clinicDb, {
        category: 'Auth',
        severity: 'Medium',
        module: 'POST /api/auth/login',
        description: `Rejected invalid login credentials for user ${sanitizeLogString(username)}`,
        errorCode: 'ERR_INVALID_CREDENTIALS',
        deviceId,
      });
      res.status(401).json({
        ok: false,
        errorCode: 'ERR_INVALID_CREDENTIALS',
        error: 'Invalid username or password.',
      });
      return;
    }

    clinicDb.clearLoginFailures(rateKey);

    const user = clinicDb.mapUserRow(row);
    const session = clinicDb.createSession(user.id);
    setSessionCookie(res, session.sessionId);

    clinicDb.appendAuditLog({
      id: createId('aud'),
      timestamp: new Date().toISOString(),
      actor: user.displayName,
      actorRole: user.role,
      deviceId,
      entityType: 'auth',
      entityId: user.id,
      action: 'login',
      summary: `Authenticated session started for ${user.displayName} (${user.role})`,
      result: 'Success',
    });

    res.json({
      ok: true,
      session: {
        sessionId: session.sessionId,
        expiresAt: session.expiresAt,
        user,
      },
    });
  });

  app.get('/api/auth/session', (req: AuthenticatedRequest, res) => {
    const token = extractSessionToken(req);
    if (!token) {
      res.status(401).json({ ok: false, errorCode: 'ERR_AUTH_REQUIRED' });
      return;
    }
    const session = clinicDb.getSessionUser(token);
    if (!session) {
      clearSessionCookie(res);
      res.status(401).json({ ok: false, errorCode: 'ERR_SESSION_INVALID' });
      return;
    }
    res.json({
      ok: true,
      session,
    });
  });

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
    const token = extractSessionToken(req);
    const deviceId =
      typeof req.headers['x-device-id'] === 'string'
        ? req.headers['x-device-id']
        : 'web-client';
    if (token) {
      const session = clinicDb.getSessionUser(token);
      if (session) {
        clinicDb.appendAuditLog({
          id: createId('aud'),
          timestamp: new Date().toISOString(),
          actor: session.user.displayName,
          actorRole: session.user.role,
          deviceId,
          entityType: 'auth',
          entityId: session.user.id,
          action: 'logout',
          summary: `Signed out ${session.user.displayName}`,
          result: 'Success',
        });
      }
      clinicDb.deleteSession(token);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // Temporary-password enforcement. The session is kept alive, but every other
  // authenticated route is blocked by requireAuth until this succeeds.
  app.post('/api/auth/change-password', requireAuth(clinicDb), (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const body = req.body as {
      currentPassword?: string;
      newPassword?: string;
      deviceId?: string;
    };
    try {
      const result = clinicDb.changeUserPassword({
        userId: user.id,
        currentPassword: String(body.currentPassword ?? ''),
        newPassword: String(body.newPassword ?? ''),
        deviceId: body.deviceId || 'web-client',
      });
      setSessionCookie(res, result.sessionId);
      res.json({ ok: true, session: result });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_PASSWORD_CHANGE_FAILED';
      res.status(mapDomainErrorStatus(code)).json({
        ok: false,
        errorCode: code,
        error: code,
      });
    }
  });

  // Role-Filtered Authoritative Clinic Snapshot
  app.get(
    '/api/sync/state',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const state = clinicDb.getFullState(user);
      res.json({
        ok: true,
        ...state,
      });
    }
  );

  // Bidirectional Offline Sync Push
  app.post(
    '/api/sync/push',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        operations?: PendingSyncOperation[];
      };
      const deviceId = body?.deviceId || 'unknown-device';
      const operations = Array.isArray(body?.operations) ? body.operations : [];

      const results = clinicDb.pushSyncOperations({
        actor: user,
        deviceId,
        operations,
      });

      res.json({
        ok: true,
        syncedAt: new Date().toISOString(),
        results,
      });
    }
  );

  // Patient Update / Registration
  app.put(
    '/api/patients/:id',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as { patient?: Patient; deviceId?: string } | Patient;
      const patient =
        body && typeof body === 'object' && 'patient' in body && body.patient
          ? body.patient
          : (body as Patient);
      const deviceId =
        body && typeof body === 'object' && 'deviceId' in body && body.deviceId
          ? body.deviceId
          : 'web-client';
      if (!patient?.id || patient.id !== req.params.id) {
        res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_PATIENT' });
        return;
      }
      try {
        const saved = clinicDb.upsertPatient({ actor: user, deviceId, patient });
        res.json({
          ok: true,
          patient: projectPatientForRole(saved, user),
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PATIENT_UPDATE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code });
      }
    }
  );

  // Versioned Treatment Plans
  app.post(
    '/api/plans',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'therapist', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        plan?: TreatmentPlan;
        changeSummary?: string;
        deviceId?: string;
      };
      if (!body?.plan?.id) {
        res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_PLAN' });
        return;
      }
      try {
        const result = clinicDb.saveTreatmentPlanWithVersionAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          plan: body.plan,
          changeSummary: body.changeSummary || 'Initial treatment plan baseline',
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PLAN_SAVE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  app.put(
    '/api/plans/:id',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'therapist', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        plan?: TreatmentPlan;
        changeSummary?: string;
        deviceId?: string;
      };
      if (!body?.plan?.id || body.plan.id !== req.params.id) {
        res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_PLAN' });
        return;
      }
      try {
        const result = clinicDb.saveTreatmentPlanWithVersionAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          plan: body.plan,
          changeSummary: String(body.changeSummary ?? ''),
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PLAN_SAVE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  // Configurable Payment Methods (Read: all auth, Write: STRICTLY Super Admin / Owner Only)
  app.get('/api/payment-methods', requireAuth(clinicDb), (_req, res) => {
    res.json({ ok: true, paymentMethods: clinicDb.listPaymentMethods() });
  });

  app.post(
    '/api/payment-methods',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      if (user.role !== 'owner') {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
          error: 'Only Super Admin (Owner) can manage payment methods.',
        });
        return;
      }
      const body = req.body as {
        method?: Partial<PaymentMethodConfig> & { code: string; nameEn: string; nameAr: string };
        deviceId?: string;
      };
      if (!body?.method) {
        res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_PAYMENT_METHOD' });
        return;
      }
      try {
        const method = clinicDb.savePaymentMethod({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          method: body.method,
        });
        res.json({ ok: true, method });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PAYMENT_METHOD_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  app.put(
    '/api/payment-methods/:id',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      if (user.role !== 'owner') {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
          error: 'Only Super Admin (Owner) can update payment methods.',
        });
        return;
      }
      const body = req.body as {
        method?: Partial<PaymentMethodConfig> & { code: string; nameEn: string; nameAr: string };
        deviceId?: string;
      };
      if (!body?.method) {
        res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_PAYMENT_METHOD' });
        return;
      }
      try {
        const method = clinicDb.savePaymentMethod({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          method: { ...body.method, id: req.params.id },
        });
        res.json({ ok: true, method });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PAYMENT_METHOD_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  app.patch(
    '/api/payment-methods/:id/toggle',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      if (user.role !== 'owner') {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
          error: 'Only Super Admin (Owner) can toggle payment methods.',
        });
        return;
      }
      const body = req.body as { isActive?: boolean; deviceId?: string };
      try {
        const method = clinicDb.togglePaymentMethod({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          id: req.params.id,
          isActive: Boolean(body.isActive),
        });
        res.json({ ok: true, method });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PAYMENT_METHOD_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  app.delete(
    '/api/payment-methods/:id',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      if (user.role !== 'owner') {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
          error: 'Only Super Admin (Owner) can delete payment methods.',
        });
        return;
      }
      try {
        clinicDb.deletePaymentMethod({
          actor: user,
          deviceId:
            typeof req.headers['x-device-id'] === 'string'
              ? req.headers['x-device-id']
              : 'web-client',
          id: req.params.id,
        });
        res.json({ ok: true });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PAYMENT_METHOD_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  // Invoice Manual Discount
  app.post(
    '/api/invoices/:id/discount',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'receptionist'),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        discountType?: 'fixed' | 'percent';
        discountValue?: number;
        reason?: string;
        deviceId?: string;
      };
      try {
        const invoice = clinicDb.applyInvoiceDiscountAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          invoiceId: req.params.id,
          discountType: body.discountType === 'percent' ? 'percent' : 'fixed',
          discountValue: Number(body.discountValue ?? 0),
          reason: String(body.reason ?? ''),
        });
        res.json({ ok: true, invoice });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_DISCOUNT_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  // Atomic Split Payment Settlement
  app.post(
    '/api/payments/split',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'receptionist'),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        invoiceId?: string;
        patientId?: string;
        allocations?: PaymentAllocation[];
        notes?: string;
        idempotencyKey?: string;
      };
      try {
        const result = clinicDb.recordSplitPaymentAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          invoiceId: String(body.invoiceId ?? ''),
          patientId: String(body.patientId ?? ''),
          allocations: Array.isArray(body.allocations) ? body.allocations : [],
          notes: String(body.notes ?? ''),
          idempotencyKey:
            String(body.idempotencyKey || '') || createId('idem-split'),
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PAYMENT_FAILED';
        recordServerMonitoringIssue(clinicDb, {
          category: 'Financial',
          severity: 'High',
          module: 'POST /api/payments/split',
          description: `Split payment atomic commit rejected: ${code}`,
          errorCode: code,
          deviceId: body.deviceId,
        });
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: getPaymentErrorMessage(code),
        });
      }
    }
  );

  // Receipt Reprint Logging & ESC/POS Bridge
  app.post(
    '/api/receipts/:txId/reprint',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'receptionist'),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as { deviceId?: string };
      try {
        const transaction = clinicDb.recordReceiptReprintAtomic({
          actor: user,
          deviceId: body?.deviceId || 'web-client',
          txId: req.params.txId,
        });
        res.json({ ok: true, transaction });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_REPRINT_FAILED';
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  app.post(
    '/api/printer/escpos',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'receptionist'),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        txId?: string;
        isTest?: boolean;
        deviceId?: string;
      };
      const payload = clinicDb.generateEscPosPayload({
        actor: user,
        deviceId: body?.deviceId || 'web-client',
        txId: body?.txId,
        isTest: Boolean(body?.isTest),
      });
      res.json({ ok: true, ...payload });
    }
  );

  // Atomic Payment Collection (Owner, Clinic Admin & Receptionist Only)
  app.post(
    '/api/payments',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'receptionist'),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        invoiceId?: string;
        patientId?: string;
        amount?: number;
        method?: PaymentMethod;
        notes?: string;
        idempotencyKey?: string;
        clientTxId?: string;
      };

      try {
        const result = clinicDb.recordPaymentAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          invoiceId: String(body.invoiceId ?? ''),
          patientId: String(body.patientId ?? ''),
          amount: Number(body.amount ?? 0),
          method: (body.method ?? 'Cash') as PaymentMethod,
          notes: String(body.notes ?? ''),
          idempotencyKey:
            String(body.idempotencyKey || '') || createId('idem-pay'),
          clientTxId: body.clientTxId,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PAYMENT_FAILED';
        recordServerMonitoringIssue(clinicDb, {
          category: 'Financial',
          severity: 'High',
          module: 'POST /api/payments',
          description: `Payment atomic commit rejected: ${code}`,
          errorCode: code,
          deviceId: body.deviceId,
        });
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: getPaymentErrorMessage(code),
        });
      }
    }
  );

  // Atomic Refund Settlement: Option A (Cash -> Drawer Deduction) | Option B (InstaPay -> Mandatory Proof)
  app.post(
    '/api/refunds',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'receptionist'),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        invoiceId?: string;
        patientId?: string;
        amount?: number;
        refundChannel?: RefundChannel;
        notes?: string;
        idempotencyKey?: string;
        linkedPaymentId?: string;
        proofAttachment?: {
          id: string;
          fileName: string;
          mimeType: string;
          dataUrl: string;
          fileSize: string;
        };
      };

      try {
        const result = clinicDb.issueRefundAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          invoiceId: String(body.invoiceId ?? ''),
          patientId: String(body.patientId ?? ''),
          amount: Number(body.amount ?? 0),
          refundChannel: body.refundChannel as RefundChannel,
          notes: String(body.notes ?? ''),
          idempotencyKey:
            String(body.idempotencyKey || '') || createId('idem-rfd'),
          linkedPaymentId: body.linkedPaymentId,
          proofAttachment: body.proofAttachment,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_REFUND_FAILED';
        recordServerMonitoringIssue(clinicDb, {
          category: 'Financial',
          severity: 'High',
          module: 'POST /api/refunds',
          description: `Refund atomic commit rejected: ${code}`,
          errorCode: code,
          deviceId: body.deviceId,
        });
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  // Open Shift Cash Drawer for Authenticated Owner/Admin/Receptionist
  app.post(
    '/api/custody/open',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'receptionist'),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        openingBalance?: number;
        currency?: CurrencyCode;
        deviceId?: string;
      };
      const employeeId = resolveEmployeeId(user.employeeId);
      const openingBalance = Math.max(
        0,
        Math.round(Number(body?.openingBalance ?? 0) * 100) / 100
      );
      const targetCurrency: CurrencyCode =
        body?.currency ?? clinicDb.getClinicSettings().activeCurrency ?? 'EGP';

      try {
        const account = clinicDb.inTransaction(() => {
          const state = clinicDb.getFullState(user);
          const existing = state.custodyAccounts.find(
            (a) =>
              a.employeeId === employeeId &&
              a.status === 'Open' &&
              resolveCustodyCurrency(a.currency) === targetCurrency
          );
          if (existing) {
            return existing;
          }
          const nowDate = new Date().toISOString().slice(0, 10);
          const created = {
            id: createId('cust'),
            employeeId,
            employeeName: user.displayName,
            role: user.title,
            date: nowDate,
            currency: targetCurrency,
            openingBalance,
            cashCollections: 0,
            cashRefunds: 0,
            cashReceivedFromHandover: 0,
            cashHandedOver: 0,
            actualCountedCash: null,
            status: 'Open' as const,
          };
          const now = new Date().toISOString();
          clinicDb.db
            .prepare(
              'INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)'
            )
            .run(created.id, JSON.stringify(created), now);
          clinicDb.appendAuditLog({
            id: createId('aud'),
            timestamp: now,
            actor: user.displayName,
            actorRole: user.role,
            deviceId: body?.deviceId || 'web-client',
            entityType: 'cash_custody',
            entityId: created.id,
            action: 'create',
            summary: `Opened ${targetCurrency} shift cash drawer (${openingBalance.toFixed(2)} ${targetCurrency} float)`,
            result: 'Success',
          });
          return created;
        });

        res.json({ ok: true, account });
      } catch (err) {
        const code =
          err instanceof Error ? err.message : 'ERR_CUSTODY_OPEN_FAILED';
        res.status(400).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  // Atomic Cash Custody Handover
  app.post(
    '/api/custody/handover',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'receptionist'),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        handover?: CashHandover;
        idempotencyKey?: string;
      };
      if (!body?.handover?.id) {
        res.status(400).json({
          ok: false,
          errorCode: 'ERR_INVALID_HANDOVER',
          error: 'Handover payload is required.',
        });
        return;
      }
      try {
        const result = clinicDb.recordHandoverAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          handover: body.handover,
          idempotencyKey:
            body.idempotencyKey || `handover:${body.handover.id}`,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_HANDOVER_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  // Close Employee Cash Custody Drawer (Owner & Clinic Admin)
  app.post(
    '/api/custody/close',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        accountId?: string;
        actualCountedCash?: number;
      };
      try {
        const account = clinicDb.closeCustodyAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          accountId: String(body.accountId ?? ''),
          actualCountedCash: Number(body.actualCountedCash ?? 0),
        });
        res.json({ ok: true, account });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_CLOSE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  // Collection Requests: clinical-to-reception hand-off notes. They are not
  // invoices, payments, or revenue; no financial record is created here.
  app.get(
    '/api/collection-requests',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      res.json({
        ok: true,
        requests: clinicDb.listCollectionRequestsForActor(req.clinicUser!),
      });
    }
  );

  app.post(
    '/api/collection-requests',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'therapist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        sessionId?: string;
        amountDue?: number;
        note?: string;
        idempotencyKey?: string;
      };
      try {
        const result = clinicDb.createCollectionRequestAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          sessionId: String(body.sessionId ?? ''),
          amountDue: Number(body.amountDue ?? 0),
          note: String(body.note ?? ''),
          idempotencyKey: body.idempotencyKey,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_COLLECTION_REQUEST_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/collection-requests/:id/fulfil',
    requireAuth(clinicDb),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        paymentTransactionId?: string;
        idempotencyKey?: string;
      };
      try {
        const result = clinicDb.resolveCollectionRequestAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          requestId: req.params.id,
          action: 'fulfil',
          paymentTransactionId: body.paymentTransactionId,
          idempotencyKey:
            body.idempotencyKey || `fulfil:${req.params.id}:${user.id}`,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_COLLECTION_REQUEST_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/collection-requests/:id/cancel',
    requireAuth(clinicDb),
    requireCollectPermission(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as { deviceId?: string; idempotencyKey?: string };
      try {
        const result = clinicDb.resolveCollectionRequestAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          requestId: req.params.id,
          action: 'cancel',
          idempotencyKey:
            body.idempotencyKey || `cancel:${req.params.id}:${user.id}`,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_COLLECTION_REQUEST_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  // Clinic Settings (Owner: full control; Admin: clinic operations & printer, blocked from discountPolicy & activeCurrency)
  app.put(
    '/api/settings',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as Partial<ClinicSettings> & { deviceId?: string };
      const prev = clinicDb.getClinicSettings();

      const touchesDiscountPolicy =
        body.discountPolicy !== undefined &&
        JSON.stringify(body.discountPolicy) !== JSON.stringify(prev.discountPolicy);
      const touchesCurrency =
        body.activeCurrency !== undefined &&
        body.activeCurrency !== prev.activeCurrency;

      const touchesPaymentPermissions =
        body.paymentPermissions !== undefined &&
        JSON.stringify(body.paymentPermissions) !==
          JSON.stringify(prev.paymentPermissions);
      if (
        user.role !== 'owner' &&
        (touchesDiscountPolicy || touchesCurrency || touchesPaymentPermissions)
      ) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
          error: 'Only Super Admin (Owner) can modify discount policy, currency, or collection permissions.',
        });
        return;
      }

      const next: ClinicSettings = {
        id: 'clinic_default',
        selectedBodyModelId:
          body.selectedBodyModelId ?? prev.selectedBodyModelId,
        activeCurrency:
          user.role === 'owner'
            ? body.activeCurrency ?? prev.activeCurrency
            : prev.activeCurrency,
        paymentPermissions:
          user.role === 'owner' && body.paymentPermissions
            ? { ...(prev.paymentPermissions ?? { adminPaymentCollectorUserIds: [] }), ...body.paymentPermissions }
            : prev.paymentPermissions,
        enableLifestyleIntake:
          body.enableLifestyleIntake !== undefined
            ? body.enableLifestyleIntake
            : prev.enableLifestyleIntake,
        discountPolicy:
          user.role === 'owner' && body.discountPolicy
            ? { ...(prev.discountPolicy ?? {}), ...body.discountPolicy }
            : prev.discountPolicy,
        printerConfig: body.printerConfig
          ? { ...(prev.printerConfig ?? {}), ...body.printerConfig }
          : prev.printerConfig,
        updatedAt: new Date().toISOString(),
        updatedBy: user.displayName,
      };
      clinicDb.saveClinicSettings(next);
      const changedKeys = [
        ...(touchesDiscountPolicy ? ['discountPolicy'] : []),
        ...(touchesCurrency ? ['activeCurrency'] : []),
        ...(touchesPaymentPermissions ? ['paymentPermissions'] : []),
        ...(next.selectedBodyModelId !== prev.selectedBodyModelId
          ? ['selectedBodyModelId']
          : []),
        ...(next.enableLifestyleIntake !== prev.enableLifestyleIntake
          ? ['enableLifestyleIntake']
          : []),
        ...(JSON.stringify(next.printerConfig) !== JSON.stringify(prev.printerConfig)
          ? ['printerConfig']
          : []),
      ];
      const auditBase = {
        timestamp: next.updatedAt,
        actor: user.displayName,
        actorRole: user.role,
        deviceId: body.deviceId || 'web-client',
        entityId: next.id,
        result: 'Success' as const,
      };
      clinicDb.appendAuditLog({
        ...auditBase,
        id: createId('aud'),
        entityType: 'settings',
        action: 'update',
        summary: `Updated clinic settings (${changedKeys.join(', ') || 'no changes'})`,
        beforeValue: JSON.stringify({
          currency: prev.activeCurrency,
          discountPolicy: prev.discountPolicy,
          paymentPermissions: prev.paymentPermissions,
        }),
        afterValue: JSON.stringify({
          currency: next.activeCurrency,
          discountPolicy: next.discountPolicy,
          paymentPermissions: next.paymentPermissions,
        }),
      });
      if (touchesPaymentPermissions) {
        const beforeIds = prev.paymentPermissions?.adminPaymentCollectorUserIds ?? [];
        const afterIds = next.paymentPermissions?.adminPaymentCollectorUserIds ?? [];
        for (const id of afterIds.filter((item) => !beforeIds.includes(item))) {
          clinicDb.appendAuditLog({
            ...auditBase,
            id: createId('aud'),
            entityType: 'rbac',
            action: 'permission_grant',
            summary: `Granted payment collection permission to user ${id}`,
            afterValue: id,
          });
        }
        for (const id of beforeIds.filter((item) => !afterIds.includes(item))) {
          clinicDb.appendAuditLog({
            ...auditBase,
            id: createId('aud'),
            entityType: 'rbac',
            action: 'permission_revoke',
            summary: `Revoked payment collection permission from user ${id}`,
            beforeValue: id,
          });
        }
      }
      res.json({ ok: true, settings: next });
    }
  );

  // Technical Monitoring Endpoints
  app.get(
    '/api/monitoring/issues',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'it_support'),
    (_req, res) => {
      res.json({
        ok: true,
        issues: clinicDb.listTechnicalIssues(),
      });
    }
  );

  app.post(
    '/api/monitoring/issues',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const raw = req.body as { issue?: TechnicalIssue } | TechnicalIssue;
      const candidate =
        raw && typeof raw === 'object' && 'issue' in raw && raw.issue
          ? raw.issue
          : (raw as TechnicalIssue);
      if (!candidate?.id || !candidate?.description) {
        res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_ISSUE' });
        return;
      }
      clinicDb.upsertTechnicalIssue({
        ...candidate,
        module: sanitizeLogString(candidate.module || 'client'),
        description: sanitizeLogString(candidate.description),
        errorCode: sanitizeLogString(candidate.errorCode || 'ERR_CLIENT'),
        assignee: sanitizeLogString(candidate.assignee || 'Clinic Admin'),
        resolutionNotes: sanitizeLogString(candidate.resolutionNotes || ''),
      });
      res.json({ ok: true });
    }
  );

  app.patch(
    '/api/monitoring/issues/:id',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin', 'it_support'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const issueId = req.params.id;
      const body = req.body as {
        status?: TechnicalIssueStatus;
        assignee?: string;
        resolutionNotes?: string;
        deviceId?: string;
      };
      const all = clinicDb.listTechnicalIssues();
      const existing = all.find((i) => i.id === issueId);
      if (!existing) {
        res.status(404).json({ ok: false, errorCode: 'ERR_ISSUE_NOT_FOUND' });
        return;
      }
      const nextStatus = body.status ?? existing.status;
      const updated: TechnicalIssue = {
        ...existing,
        status: nextStatus,
        assignee:
          body.assignee !== undefined
            ? sanitizeLogString(body.assignee)
            : existing.assignee,
        resolutionNotes:
          body.resolutionNotes !== undefined
            ? sanitizeLogString(body.resolutionNotes)
            : existing.resolutionNotes,
        resolutionTimestamp:
          nextStatus === 'Resolved' || nextStatus === 'Closed'
            ? existing.resolutionTimestamp ?? new Date().toISOString()
            : undefined,
      };
      clinicDb.upsertTechnicalIssue(updated);
      clinicDb.appendAuditLog({
        id: createId('aud'),
        timestamp: new Date().toISOString(),
        actor: user.displayName,
        actorRole: user.role,
        deviceId: body.deviceId || 'web-client',
        entityType: 'technical_issue',
        entityId: issueId,
        action: 'issue_status_change',
        summary: `Updated technical issue ${issueId} status to ${nextStatus}`,
        beforeValue: existing.status,
        afterValue: nextStatus,
        result: 'Success',
      });
      res.json({ ok: true, issue: updated });
    }
  );

  // Staff & Role Administration. Creation and role changes are Owner-only;
  // reading the directory requires an explicit staff-view or permission grant.
  app.get(
    '/api/users',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      const mayView =
        hasPermission(actor.role, actor.permissions, 'staff', 'view') ||
        hasPermission(actor.role, actor.permissions, 'rolesPermissions', 'manage');
      if (!mayView) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_PERMISSION_DENIED',
          error: 'ERR_PERMISSION_DENIED',
        });
        return;
      }
      res.json({ ok: true, users: clinicDb.listUsers() });
    }
  );

  app.post(
    '/api/users',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      const body = req.body as {
        username?: string;
        displayName?: string;
        password?: string;
        role?: UserRole;
        employeeId?: string;
        therapistId?: string;
        title?: string;
        permissions?: PermissionOverrides;
        deviceId?: string;
      };
      const nextRole = String(body.role ?? '') as UserRole;
      const roleError = validateUserCreation(actor, nextRole);
      if (roleError) {
        res.status(403).json({ ok: false, errorCode: roleError, error: roleError });
        return;
      }
      try {
        const created = clinicDb.createStaffUser({
          actor,
          username: String(body.username ?? ''),
          displayName: String(body.displayName ?? ''),
          password: String(body.password ?? ''),
          role: nextRole,
          employeeId: body.employeeId,
          therapistId: body.therapistId,
          title: body.title,
          permissions: parsePermissionsInput(body.permissions),
          deviceId: body.deviceId || 'web-client',
        });
        res.json({ ok: true, user: created });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_USER_CREATE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.put(
    '/api/users/:id/role',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      const body = req.body as { role?: UserRole; deviceId?: string };
      const nextRole = String(body.role ?? '') as UserRole;
      const target = clinicDb.getUserById(req.params.id);
      if (!target) {
        res.status(404).json({ ok: false, errorCode: 'ERR_USER_NOT_FOUND' });
        return;
      }
      const roleError = validateUserRoleChange(
        actor,
        clinicDb.mapUserRow(target),
        nextRole
      );
      if (roleError) {
        res.status(403).json({ ok: false, errorCode: roleError, error: roleError });
        return;
      }
      try {
        const updated = clinicDb.updateStaffUserRole({
          actor,
          userId: target.id,
          nextRole,
          deviceId: body.deviceId || 'web-client',
        });
        res.json({ ok: true, user: updated });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_ROLE_CHANGE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.put(
    '/api/users/:id/permissions',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      if (!canDelegatePermissions(actor)) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_PERMISSION_DENIED',
          error: 'ERR_PERMISSION_DENIED',
        });
        return;
      }
      const target = clinicDb.getUserById(req.params.id);
      if (!target) {
        res.status(404).json({ ok: false, errorCode: 'ERR_USER_NOT_FOUND' });
        return;
      }
      const body = req.body as { permissions?: PermissionOverrides; deviceId?: string };
      const requested = parsePermissionsInput(body.permissions);
      if (
        !canModifyUserPermissions(
          actor,
          { id: target.id, role: target.role },
          requested
        )
      ) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_PERMISSION_DENIED',
          error: 'ERR_PERMISSION_DENIED',
        });
        return;
      }
      try {
        const updated = clinicDb.updateUserPermissions({
          actor,
          userId: target.id,
          permissions: requested,
          deviceId: body.deviceId || 'web-client',
        });
        res.json({ ok: true, user: updated });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PERMISSION_UPDATE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/users/:id/reset-password',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      const body = req.body as { password?: string; deviceId?: string };
      try {
        const updated = clinicDb.resetTemporaryPassword({
          actor,
          userId: req.params.id,
          password: String(body.password ?? ''),
          deviceId: body.deviceId || 'web-client',
        });
        res.json({ ok: true, user: updated });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PASSWORD_RESET_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  // Audit log viewer — reuses the role-filtered projection from the snapshot.
  app.get(
    '/api/audit-logs',
    requireAuth(clinicDb),
    requireRole(clinicDb, 'owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      res.json({ ok: true, auditLogs: clinicDb.getFullState(req.clinicUser!).auditLogs });
    }
  );

  app.get(
    '/api/settings',
    requireAuth(clinicDb),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      res.json({
        ok: true,
        settings: projectClinicSettingsForRole(clinicDb.getClinicSettings(), user.role),
      });
    }
  );

  return app;
}

export async function startServer() {
  const clinicDb = getClinicDatabase();
  const app = createClinicApp(clinicDb);
  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Clinic OS server listening on http://localhost:${PORT}`);
  });
}

const invokedPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : '';
if (invokedPath && import.meta.url === invokedPath) {
  void startServer().catch((err) => {
    console.error('Failed to start Clinic OS server:', err);
    process.exit(1);
  });
}
