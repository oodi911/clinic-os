import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AuthUser,
  CashCustodyAccount,
  CashHandover,
  ClinicSettings,
  CurrencyCode,
  FinancialMovement,
  Invoice,
  PaymentSettlement,
  PaymentTransaction,
  RefundRequest,
  PayrollRecord,
  Patient,
  PaymentAllocation,
  PaymentMethod,
  PaymentMethodConfig,
  PendingSyncOperation,
  RefundChannel,
  TechnicalIssue,
  TechnicalIssueStatus,
  TreatmentPlan,
  UserRole,
} from './src/types/clinic.ts';
import type { SessionDocumentationPayload } from './src/utils/sessionDocumentation.ts';
import type { PermissionOverrides } from './src/utils/permissions.ts';
import { hasPermission } from './src/utils/permissions.ts';
import {
  canUserCollectPayments,
  getPaymentErrorMessage,
} from './src/utils/clinicLogic.ts';
import {
  canAccessPlan,
  canDelegatePermissions,
  mergePatientUpdateForRole,
  projectPatientForRole,
} from './server/authorization.ts';
import {
  ClinicDatabase,
  clinicDb,
  sanitizeLogString,
  verifyPassword,
} from './server/database.ts';
import {
  createBackup,
  getBackupHealthSummary,
  listBackups,
  restoreBackup,
  verifyBackup,
} from './server/backup.ts';
import {
  createSwitchableClinicDatabase,
  DemoModeController,
} from './server/demoMode.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE_NAME = 'clinic_os_session';
const LOGIN_RATE_MAX_ATTEMPTS = 8;
const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;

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

function isSecureRequest(req: express.Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    if (proto.split(',')[0]?.trim().toLowerCase() === 'https') {
      return true;
    }
  }
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.toLowerCase().startsWith('https://')) {
    return true;
  }
  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer.toLowerCase().startsWith('https://')) {
    return true;
  }
  return false;
}

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0]!.trim();
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

function isTrustedOriginRequest(req: express.Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!host) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(host).split(',')[0]!.trim().toLowerCase();
    return originHost === expectedHost;
  } catch {
    return false;
  }
}

export function setSessionCookie(
  res: express.Response,
  sessionId: string,
  isSecure = IS_PROD
): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}`,
    'Path=/',
    'HttpOnly',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
    `Max-Age=${60 * 60 * 12}`,
  ];
  if (isSecure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: express.Response, isSecure = IS_PROD): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isValidIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function hashLoginRateKey(clientIp: string, username: string): string {
  return crypto
    .createHash('sha256')
    .update(`${clientIp}|${username.trim().toLowerCase()}`)
    .digest('hex');
}

function mapDomainErrorStatus(code: string): number {
  if (
    code === 'ERR_INVOICE_NOT_FOUND' ||
    code === 'ERR_CUSTODY_ACCOUNT_NOT_FOUND' ||
    code === 'ERR_PAYMENT_NOT_FOUND' ||
    code === 'ERR_PAYMENT_METHOD_NOT_FOUND' ||
    code === 'ERR_USER_NOT_FOUND' ||
    code === 'ERR_COLLECTION_REQUEST_NOT_FOUND' ||
    code === 'ERR_REFUND_REQUEST_NOT_FOUND' ||
    code === 'ERR_SESSION_NOT_FOUND' ||
    code === 'ERR_BACKUP_NOT_FOUND' ||
    code === 'ERR_PATIENT_NOT_FOUND' ||
    code === 'ERR_WEIGHT_NOT_FOUND'
  ) {
    return 404;
  }
  if (code === 'ERR_INVALID_CURRENT_PASSWORD') {
    return 401;
  }
  if ([
    'ERR_REFUND_APPROVAL_REQUIRED',
    'ERR_REFUND_APPROVAL_REQUIRES_DOCTOR',
    'ERR_REFUND_SELF_APPROVAL_FORBIDDEN',
    'ERR_REFUND_REQUEST_FORBIDDEN',
  ].includes(code)) {
    return 403;
  }
  if ([
    'ERR_REFUND_REQUEST_NOT_PENDING',
    'ERR_REFUND_REQUEST_ACTOR_MISMATCH',
    'ERR_REFUND_REQUEST_PAYLOAD_MISMATCH',
    'ERR_REFUND_REQUESTER_UNAVAILABLE',
  ].includes(code)) {
    return 409;
  }
  if (code === 'ERR_DUPLICATE_USERNAME' || code === 'ERR_LAST_ACTIVE_OWNER' || code === 'ERR_SETTLEMENT_SOURCE_ALREADY_RECONCILED' || code === 'ERR_PAYROLL_PERIOD_ALREADY_EXISTS' || code === 'ERR_IDEMPOTENCY_KEY_CONFLICT' || code === 'ERR_BANK_DEPOSIT_EXCEEDS_CUSTODY' || code === 'ERR_CUSTODY_ACCOUNT_CLOSED' || code === 'ERR_CUSTODY_CURRENCY_MISMATCH' || code === 'ERR_CASH_OUTFLOW_EXCEEDS_CUSTODY') {
    return 409;
  }
  if (
    code.startsWith('ERR_FORBIDDEN') ||
    code === 'ERR_SELF_ROLE_CHANGE' ||
    code === 'ERR_OWNER_PROTECTED' ||
    code === 'ERR_OWNER_ROLE_ASSIGNMENT_FORBIDDEN' ||
    code === 'ERR_PERMISSION_DENIED' ||
    code === 'ERR_PASSWORD_CHANGE_REQUIRED' ||
    code === 'ERR_DEMO_DISABLED_IN_PRODUCTION' ||
    code === 'ERR_DEMO_REAL_DB_PROTECTED'
  ) {
    return 403;
  }
  if (code.startsWith('ERR_')) {
    return 400;
  }
  return 500;
}

export function createClinicApp(
  initialDb: ClinicDatabase = clinicDb,
  demoController?: DemoModeController
): express.Express {
  const db: ClinicDatabase = demoController
    ? createSwitchableClinicDatabase(() => demoController.getActiveDb())
    : initialDb;
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  // Baseline security headers (preserving iframe preview compatibility)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Optional shared-secret gate for the public DEMO backend behind the Vercel API proxy.
  // When configured, direct requests to the backend cannot access demo APIs.
  const demoProxySecret = process.env.DEMO_PROXY_SECRET?.trim();
  if (IS_PROD && !demoProxySecret) {
    app.use('/api', (_req, res) => {
      res.status(503).json({ ok: false, errorCode: 'ERR_DEMO_PROXY_NOT_CONFIGURED' });
    });
  } else if (demoProxySecret) {
    app.use('/api', (req, res, next) => {
      // Render's platform health probe must remain reachable without proxy credentials.
      if (req.path === '/health') {
        next();
        return;
      }
      const supplied = req.header('x-clinic-demo-proxy-secret') ?? '';
      const expectedBuffer = Buffer.from(demoProxySecret);
      const suppliedBuffer = Buffer.from(supplied);
      if (expectedBuffer.length !== suppliedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
        res.status(403).json({ ok: false, errorCode: 'ERR_DEMO_PROXY_FORBIDDEN' });
        return;
      }
      next();
    });
  }

  // Same-origin CSRF guard on state-changing API endpoints
  app.use('/api', (req, res, next) => {
    if (!isTrustedOriginRequest(req)) {
      res.status(403).json({
        ok: false,
        errorCode: 'ERR_FORBIDDEN_ORIGIN',
        error: 'Cross-origin state-changing request rejected.',
      });
      return;
    }
    next();
  });

  function recordServerMonitoringIssue(params: {
    category: TechnicalIssue['category'];
    severity: TechnicalIssue['severity'];
    module: string;
    description: string;
    errorCode: string;
    deviceId?: string;
  }): void {
    try {
      db.upsertTechnicalIssue({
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

  function requireAuth(
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const token = extractSessionToken(req);
    if (!token) {
      res.status(401).json({
        ok: false,
        errorCode: 'ERR_AUTH_REQUIRED',
        error: 'Authentication session required.',
      });
      return;
    }
    const session = db.getSessionUser(token);
    if (!session) {
      clearSessionCookie(res, IS_PROD || isSecureRequest(req));
      res.status(401).json({
        ok: false,
        errorCode: 'ERR_SESSION_INVALID',
        error: 'Session expired or invalid. Please sign in again.',
      });
      return;
    }
    req.clinicUser = session.user;
    req.clinicSessionId = session.sessionId;
    next();
  }

  function requirePasswordChanged(
    req: AuthenticatedRequest,
    res: express.Response,
    next: express.NextFunction
  ): void {
    if (req.clinicUser?.mustChangePassword) {
      res.status(403).json({
        ok: false,
        errorCode: 'ERR_PASSWORD_CHANGE_REQUIRED',
        error: 'You must change your temporary password before continuing.',
      });
      return;
    }
    next();
  }

  const requireActiveAuth = [requireAuth, requirePasswordChanged];

  function requireRole(...allowedRoles: UserRole[]) {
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
        db.appendAuditLog({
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
        recordServerMonitoringIssue({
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

  // Health Check (includes real backup summary)
  app.get('/api/health', (_req, res) => {
    const dbHealth = db.checkHealth();
    const backupHealth = getBackupHealthSummary(db);
    res.status(dbHealth.ok ? 200 : 503).json({
      ok: dbHealth.ok,
      sqliteOk: dbHealth.sqliteOk,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      backupCount: backupHealth.backupCount,
      lastBackupAt: backupHealth.lastBackupAt,
    });
  });

  // Public staff list for quick-fill convenience (usernames/roles only, ZERO passwords)
  app.get('/api/auth/demo-accounts', (_req, res) => {
    res.json({
      ok: true,
      accounts: db.listDemoAccounts(),
    });
  });

  // Real Password-Verified Authentication with Persistent SQLite Rate Limiting
  app.post('/api/auth/login', (req, res) => {
    const body = req.body as { username?: string; password?: string };
    const username =
      typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const clientIp = getClientIp(req);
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

    const rateKey = hashLoginRateKey(clientIp, username);
    if (db.isLoginRateLimited(rateKey, LOGIN_RATE_MAX_ATTEMPTS, LOGIN_RATE_WINDOW_MS)) {
      res.setHeader('Retry-After', String(Math.ceil(LOGIN_RATE_WINDOW_MS / 1000)));
      db.appendAuditLog({
        id: createId('aud'),
        timestamp: new Date().toISOString(),
        actor: sanitizeLogString(username || 'unknown'),
        actorRole: 'system',
        deviceId,
        entityType: 'auth',
        entityId: sanitizeLogString(username || 'unknown'),
        action: 'login',
        summary: `Rate-limited sign-in attempts for ${sanitizeLogString(username)}`,
        result: 'Failure',
        errorCode: 'ERR_LOGIN_RATE_LIMITED',
      });
      res.status(429).json({
        ok: false,
        errorCode: 'ERR_LOGIN_RATE_LIMITED',
        error: 'Too many failed sign-in attempts. Please wait and try again later.',
      });
      return;
    }

    const row = db.getUserByUsername(username);
    if (!row || !verifyPassword(password, row.password_hash)) {
      db.recordLoginFailure(rateKey, LOGIN_RATE_WINDOW_MS);
      db.appendAuditLog({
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
      recordServerMonitoringIssue({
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

    if (row.is_active === 0) {
      db.appendAuditLog({
        id: createId('aud'),
        timestamp: new Date().toISOString(),
        actor: row.display_name,
        actorRole: row.role,
        deviceId,
        entityType: 'auth',
        entityId: row.id,
        action: 'login',
        summary: `Blocked sign-in attempt for deactivated account ${row.username}`,
        result: 'Failure',
        errorCode: 'ERR_ACCOUNT_DEACTIVATED',
      });
      res.status(403).json({
        ok: false,
        errorCode: 'ERR_ACCOUNT_DEACTIVATED',
        error: 'This staff account has been deactivated. Contact the clinic administrator.',
      });
      return;
    }

    db.clearLoginFailures(rateKey);
    const user = db.mapUserRow(row);
    const session = db.createSession(user.id);
    setSessionCookie(res, session.sessionId, IS_PROD || isSecureRequest(req));

    db.appendAuditLog({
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
      res.status(200).json({ ok: false, authenticated: false, session: null });
      return;
    }
    const session = db.getSessionUser(token);
    if (!session) {
      clearSessionCookie(res, IS_PROD || isSecureRequest(req));
      res.status(200).json({
        ok: false,
        authenticated: false,
        session: null,
        errorCode: 'ERR_SESSION_INVALID',
      });
      return;
    }
    res.json({
      ok: true,
      authenticated: true,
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
      const session = db.getSessionUser(token);
      if (session) {
        db.appendAuditLog({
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
      db.deleteSession(token);
    }
    clearSessionCookie(res, IS_PROD || isSecureRequest(req));
    res.json({ ok: true });
  });

  // Self-service password change (also unlocks mustChangePassword accounts)
  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const body = req.body as {
      currentPassword?: string;
      newPassword?: string;
      deviceId?: string;
    };
    const deviceId =
      body?.deviceId ||
      (typeof req.headers['x-device-id'] === 'string'
        ? req.headers['x-device-id']
        : 'web-client');
    try {
      const nextSession = db.changeOwnPasswordAtomic({
        actor: user,
        deviceId,
        currentPassword: String(body?.currentPassword ?? ''),
        newPassword: String(body?.newPassword ?? ''),
      });
      setSessionCookie(res, nextSession.sessionId, IS_PROD || isSecureRequest(req));
      res.json({ ok: true, session: nextSession });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_PASSWORD_CHANGE_FAILED';
      res.status(mapDomainErrorStatus(code)).json({
        ok: false,
        errorCode: code,
        error: code,
      });
    }
  });

  // Role-Filtered & Projected Authoritative Clinic Snapshot
  app.get('/api/sync/state', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const state = db.getFullState(user);
    res.json({
      ok: true,
      ...state,
    });
  });

  // Bidirectional Offline Sync Push
  app.post('/api/sync/push', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const body = req.body as {
      deviceId?: string;
      operations?: PendingSyncOperation[];
    };
    const deviceId = body?.deviceId || 'unknown-device';
    const operations = Array.isArray(body?.operations) ? body.operations : [];

    const results = db.pushSyncOperations({
      actor: user,
      deviceId,
      operations,
    });

    res.json({
      ok: true,
      syncedAt: new Date().toISOString(),
      results,
    });
  });

  // Patient Update / Registration (with role-scoped field merging & redaction)
  app.put(
    '/api/patients/:id',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'receptionist', 'therapist', 'doctor', 'doctor_assistant'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as { patient?: Patient; deviceId?: string } | Patient;
      const incoming =
        body && typeof body === 'object' && 'patient' in body && body.patient
          ? body.patient
          : (body as Patient);
      const deviceId =
        body && typeof body === 'object' && 'deviceId' in body && body.deviceId
          ? body.deviceId
          : 'web-client';
      if (!incoming?.id || incoming.id !== req.params.id) {
        res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_PATIENT' });
        return;
      }
      const existing = db.getPatientById(incoming.id) ?? undefined;
      const merged = mergePatientUpdateForRole(existing, incoming, user);
      if (!merged) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_PATIENT_ACCESS',
          error: 'You are not authorized to edit this patient record.',
        });
        return;
      }
      const saved = db.upsertPatient({ actor: user, deviceId, patient: merged });
      const projected = projectPatientForRole(saved, user) ?? saved;
      res.json({ ok: true, patient: projected });
    }
  );

  // Versioned Treatment Plans (strict clinical authorization)
  app.post(
    '/api/plans',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'therapist', 'doctor', 'doctor_assistant'),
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
      const patient = db.getPatientById(body.plan.patientId);
      const patientsMap = new Map(patient ? [[patient.id, patient]] : []);
      if (!canAccessPlan(body.plan, patientsMap, user)) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_CLINICAL_ACCESS',
          error: 'You are not authorized to create a treatment plan for this patient.',
        });
        return;
      }
      try {
        const result = db.saveTreatmentPlanWithVersionAtomic({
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
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'therapist', 'doctor', 'doctor_assistant'),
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
      const patient = db.getPatientById(body.plan.patientId);
      const patientsMap = new Map(patient ? [[patient.id, patient]] : []);
      if (!canAccessPlan(body.plan, patientsMap, user)) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_CLINICAL_ACCESS',
          error: 'You are not authorized to edit a treatment plan for this patient.',
        });
        return;
      }
      try {
        const result = db.saveTreatmentPlanWithVersionAtomic({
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

  // Configurable Payment Methods (Read: all auth, Write: STRICTLY Owner Only)
  app.get('/api/payment-methods', ...requireActiveAuth, (_req, res) => {
    res.json({ ok: true, paymentMethods: db.listPaymentMethods() });
  });

  app.post('/api/payment-methods', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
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
      const method = db.savePaymentMethod({
        actor: user,
        deviceId: body.deviceId || 'web-client',
        method: body.method,
      });
      res.json({ ok: true, method });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_PAYMENT_METHOD_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
    }
  });

  app.put('/api/payment-methods/:id', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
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
      const method = db.savePaymentMethod({
        actor: user,
        deviceId: body.deviceId || 'web-client',
        method: { ...body.method, id: req.params.id },
      });
      res.json({ ok: true, method });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_PAYMENT_METHOD_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
    }
  });

  app.patch(
    '/api/payment-methods/:id/toggle',
    ...requireActiveAuth,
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
        const method = db.togglePaymentMethod({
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

  app.delete('/api/payment-methods/:id', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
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
      db.deletePaymentMethod({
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
  });

  // Invoice Manual Discount
  app.post(
    '/api/invoices/:id/discount',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        discountType?: 'fixed' | 'percent';
        discountValue?: number;
        reason?: string;
        deviceId?: string;
      };
      try {
        const invoice = db.applyInvoiceDiscountAtomic({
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
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const settings = db.getClinicSettings();
      if (!canUserCollectPayments(user, settings)) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
          error: getPaymentErrorMessage('ERR_FORBIDDEN_PAYMENT_PERMISSION', { locale: 'en' }),
        });
        return;
      }
      const body = req.body as {
        deviceId?: string;
        invoiceId?: string;
        patientId?: string;
        allocations?: PaymentAllocation[];
        notes?: string;
        idempotencyKey?: string;
      };
      try {
        const result = db.recordSplitPaymentAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          invoiceId: String(body.invoiceId ?? ''),
          patientId: String(body.patientId ?? ''),
          allocations: Array.isArray(body.allocations) ? body.allocations : [],
          notes: String(body.notes ?? ''),
          idempotencyKey: String(body.idempotencyKey || '') || createId('idem-split'),
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PAYMENT_FAILED';
        recordServerMonitoringIssue({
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
          error: getPaymentErrorMessage(code, { locale: 'en' }),
        });
      }
    }
  );

  // Receipt Reprint Logging & ESC/POS Bridge
  app.post(
    '/api/receipts/:txId/reprint',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as { deviceId?: string };
      try {
        const transaction = db.recordReceiptReprintAtomic({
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
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        txId?: string;
        isTest?: boolean;
        deviceId?: string;
      };
      const payload = db.generateEscPosPayload({
        actor: user,
        deviceId: body?.deviceId || 'web-client',
        txId: body?.txId,
        isTest: Boolean(body?.isTest),
      });
      res.json({ ok: true, ...payload });
    }
  );

  // Atomic Payment Collection
  app.post(
    '/api/payments',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const settings = db.getClinicSettings();
      if (!canUserCollectPayments(user, settings)) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
          error: getPaymentErrorMessage('ERR_FORBIDDEN_PAYMENT_PERMISSION', { locale: 'en' }),
        });
        return;
      }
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
        const result = db.recordPaymentAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          invoiceId: String(body.invoiceId ?? ''),
          patientId: String(body.patientId ?? ''),
          amount: Number(body.amount ?? 0),
          method: (body.method ?? 'Cash') as PaymentMethod,
          notes: String(body.notes ?? ''),
          idempotencyKey: String(body.idempotencyKey || '') || createId('idem-pay'),
          clientTxId: body.clientTxId,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_PAYMENT_FAILED';
        recordServerMonitoringIssue({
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
          error: getPaymentErrorMessage(code, { locale: 'en' }),
        });
      }
    }
  );

  // Refund requests are created by front desk staff and can only be executed after independent doctor approval.
  app.get('/api/refund-requests', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    if (!['owner', 'admin', 'doctor', 'cashier', 'receptionist'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FORBIDDEN_ROLE' });
      return;
    }
    const requests = db.listRefundRequests();
    const visibleRequests = ['owner', 'admin', 'doctor'].includes(user.role)
      ? requests
      : requests.filter(item => item.requestedByUserId === user.id);
    res.json({ ok: true, requests: visibleRequests });
  });

  app.post('/api/refund-requests', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    if (!['owner', 'admin', 'cashier', 'receptionist'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_REFUND_REQUEST_FORBIDDEN' });
      return;
    }
    const body = req.body as {
      invoiceId?: string; patientId?: string; amount?: number; refundChannel?: RefundChannel;
      linkedPaymentId?: string; notes?: string; idempotencyKey?: string;
      proofAttachment?: RefundRequest['proofAttachment'];
    };
    const amount = Number(body.amount);
    const proof = body.proofAttachment;
    const proofValid = !proof || (
      typeof proof.fileName === 'string' &&
      ['image/jpeg', 'image/png', 'image/webp'].includes(proof.mimeType) &&
      typeof proof.dataUrl === 'string' &&
      proof.dataUrl.length <= 4_200_000 &&
      proof.dataUrl.startsWith(`data:${proof.mimeType};base64,`)
    );
    if (!body.invoiceId || !body.patientId || !Number.isFinite(amount) || amount <= 0 ||
      !['Cash', 'InstaPay'].includes(String(body.refundChannel)) || !proofValid ||
      !body.notes?.trim() ||
      (body.refundChannel === 'InstaPay' && !proof?.dataUrl)) {
      res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_REFUND_REQUEST' });
      return;
    }
    if (!user.employeeId) {
      res.status(400).json({ ok: false, errorCode: 'ERR_EMPLOYEE_LINK_REQUIRED' });
      return;
    }
    const invoiceRow = db.db.prepare('SELECT json FROM invoices WHERE id = ?')
      .get(body.invoiceId) as { json: string } | undefined;
    const invoiceCurrency = invoiceRow
      ? (JSON.parse(invoiceRow.json) as Invoice).currency ?? 'EGP'
      : 'EGP';
    const now = new Date().toISOString();
    const request: RefundRequest = {
      id: createId('rfdreq'),
      invoiceId: body.invoiceId,
      patientId: body.patientId,
      amount,
      currency: invoiceCurrency,
      refundChannel: body.refundChannel!,
      linkedPaymentId: body.linkedPaymentId,
      notes: sanitizeLogString(body.notes ?? ''),
      idempotencyKey: sanitizeLogString(body.idempotencyKey || createId('idem-rfdreq')),
      proofAttachment: proof ? { ...proof, fileName: sanitizeLogString(proof.fileName) } : undefined,
      status: 'pending',
      requestedByUserId: user.id,
      requestedByName: user.displayName,
      requestedByEmployeeId: user.employeeId,
      requestedByRole: user.role,
      requestedAt: now,
    };
    try {
      const saved = db.createRefundRequestAtomic(request);
      res.status(201).json({ ok: true, request: saved });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_REFUND_REQUEST_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
    }
  });

  app.patch('/api/refund-requests/:id/reject', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const body = req.body as { reason?: string };
    try {
      const request = db.rejectRefundRequestAtomic({
        id: req.params.id,
        actor: user,
        reason: sanitizeLogString(body.reason ?? ''),
        at: new Date().toISOString(),
      });
      if (!request) {
        res.status(404).json({ ok: false, errorCode: 'ERR_REFUND_REQUEST_NOT_FOUND' });
        return;
      }
      res.json({ ok: true, request });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_REFUND_REJECTION_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
    }
  });

  app.patch('/api/refund-requests/:id/approve', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const approver = req.clinicUser!;
    if (!['owner', 'doctor'].includes(approver.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_REFUND_APPROVAL_REQUIRES_DOCTOR' });
      return;
    }
    const request = db.getRefundRequest(req.params.id);
    if (!request) {
      res.status(404).json({ ok: false, errorCode: 'ERR_REFUND_REQUEST_NOT_FOUND' });
      return;
    }
    if (request.requestedByUserId === approver.id) {
      res.status(403).json({ ok: false, errorCode: 'ERR_REFUND_SELF_APPROVAL_FORBIDDEN' });
      return;
    }
    const requesterRow = db.getUserById(request.requestedByUserId);
    if (!requesterRow || requesterRow.is_active === 0 || !requesterRow.employee_id) {
      res.status(409).json({ ok: false, errorCode: 'ERR_REFUND_REQUESTER_UNAVAILABLE' });
      return;
    }
    const requester = db.mapUserRow(requesterRow);
    if (
      requester.employeeId !== request.requestedByEmployeeId ||
      !['owner', 'admin', 'cashier', 'receptionist'].includes(requester.role)
    ) {
      res.status(409).json({ ok: false, errorCode: 'ERR_REFUND_REQUESTER_UNAVAILABLE' });
      return;
    }
    try {
      const result = db.issueRefundAtomic({
        actor: requester,
        approvedBy: approver,
        refundRequestId: request.id,
        deviceId: 'server-api',
        invoiceId: request.invoiceId,
        patientId: request.patientId,
        amount: request.amount,
        refundChannel: request.refundChannel,
        notes: request.notes,
        idempotencyKey: request.idempotencyKey,
        linkedPaymentId: request.linkedPaymentId,
        proofAttachment: request.proofAttachment,
      });
      res.json({ ok: true, request: db.getRefundRequest(request.id), ...result });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_REFUND_APPROVAL_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
    }
  });

  // Legacy direct execution is intentionally disabled: every refund must pass through the approval queue.
  app.post('/api/refunds', ...requireActiveAuth, (_req: AuthenticatedRequest, res) => {
    res.status(403).json({
      ok: false,
      errorCode: 'ERR_REFUND_APPROVAL_REQUIRED',
      error: 'Submit a refund request and obtain independent doctor approval before issuing the refund.',
    });
  });

  // Collection Hand-Off Requests (Therapist -> Front Desk / Cashier)
  app.get(
    '/api/collection-requests',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist', 'therapist', 'accountant'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      res.json({
        ok: true,
        requests: db.listCollectionRequests(user),
      });
    }
  );

  app.post(
    '/api/collection-requests',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'therapist', 'doctor', 'doctor_assistant'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        sessionId?: string;
        amountDue?: number;
        note?: string;
        deviceId?: string;
      };
      try {
        const result = db.createCollectionRequestAtomic({
          actor: user,
          deviceId: body?.deviceId || 'web-client',
          sessionId: String(body?.sessionId ?? ''),
          amountDue: body?.amountDue,
          note: body?.note,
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
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const settings = db.getClinicSettings();
      if (!canUserCollectPayments(user, settings)) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_PAYMENT_PERMISSION',
          error: getPaymentErrorMessage('ERR_FORBIDDEN_PAYMENT_PERMISSION', { locale: 'en' }),
        });
        return;
      }
      const body = req.body as {
        paymentTransactionId?: string;
        deviceId?: string;
      };
      try {
        const requestRecord = db.fulfilCollectionRequestAtomic({
          actor: user,
          deviceId: body?.deviceId || 'web-client',
          requestId: req.params.id,
          paymentTransactionId: body?.paymentTransactionId,
        });
        res.json({ ok: true, request: requestRecord });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_COLLECTION_FULFIL_FAILED';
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
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist', 'therapist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as { deviceId?: string };
      try {
        const requestRecord = db.cancelCollectionRequestAtomic({
          actor: user,
          deviceId: body?.deviceId || 'web-client',
          requestId: req.params.id,
        });
        res.json({ ok: true, request: requestRecord });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_COLLECTION_CANCEL_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  // Open Shift Cash Drawer
  app.post(
    '/api/custody/open',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        openingBalance?: number;
        currency?: CurrencyCode;
        deviceId?: string;
      };
      if (!user.employeeId) {
        res.status(400).json({
          ok: false,
          errorCode: 'ERR_EMPLOYEE_LINK_REQUIRED',
          error: 'This account must be linked to an employee before opening a cash drawer.',
        });
        return;
      }
      const employeeId = user.employeeId;
      const openingBalance = Math.max(
        0,
        Math.round(Number(body?.openingBalance ?? 0) * 100) / 100
      );
      const targetCurrency: CurrencyCode =
        body?.currency ?? db.getClinicSettings().activeCurrency ?? 'EGP';

      try {
        const account = db.inTransaction(() => {
          const state = db.getFullState('owner');
          const existing = state.custodyAccounts.find(
            (a) =>
              a.employeeId === employeeId &&
              a.status === 'Open' &&
              (a.currency ?? 'EGP') === targetCurrency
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
            cashDepositedToBank: 0,
            cashOtherOutflows: 0,
            cashHandedOver: 0,
            actualCountedCash: null,
            status: 'Open' as const,
          };
          const now = new Date().toISOString();
          db.db
            .prepare(
              'INSERT INTO cash_custody_accounts (id, json, updated_at) VALUES (?, ?, ?)'
            )
            .run(created.id, JSON.stringify(created), now);
          db.appendAuditLog({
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
        const code = err instanceof Error ? err.message : 'ERR_CUSTODY_OPEN_FAILED';
        res.status(400).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  // Atomic Cash Custody Handover
  app.post(
    '/api/custody/handover',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'cashier', 'receptionist'),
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
        const result = db.recordHandoverAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          handover: body.handover,
          idempotencyKey: body.idempotencyKey || `handover:${body.handover.id}`,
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

  // Close Employee Cash Custody Drawer
  app.post(
    '/api/custody/close',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        deviceId?: string;
        accountId?: string;
        actualCountedCash?: number;
      };
      try {
        const account = db.closeCustodyAtomic({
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

  // Staff, Roles & Delegated Permissions Endpoints
  app.get('/api/users', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const canViewStaff =
      user.role === 'owner' ||
      hasPermission(user.role, user.permissions, 'staff', 'view') ||
      canDelegatePermissions(user);
    if (!canViewStaff) {
      res.status(403).json({
        ok: false,
        errorCode: 'ERR_FORBIDDEN_ROLE',
        error: 'Not authorized to view staff accounts.',
      });
      return;
    }
    res.json({
      ok: true,
      users: db.listStaffUsers(),
      activeOwnerCount: db.countActiveOwners(),
    });
  });

  app.post('/api/users', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.clinicUser!;
    const body = req.body as {
      username?: string;
      password?: string;
      displayName?: string;
      role?: UserRole;
      title?: string;
      employeeId?: string | null;
      therapistId?: string | null;
      initials?: string;
      deviceId?: string;
    };
    const deviceId =
      body?.deviceId ||
      (typeof req.headers['x-device-id'] === 'string'
        ? req.headers['x-device-id']
        : 'web-client');
    try {
      const user = db.createEnterpriseUserAtomic({
        actor,
        deviceId,
        username: String(body?.username ?? ''),
        password: String(body?.password ?? ''),
        displayName: String(body?.displayName ?? ''),
        role: body?.role as UserRole,
        title: body?.title,
        employeeId: body?.employeeId,
        therapistId: body?.therapistId,
        initials: body?.initials,
      });
      res.status(200).json({
        ok: true,
        user,
        activeOwnerCount: db.countActiveOwners(),
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_USER_CREATE_FAILED';
      res.status(mapDomainErrorStatus(code)).json({
        ok: false,
        errorCode: code,
        error: code,
      });
    }
  });

  app.put('/api/users/:id/role', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.clinicUser!;
    const body = req.body as { role?: UserRole; deviceId?: string };
    const deviceId =
      body?.deviceId ||
      (typeof req.headers['x-device-id'] === 'string'
        ? req.headers['x-device-id']
        : 'web-client');
    try {
      const user = db.changeUserRoleAtomic({
        actor,
        deviceId,
        userId: req.params.id,
        nextRole: body?.role as UserRole,
      });
      res.json({
        ok: true,
        user,
        activeOwnerCount: db.countActiveOwners(),
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_ROLE_UPDATE_FAILED';
      res.status(mapDomainErrorStatus(code)).json({
        ok: false,
        errorCode: code,
        error: code,
      });
    }
  });

  app.put(
    '/api/users/:id/permissions',
    ...requireActiveAuth,
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      const body = req.body as { permissions?: PermissionOverrides; deviceId?: string };
      const deviceId =
        body?.deviceId ||
        (typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id']
          : 'web-client');
      try {
        const user = db.updateUserPermissionsAtomic({
          actor,
          deviceId,
          userId: req.params.id,
          permissions: body?.permissions ?? {},
        });
        res.json({ ok: true, user });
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

  app.put(
    '/api/users/:id',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      const body = req.body as {
        displayName?: string;
        title?: string;
        role?: UserRole;
        employeeId?: string | null;
        therapistId?: string | null;
        initials?: string;
        deviceId?: string;
      };
      const deviceId =
        body?.deviceId ||
        (typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id']
          : 'web-client');
      try {
        const user = db.updateStaffUserAtomic({
          actor,
          deviceId,
          userId: req.params.id,
          displayName: body?.displayName,
          title: body?.title,
          role: body?.role,
          employeeId: body?.employeeId,
          therapistId: body?.therapistId,
          initials: body?.initials,
        });
        res.json({
          ok: true,
          user,
          activeOwnerCount: db.countActiveOwners(),
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_USER_UPDATE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.patch(
    '/api/users/:id/status',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      const body = req.body as { isActive?: boolean; deviceId?: string };
      if (typeof body?.isActive !== 'boolean') {
        res.status(400).json({
          ok: false,
          errorCode: 'ERR_INVALID_STATUS',
          error: 'Boolean isActive field is required.',
        });
        return;
      }
      const deviceId =
        body?.deviceId ||
        (typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id']
          : 'web-client');
      try {
        const user = db.setStaffUserActiveAtomic({
          actor,
          deviceId,
          userId: req.params.id,
          isActive: body.isActive,
        });
        res.json({
          ok: true,
          user,
          activeOwnerCount: db.countActiveOwners(),
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_USER_STATUS_FAILED';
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
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.clinicUser!;
      const body = req.body as { newPassword?: string; deviceId?: string };
      const deviceId =
        body?.deviceId ||
        (typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id']
          : 'web-client');
      try {
        const user = db.resetStaffPasswordAtomic({
          actor,
          deviceId,
          userId: req.params.id,
          newPassword: String(body?.newPassword ?? ''),
          keepSessionId: req.clinicSessionId,
        });
        res.json({ ok: true, user });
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

  // Financial movements: requests, approvals and actual payouts are separate transitions.
  app.get('/api/financial-movements', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const allowed = ['owner', 'admin', 'doctor', 'accountant', 'hr', 'cashier', 'receptionist'].includes(user.role);
    if (!allowed) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FORBIDDEN_ROLE' });
      return;
    }
    res.json({ ok: true, movements: db.listFinancialMovements() });
  });

  app.post('/api/financial-movements', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const body = req.body as { movement?: Partial<FinancialMovement> };
    const input = body?.movement;
    const canRequest = ['owner', 'admin', 'doctor', 'accountant', 'hr', 'cashier', 'receptionist'].includes(user.role);
    if (!canRequest) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FORBIDDEN_ROLE' });
      return;
    }
    if (!input || !['expense', 'withdrawal', 'bank_deposit', 'bank_transfer', 'pos_settlement', 'instapay_settlement'].includes(String(input.movementType)) ||
      !Number.isFinite(input.amount) || Number(input.amount) <= 0 ||
      typeof input.category !== 'string' || !input.category.trim() ||
      typeof input.description !== 'string' || !input.description.trim() ||
      !['EGP', 'USD'].includes(String(input.currency)) ||
      !['Cash', 'InstaPay', 'Card', 'Bank Transfer', 'Bank Deposit'].includes(String(input.method)) ||
      (input.movementType === 'bank_deposit' && input.method !== 'Bank Deposit') ||
      (input.movementType === 'bank_transfer' && input.method !== 'Bank Transfer') ||
      ((input.movementType === 'bank_deposit' ||
        (['expense', 'withdrawal'].includes(String(input.movementType)) && input.method === 'Cash')) &&
        (typeof input.custodyAccountId !== 'string' || !input.custodyAccountId.trim()))) {
      res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_FINANCIAL_MOVEMENT' });
      return;
    }
    if (input.movementType === 'bank_deposit' || (['expense', 'withdrawal'].includes(String(input.movementType)) && input.method === 'Cash')) {
      const custodyRow = db.db.prepare('SELECT json FROM cash_custody_accounts WHERE id = ?')
        .get(input.custodyAccountId!) as { json: string } | undefined;
      if (!custodyRow) {
        res.status(404).json({ ok: false, errorCode: 'ERR_CUSTODY_ACCOUNT_NOT_FOUND' });
        return;
      }
      const custodyAccount = JSON.parse(custodyRow.json) as CashCustodyAccount;
      if (custodyAccount.status !== 'Open') {
        res.status(409).json({ ok: false, errorCode: 'ERR_CUSTODY_ACCOUNT_CLOSED' });
        return;
      }
      if ((custodyAccount.currency ?? 'EGP') !== input.currency) {
        res.status(409).json({ ok: false, errorCode: 'ERR_CUSTODY_CURRENCY_MISMATCH' });
        return;
      }
      if (!['owner', 'admin', 'doctor', 'accountant'].includes(user.role) &&
        (!user.employeeId || custodyAccount.employeeId !== user.employeeId)) {
        res.status(403).json({ ok: false, errorCode: 'ERR_FORBIDDEN_DRAWER_OWNERSHIP' });
        return;
      }
    }
    const now = new Date().toISOString();
    const movement: FinancialMovement = {
      id: createId('fin'),
      movementType: input.movementType!,
      amount: Number(input.amount),
      currency: input.currency!,
      method: input.method!,
      category: sanitizeLogString(input.category),
      description: sanitizeLogString(input.description),
      status: 'pending',
      requestedByUserId: user.id,
      requestedByName: user.displayName,
      requestedAt: now,
      recipientName: typeof input.recipientName === 'string' && input.recipientName.trim() ? sanitizeLogString(input.recipientName) : undefined,
      referenceNumber: typeof input.referenceNumber === 'string' && input.referenceNumber.trim() ? sanitizeLogString(input.referenceNumber) : undefined,
      custodyAccountId: input.custodyAccountId,
      // Payout proof is accepted only on the authenticated paid transition, never from the requester payload.
      evidence: [],
      notes: sanitizeLogString(input.notes ?? ''),
    };
    try {
      db.createFinancialMovement(movement);
      db.appendAuditLog({
        id: createId('aud'), timestamp: now, actor: user.displayName, actorRole: user.role,
        deviceId: 'server-api', entityType: 'financial_movement', entityId: movement.id,
        action: 'create', summary: `Financial ${movement.movementType} request created: ${movement.amount} ${movement.currency}`,
        result: 'Success',
      });
      res.status(201).json({ ok: true, movement });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_FINANCIAL_MOVEMENT_CREATE_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code });
    }
  });

  app.patch('/api/financial-movements/:id/status', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const body = req.body as { status?: FinancialMovement['status']; rejectionReason?: string; evidence?: FinancialMovement['evidence'] };
    const nextStatus = body.status;
    const canReview = ['owner', 'doctor'].includes(user.role);
    // Reception/cashier staff may execute an already-approved expense or withdrawal.
    // Payroll payout remains restricted to owner, doctor, and accountant below.
    const canPay = ['owner', 'doctor', 'accountant', 'cashier', 'receptionist'].includes(user.role);
    const currentMovement = db.listFinancialMovements().find(item => item.id === req.params.id);
    if (!currentMovement) {
      res.status(404).json({ ok: false, errorCode: 'ERR_FINANCIAL_MOVEMENT_NOT_FOUND' });
      return;
    }
    if ((nextStatus === 'approved' || nextStatus === 'rejected') && !canReview) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FINANCIAL_APPROVAL_REQUIRES_DOCTOR' });
      return;
    }
    if ((nextStatus === 'approved' || nextStatus === 'rejected') && currentMovement.requestedByUserId === user.id) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FINANCIAL_SELF_APPROVAL_FORBIDDEN' });
      return;
    }
    if (nextStatus === 'paid' && !canPay) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FINANCIAL_PAYOUT_FORBIDDEN' });
      return;
    }
    if (nextStatus === 'cancelled' && currentMovement.requestedByUserId !== user.id && !['owner', 'doctor'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FINANCIAL_CANCELLATION_FORBIDDEN' });
      return;
    }
    if (!nextStatus || !['approved', 'rejected', 'paid', 'cancelled'].includes(nextStatus)) {
      res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_FINANCIAL_STATUS' });
      return;
    }
    const rawEvidence = Array.isArray(body.evidence) ? body.evidence.slice(0, 5) : [];
    const evidenceValid = rawEvidence.every(item =>
      item && typeof item.fileName === 'string' && item.fileName.trim().length > 0 &&
      item.fileName.length <= 180 &&
      ['image/jpeg', 'image/png', 'application/pdf'].includes(item.mimeType) &&
      typeof item.dataUrl === 'string' &&
      item.dataUrl.length <= 2_800_000 &&
      item.dataUrl.startsWith(`data:${item.mimeType};base64,`)
    );
    if (!evidenceValid || (nextStatus === 'paid' &&
      ['bank_deposit', 'bank_transfer'].includes(currentMovement.movementType) &&
      !(currentMovement.evidence?.length || rawEvidence.length))) {
      res.status(400).json({ ok: false, errorCode: 'ERR_FINANCIAL_PAYOUT_PROOF_REQUIRED' });
      return;
    }
    const now = new Date().toISOString();
    const evidence: FinancialMovement['evidence'] = rawEvidence.map(item => ({
      ...item,
      fileName: sanitizeLogString(item.fileName),
      uploadedAt: now,
      uploadedByUserId: user.id,
      uploadedByName: user.displayName,
    }));
    try {
      const movement = db.transitionFinancialMovement({
        id: req.params.id, nextStatus, actorUserId: user.id, actorName: user.displayName, at: now,
        rejectionReason: sanitizeLogString(body.rejectionReason ?? ''),
        evidence,
      });
      if (!movement) {
        res.status(404).json({ ok: false, errorCode: 'ERR_FINANCIAL_MOVEMENT_NOT_FOUND' });
        return;
      }
      db.appendAuditLog({
        id: createId('aud'), timestamp: now, actor: user.displayName, actorRole: user.role,
        deviceId: 'server-api', entityType: 'financial_movement', entityId: movement.id,
        action: 'status_change', summary: `Financial movement status changed to ${movement.status}`,
        result: 'Success',
      });
      res.json({ ok: true, movement });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_FINANCIAL_MOVEMENT_TRANSITION_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code });
    }
  });

  // Manual InstaPay / Visa settlement register. No external payment or bank API is used.
  app.get('/api/payment-settlements', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    if (!['owner', 'admin', 'doctor', 'accountant', 'cashier', 'receptionist'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FORBIDDEN_ROLE' });
      return;
    }
    res.json({ ok: true, settlements: db.listPaymentSettlements() });
  });

  app.post('/api/payment-settlements', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    if (!['owner', 'admin', 'doctor', 'accountant', 'cashier', 'receptionist'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_SETTLEMENT_CREATE_FORBIDDEN' });
      return;
    }
    const input = (req.body as { settlement?: Partial<PaymentSettlement> })?.settlement;
    const method = input?.method;
    const grossAmount = Number(input?.grossAmount);
    const fees = Number(input?.fees ?? 0);
    const evidence = Array.isArray(input?.evidence) ? input!.evidence!.slice(0, 5) : [];
    const evidenceValid = evidence.every(item =>
      item && typeof item.fileName === 'string' && typeof item.mimeType === 'string' &&
      ['image/jpeg', 'image/png', 'application/pdf'].includes(item.mimeType) &&
      typeof item.dataUrl === 'string' && item.dataUrl.length <= 2_800_000 &&
      item.dataUrl.startsWith(`data:${item.mimeType};base64,`)
    );
    if (!input || !['InstaPay', 'Card'].includes(String(method)) ||
      !Number.isFinite(grossAmount) || grossAmount <= 0 ||
      !Number.isFinite(fees) || fees < 0 || fees > grossAmount ||
      !['EGP', 'USD'].includes(String(input.currency)) ||
      !isValidIsoCalendarDate(input.settlementDate) ||
      !evidenceValid) {
      res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_MANUAL_SETTLEMENT' });
      return;
    }
    const rawSourceIds = input?.sourceTransactionIds;
    const sourceIdsValid = rawSourceIds === undefined || (Array.isArray(rawSourceIds) &&
      rawSourceIds.every(id => typeof id === 'string' && id.length > 0));
    const sourceTransactionIds = Array.isArray(rawSourceIds) ? [...new Set(rawSourceIds as string[])] : [];
    const rawAllocationRefs = input?.sourceAllocationRefs;
    const allocationRefsValid = rawAllocationRefs === undefined || (Array.isArray(rawAllocationRefs) &&
      rawAllocationRefs.every(ref => ref && typeof ref.transactionId === 'string' &&
        (ref.method === 'InstaPay' || ref.method === 'Card') && Number.isFinite(ref.amount) && ref.amount > 0));
    const sourceAllocationRefs = Array.isArray(rawAllocationRefs)
      ? rawAllocationRefs as NonNullable<PaymentSettlement['sourceAllocationRefs']>
      : [];
    const existingSettlements = db.listPaymentSettlements();
    const alreadyLinked = new Set(existingSettlements.flatMap(item => item.sourceTransactionIds ?? []));
    const alreadyLinkedAllocations = new Set(existingSettlements.flatMap(item =>
      (item.sourceAllocationRefs ?? []).map(ref => `${ref.transactionId}:${ref.method}`)
    ));
    const sourceTransactions = db.listPaymentTransactions();
    const expectedMethod = method === 'Card' ? 'Card' : 'InstaPay';
    const linkedTransactions = sourceTransactionIds.map(id => sourceTransactions.find(tx => tx.id === id));
    const linkedAmounts = linkedTransactions.map(tx => {
      if (!tx || tx.type !== 'Payment' || tx.method !== expectedMethod ||
        alreadyLinked.has(tx.id) || (tx.currency ?? 'EGP') !== input?.currency) return null;
      return tx.amount;
    });
    const allocationAmounts = sourceAllocationRefs.map(ref => {
      const transaction = sourceTransactions.find(tx => tx.id === ref.transactionId);
      const key = `${ref.transactionId}:${ref.method}`;
      if (!transaction || transaction.type !== 'Payment' || transaction.method !== 'Split' ||
        ref.method !== expectedMethod || alreadyLinkedAllocations.has(key) ||
        (transaction.currency ?? 'EGP') !== input?.currency) return null;
      const labelMatches = (allocation: NonNullable<PaymentTransaction['allocations']>[number]) => {
        const label = (allocation.methodNameEn + ' ' + allocation.methodNameAr + ' ' + allocation.methodCode).toLowerCase();
        return ref.method === 'Card'
          ? label.includes('card') || label.includes('visa')
          : label.includes('instapay') || label.includes('إنستاباي');
      };
      const actualAmount = (transaction.allocations ?? []).filter(labelMatches)
        .reduce((sum, allocation) => sum + Number(allocation.amount || 0), 0);
      return Math.abs(actualAmount - ref.amount) <= 0.009 ? actualAmount : null;
    });
    const linkedAmountsAll = [...linkedAmounts, ...allocationAmounts];
    const linkedGross = linkedAmountsAll.length > 0 && linkedAmountsAll.every(value => value !== null)
      ? linkedAmountsAll.reduce((sum, value) => sum + Number(value), 0)
      : null;
    if (!sourceIdsValid || !allocationRefsValid || sourceTransactionIds.length + sourceAllocationRefs.length > 100 ||
      new Set(sourceAllocationRefs.map(ref => `${ref.transactionId}:${ref.method}`)).size !== sourceAllocationRefs.length ||
      sourceTransactionIds.some(id => sourceAllocationRefs.some(ref => ref.transactionId === id)) ||
      (sourceTransactionIds.length + sourceAllocationRefs.length > 0 &&
        (linkedGross === null || Math.abs(linkedGross - grossAmount) > 0.009))) {
      res.status(400).json({ ok: false, errorCode: 'ERR_SETTLEMENT_SOURCE_TRANSACTIONS_MISMATCH' });
      return;
    }
    const now = new Date().toISOString();
    const settlement: PaymentSettlement = {
      id: createId('stl'),
      currency: input.currency!,
      method: method as PaymentSettlement['method'],
      sourceTransactionIds,
      sourceAllocationRefs,
      grossAmount,
      fees,
      netAmount: grossAmount - fees,
      status: 'pending',
      requestedByUserId: user.id,
      requestedByName: user.displayName,
      requestedAt: now,
      recordedAt: now,
      referenceNumber: sanitizeLogString(input.referenceNumber ?? ''),
      batchNumber: sanitizeLogString(input.batchNumber ?? ''),
      settlementDate: input.settlementDate,
      evidence: evidence.map(item => ({ ...item, id: createId('evi'), uploadedAt: now, uploadedByUserId: user.id, uploadedByName: user.displayName, fileName: sanitizeLogString(item.fileName) })) as PaymentSettlement['evidence'],
      notes: sanitizeLogString(input.notes ?? ''),
    };
    try {
      db.createPaymentSettlement(settlement);
      db.appendAuditLog({
        id: createId('aud'), timestamp: now, actor: user.displayName, actorRole: user.role,
        deviceId: 'server-api', entityType: 'payment_settlement', entityId: settlement.id,
        action: 'create', summary: `Manual ${settlement.method} settlement recorded: ${settlement.netAmount} ${settlement.currency}`,
        result: 'Success',
      });
      res.status(201).json({ ok: true, settlement });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_SETTLEMENT_CREATE_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code });
    }
  });

  app.patch('/api/payment-settlements/:id/confirm', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    if (!['owner', 'doctor'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_SETTLEMENT_CONFIRM_REQUIRES_DOCTOR' });
      return;
    }
    const currentSettlement = db.listPaymentSettlements().find(item => item.id === req.params.id);
    if (!currentSettlement) {
      res.status(404).json({ ok: false, errorCode: 'ERR_SETTLEMENT_NOT_FOUND' });
      return;
    }
    if (currentSettlement.requestedByUserId === user.id) {
      res.status(403).json({ ok: false, errorCode: 'ERR_SETTLEMENT_SELF_CONFIRMATION_FORBIDDEN' });
      return;
    }
    const body = req.body as { receivedAmount?: number; bankReference?: string; notes?: string; discrepancy?: boolean; evidence?: PaymentSettlement['evidence'] };
    const receivedAmount = Number(body.receivedAmount);
    const evidence = Array.isArray(body.evidence) ? body.evidence.slice(0, 5) : undefined;
    const evidenceValid = !evidence || evidence.every(item =>
      item && ['image/jpeg', 'image/png', 'application/pdf'].includes(item.mimeType) &&
      typeof item.dataUrl === 'string' && item.dataUrl.length <= 2_800_000 &&
      item.dataUrl.startsWith(`data:${item.mimeType};base64,`)
    );
    if (!Number.isFinite(receivedAmount) || receivedAmount < 0 || !evidenceValid) {
      res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_SETTLEMENT_CONFIRMATION' });
      return;
    }
    const now = new Date().toISOString();
    try {
      const settlement = db.confirmPaymentSettlement({
        id: req.params.id,
        actorUserId: user.id,
        actorName: user.displayName,
        at: now,
        receivedAmount,
        bankReference: sanitizeLogString(body.bankReference ?? ''),
        notes: sanitizeLogString(body.notes ?? ''),
        evidence: evidence?.map(item => ({ ...item, id: createId('evi'), uploadedAt: now, uploadedByUserId: user.id, uploadedByName: user.displayName, fileName: sanitizeLogString(item.fileName) })) as PaymentSettlement['evidence'] | undefined,
        discrepancy: body.discrepancy === true,
      });
      if (!settlement) {
        res.status(404).json({ ok: false, errorCode: 'ERR_SETTLEMENT_NOT_FOUND' });
        return;
      }
      db.appendAuditLog({
        id: createId('aud'), timestamp: now, actor: user.displayName, actorRole: user.role,
        deviceId: 'server-api', entityType: 'payment_settlement', entityId: settlement.id,
        action: 'status_change', summary: `Manual ${settlement.method} settlement confirmed as ${settlement.status}: ${receivedAmount} ${settlement.currency}`,
        result: 'Success',
      });
      res.json({ ok: true, settlement });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_SETTLEMENT_CONFIRM_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code });
    }
  });

  // Payroll: HR prepares; doctor approves; payout is a distinct, recorded action.
  app.get('/api/payroll', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    if (!['owner', 'admin', 'doctor', 'accountant', 'hr'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_FORBIDDEN_ROLE' });
      return;
    }
    res.json({ ok: true, payroll: db.listPayrollRecords() });
  });

  app.post('/api/payroll', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    if (!['owner', 'admin', 'hr'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_PAYROLL_PREPARATION_FORBIDDEN' });
      return;
    }
    const input = (req.body as { payroll?: Partial<PayrollRecord> })?.payroll;
    if (!input?.employeeId || !input.employeeName?.trim() ||
      !isValidIsoCalendarDate(input.periodStart) || !isValidIsoCalendarDate(input.periodEnd) ||
      ![input.baseSalary, input.allowances, input.deductions].every(v => Number.isFinite(v) && Number(v) >= 0) ||
      !['EGP', 'USD'].includes(String(input.currency)) ||
      input.periodStart > input.periodEnd) {
      res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_PAYROLL_RECORD' });
      return;
    }
    const now = new Date().toISOString();
    const payroll: PayrollRecord = {
      id: createId('pay'), employeeId: input.employeeId, employeeName: sanitizeLogString(input.employeeName),
      periodStart: input.periodStart, periodEnd: input.periodEnd,
      baseSalary: Number(input.baseSalary), allowances: Number(input.allowances), deductions: Number(input.deductions),
      netPay: Number(input.baseSalary) + Number(input.allowances) - Number(input.deductions),
      currency: input.currency!, status: 'pending',
      preparedByUserId: user.id, preparedByName: user.displayName, preparedAt: now,
      // Evidence is attached only through an authenticated payout transition, never from the preparation payload.
      evidence: [],
      notes: sanitizeLogString(input.notes ?? ''),
    };
    if (payroll.netPay < 0) {
      res.status(400).json({ ok: false, errorCode: 'ERR_NEGATIVE_PAYROLL_NET' });
      return;
    }
    try {
      db.createPayrollRecord(payroll);
      db.appendAuditLog({
        id: createId('aud'), timestamp: now, actor: user.displayName, actorRole: user.role,
        deviceId: 'server-api', entityType: 'payroll', entityId: payroll.id,
        action: 'create', summary: `Payroll prepared for ${payroll.employeeName}: ${payroll.netPay} ${payroll.currency}`,
        result: 'Success',
      });
      res.status(201).json({ ok: true, payroll });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_PAYROLL_CREATE_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code });
    }
  });

  app.patch('/api/payroll/:id/status', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const body = req.body as { status?: PayrollRecord['status']; paymentMethod?: PayrollRecord['paymentMethod']; paymentReference?: string };
    const nextStatus = body.status;
    const currentPayroll = db.listPayrollRecords().find(item => item.id === req.params.id);
    if (!currentPayroll) {
      res.status(404).json({ ok: false, errorCode: 'ERR_PAYROLL_NOT_FOUND' });
      return;
    }
    if ((nextStatus === 'approved' || nextStatus === 'rejected') && !['owner', 'doctor'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_PAYROLL_APPROVAL_REQUIRES_DOCTOR' });
      return;
    }
    if ((nextStatus === 'approved' || nextStatus === 'rejected') && currentPayroll.preparedByUserId === user.id) {
      res.status(403).json({ ok: false, errorCode: 'ERR_PAYROLL_SELF_APPROVAL_FORBIDDEN' });
      return;
    }
    if (nextStatus === 'cancelled' && currentPayroll.preparedByUserId !== user.id && !['owner', 'doctor'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_PAYROLL_CANCELLATION_FORBIDDEN' });
      return;
    }
    if (nextStatus === 'paid' && !['owner', 'doctor', 'accountant'].includes(user.role)) {
      res.status(403).json({ ok: false, errorCode: 'ERR_PAYROLL_PAYOUT_FORBIDDEN' });
      return;
    }
    if (!nextStatus || !['approved', 'rejected', 'paid', 'cancelled'].includes(nextStatus)) {
      res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_PAYROLL_STATUS' });
      return;
    }
    if (nextStatus === 'paid' && !body.paymentMethod) {
      res.status(400).json({ ok: false, errorCode: 'ERR_PAYROLL_PAYMENT_METHOD_REQUIRED' });
      return;
    }
    const now = new Date().toISOString();
    try {
      const payroll = db.transitionPayrollRecord({
        id: req.params.id, nextStatus, actorUserId: user.id, actorName: user.displayName, at: now,
        paymentMethod: body.paymentMethod, paymentReference: sanitizeLogString(body.paymentReference ?? ''),
      });
      if (!payroll) {
        res.status(404).json({ ok: false, errorCode: 'ERR_PAYROLL_NOT_FOUND' });
        return;
      }
      db.appendAuditLog({
        id: createId('aud'), timestamp: now, actor: user.displayName, actorRole: user.role,
        deviceId: 'server-api', entityType: 'payroll', entityId: payroll.id,
        action: 'status_change', summary: `Payroll status changed to ${payroll.status}`,
        result: 'Success',
      });
      res.json({ ok: true, payroll });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERR_PAYROLL_TRANSITION_FAILED';
      res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code });
    }
  });

  // Audit Logs Endpoint
  app.get('/api/audit-logs', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const allowed =
      user.role === 'owner' ||
      user.role === 'admin' ||
      user.role === 'hr' ||
      user.role === 'it_support' ||
      hasPermission(user.role, user.permissions, 'auditLogs', 'view');
    if (!allowed) {
      res.status(403).json({
        ok: false,
        errorCode: 'ERR_FORBIDDEN_ROLE',
        error: 'Not authorized to view audit logs.',
      });
      return;
    }
    res.json({
      ok: true,
      auditLogs: db.listAuditLogs(),
    });
  });

  // Clinic Settings (GET strips owner-only paymentPermissions for non-owners)
  app.get('/api/settings', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    res.json({
      ok: true,
      settings: db.getClinicSettingsForRole(user.role),
    });
  });

  app.put(
    '/api/settings',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as Partial<ClinicSettings> & { deviceId?: string };
      const prev = db.getClinicSettings();

      const touchesDiscountPolicy =
        body.discountPolicy !== undefined &&
        JSON.stringify(body.discountPolicy) !== JSON.stringify(prev.discountPolicy);
      const touchesCurrency =
        body.activeCurrency !== undefined && body.activeCurrency !== prev.activeCurrency;
      const touchesPaymentPermissions =
        body.paymentPermissions !== undefined &&
        JSON.stringify(body.paymentPermissions) !== JSON.stringify(prev.paymentPermissions);

      if (
        user.role !== 'owner' &&
        (touchesDiscountPolicy || touchesCurrency || touchesPaymentPermissions)
      ) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
          error: 'Only Super Admin (Owner) can modify discount policy, currency, or payment permissions.',
        });
        return;
      }

      const next: ClinicSettings = {
        id: 'clinic_default',
        selectedBodyModelId: body.selectedBodyModelId ?? prev.selectedBodyModelId,
        activeCurrency:
          user.role === 'owner' ? body.activeCurrency ?? prev.activeCurrency : prev.activeCurrency,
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
        paymentPermissions:
          user.role === 'owner' && body.paymentPermissions
            ? {
                adminPaymentCollectorUserIds: Array.isArray(
                  body.paymentPermissions.adminPaymentCollectorUserIds
                )
                  ? body.paymentPermissions.adminPaymentCollectorUserIds
                  : prev.paymentPermissions?.adminPaymentCollectorUserIds ?? [],
              }
            : prev.paymentPermissions,
        updatedAt: new Date().toISOString(),
        updatedBy: user.displayName,
      };
      db.saveClinicSettings(next);
      db.appendAuditLog({
        id: createId('aud'),
        timestamp: next.updatedAt,
        actor: user.displayName,
        actorRole: user.role,
        deviceId: body.deviceId || 'web-client',
        entityType: 'settings',
        entityId: next.id,
        action: 'update',
        summary: `Updated clinic settings (bodyModel=${next.selectedBodyModelId}, lifestyle=${next.enableLifestyleIntake})`,
        beforeValue: prev.selectedBodyModelId,
        afterValue: next.selectedBodyModelId,
        result: 'Success',
      });
      res.json({ ok: true, settings: db.getClinicSettingsForRole(user.role) });
    }
  );

  // SQLite Backup & Restore Endpoints (Owner/Admin create & verify; Owner-only restore)
  app.get(
    '/api/backups',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (_req, res) => {
      res.json({
        ok: true,
        backups: listBackups(db),
      });
    }
  );

  app.post(
    '/api/backups',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as { deviceId?: string };
      try {
        const backup = createBackup(
          db,
          user,
          body?.deviceId || 'web-client',
          'manual'
        );
        res.json({ ok: true, backup });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_BACKUP_CREATE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/backups/:id/verify',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      try {
        const verification = verifyBackup(db, req.params.id);
        res.json({ ok: true, verification });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_BACKUP_VERIFY_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/backups/:id/restore',
    ...requireActiveAuth,
    requireRole('owner'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as { confirmPhrase?: string; deviceId?: string };
      try {
        const result = restoreBackup(
          db,
          user,
          body?.deviceId || 'web-client',
          req.params.id,
          String(body?.confirmPhrase ?? '')
        );
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_BACKUP_RESTORE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  // Clinical Weight Tracking & Structured Session Documentation Endpoints
  app.get(
    '/api/patients/:id/weights',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'therapist', 'doctor', 'doctor_assistant'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      try {
        const weights = db.listPatientWeights(req.params.id, user);
        res.json({ ok: true, weights });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_WEIGHT_READ_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/patients/:id/weights',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'therapist', 'doctor', 'doctor_assistant'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        weightKg?: number | string;
        recordedDate?: string;
        notes?: string;
        deviceId?: string;
      };
      try {
        const measurement = db.recordWeightMeasurementAtomic({
          actor: user,
          deviceId: body?.deviceId || 'web-client',
          patientId: req.params.id,
          weightKg: Number(body?.weightKg),
          recordedDate: String(body?.recordedDate ?? ''),
          notes: body?.notes,
        });
        res.status(201).json({ ok: true, measurement });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_WEIGHT_SAVE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/patients/:id/weights/:weightId/correct',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'therapist', 'doctor', 'doctor_assistant'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        weightKg?: number | string;
        recordedDate?: string;
        reason?: string;
        notes?: string;
        deviceId?: string;
      };
      try {
        const result = db.correctWeightMeasurementAtomic({
          actor: user,
          deviceId: body?.deviceId || 'web-client',
          patientId: req.params.id,
          weightId: req.params.weightId,
          weightKg: Number(body?.weightKg),
          recordedDate: String(body?.recordedDate ?? ''),
          reason: String(body?.reason ?? ''),
          notes: body?.notes,
        });
        res.status(201).json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_WEIGHT_CORRECT_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.put(
    '/api/sessions/:id/documentation',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'therapist', 'doctor', 'doctor_assistant'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        documentation?: SessionDocumentationPayload;
        deviceId?: string;
      };
      if (!body?.documentation || typeof body.documentation !== 'object') {
        res.status(400).json({
          ok: false,
          errorCode: 'ERR_INVALID_DOCUMENTATION_PAYLOAD',
          error: 'Clinical documentation payload is required.',
        });
        return;
      }
      try {
        const result = db.saveSessionDocumentationAtomic({
          actor: user,
          deviceId: body.deviceId || 'web-client',
          sessionId: req.params.id,
          documentation: body.documentation,
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_SESSION_DOC_SAVE_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  // Technical Monitoring Endpoints
  app.get(
    '/api/monitoring/issues',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'it_support'),
    (_req, res) => {
      res.json({
        ok: true,
        issues: db.listTechnicalIssues(),
      });
    }
  );

  app.post('/api/monitoring/issues', ...requireActiveAuth, (req: AuthenticatedRequest, res) => {
    const user = req.clinicUser!;
    const raw = req.body as { issue?: TechnicalIssue } | TechnicalIssue;
    const candidate =
      raw && typeof raw === 'object' && 'issue' in raw && raw.issue
        ? raw.issue
        : (raw as TechnicalIssue);
    if (!candidate?.description) {
      res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_ISSUE' });
      return;
    }
    const isPrivileged =
      user.role === 'owner' || user.role === 'admin' || user.role === 'it_support';
    const safeId = isPrivileged && candidate.id ? candidate.id : createId('iss');
    db.upsertTechnicalIssue({
      ...candidate,
      id: safeId,
      timestamp: candidate.timestamp || new Date().toISOString(),
      status: isPrivileged ? candidate.status || 'Open' : 'Open',
      module: sanitizeLogString(candidate.module || 'client'),
      description: sanitizeLogString(candidate.description),
      errorCode: sanitizeLogString(candidate.errorCode || 'ERR_CLIENT'),
      assignee: isPrivileged
        ? sanitizeLogString(candidate.assignee || 'Clinic Admin')
        : 'Clinic Admin',
      resolutionNotes: isPrivileged
        ? sanitizeLogString(candidate.resolutionNotes || '')
        : '',
    });
    res.json({ ok: true, id: safeId });
  });

  app.patch(
    '/api/monitoring/issues/:id',
    ...requireActiveAuth,
    requireRole('owner', 'admin', 'it_support'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const issueId = req.params.id;
      const body = req.body as {
        status?: TechnicalIssueStatus;
        assignee?: string;
        resolutionNotes?: string;
        deviceId?: string;
      };
      const all = db.listTechnicalIssues();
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
          body.assignee !== undefined ? sanitizeLogString(body.assignee) : existing.assignee,
        resolutionNotes:
          body.resolutionNotes !== undefined
            ? sanitizeLogString(body.resolutionNotes)
            : existing.resolutionNotes,
        resolutionTimestamp:
          nextStatus === 'Resolved' || nextStatus === 'Closed'
            ? existing.resolutionTimestamp ?? new Date().toISOString()
            : undefined,
      };
      db.upsertTechnicalIssue(updated);
      db.appendAuditLog({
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

  // Isolated Demo Environment Status & Admin-Only Management Endpoints
  app.get('/api/demo/status', (_req, res) => {
    if (!demoController) {
      res.json({
        ok: true,
        demoMode: false,
        demoAllowed: false,
        datasetVersion: '',
      });
      return;
    }
    res.json({
      ok: true,
      ...demoController.getStatus(),
    });
  });

  app.post(
    '/api/demo/seed',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      if (!demoController || !demoController.isDemoAllowed()) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_DEMO_DISABLED_IN_PRODUCTION',
          error: 'Demo environment controls are disabled in production.',
        });
        return;
      }
      const user = req.clinicUser!;
      const body = req.body as { enableDemoMode?: boolean; deviceId?: string };
      const enableDemoMode =
        typeof body?.enableDemoMode === 'boolean' ? body.enableDemoMode : true;
      try {
        const result = demoController.ensureDemoSeededIdempotent({
          actor: user,
          deviceId: sanitizeLogString(String(body?.deviceId || 'web-client')),
          enableDemoMode,
          activeSessionId: req.clinicSessionId,
        });
        if (result.switchedMode) {
          clearSessionCookie(res, IS_PROD || isSecureRequest(req));
        }
        res.json({
          ok: true,
          seededNow: result.seededNow,
          reauthRequired: result.switchedMode,
          ...result.status,
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_DEMO_SEED_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/demo/reset',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      if (!demoController || !demoController.isDemoAllowed()) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_DEMO_DISABLED_IN_PRODUCTION',
          error: 'Demo environment controls are disabled in production.',
        });
        return;
      }
      const user = req.clinicUser!;
      const body = req.body as { confirmPhrase?: string; deviceId?: string };
      try {
        const summary = demoController.resetDemoDatabase({
          confirmPhrase: String(body?.confirmPhrase ?? ''),
          actor: user,
          activeSessionId: req.clinicSessionId,
          deviceId: sanitizeLogString(String(body?.deviceId || 'web-client')),
        });
        res.json({ ok: true, ...summary });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_DEMO_RESET_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  app.post(
    '/api/demo/mode',
    ...requireActiveAuth,
    requireRole('owner', 'admin'),
    (req: AuthenticatedRequest, res) => {
      if (!demoController || !demoController.isDemoAllowed()) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_DEMO_DISABLED_IN_PRODUCTION',
          error: 'Demo mode switching is disabled in production.',
        });
        return;
      }
      const user = req.clinicUser!;
      const body = req.body as { enabled?: boolean; deviceId?: string };
      if (typeof body?.enabled !== 'boolean') {
        res.status(400).json({
          ok: false,
          errorCode: 'ERR_INVALID_DEMO_MODE_VALUE',
          error: 'Boolean enabled flag is required.',
        });
        return;
      }
      try {
        const status = demoController.setDemoMode({
          enabled: body.enabled,
          actor: user,
          deviceId: sanitizeLogString(String(body?.deviceId || 'web-client')),
        });
        // Clear session cookie so browser cleanly re-authenticates into the target DB with zero cache leakage
        clearSessionCookie(res, IS_PROD || isSecureRequest(req));
        res.json({ ok: true, ...status, reauthRequired: true });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERR_DEMO_MODE_SWITCH_FAILED';
        res.status(mapDomainErrorStatus(code)).json({
          ok: false,
          errorCode: code,
          error: code,
        });
      }
    }
  );

  return app;
}

async function startServer() {
  const demoController = new DemoModeController({
    realDb: clinicDb,
    env: process.env,
  });
  const app = createClinicApp(clinicDb, demoController);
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

const isMainEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainEntry) {
  startServer().catch((err) => {
    console.error('Failed to start Clinic OS server:', err);
    process.exit(1);
  });
}
