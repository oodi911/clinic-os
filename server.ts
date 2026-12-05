import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  TechnicalIssue,
  TechnicalIssueStatus,
  TreatmentPlan,
  UserRole,
} from './src/types/clinic.ts';
import {
  clinicDb,
  sanitizeLogString,
  verifyPassword,
} from './server/database.ts';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  getClientIp,
  isSecureRequest,
  isTrustedOriginRequest,
  LoginRateLimiter,
} from './server/security.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE_NAME = 'clinic_os_session';
const loginRateLimiter = new LoginRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxPerAccount: 5,
  maxPerIp: 25,
});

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

function setSessionCookie(
  req: express.Request,
  res: express.Response,
  sessionId: string
): void {
  const useSecure = IS_PROD || isSecureRequest(req);
  res.setHeader(
    'Set-Cookie',
    buildSessionCookieHeader(SESSION_COOKIE_NAME, sessionId, useSecure)
  );
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const useSecure = IS_PROD || isSecureRequest(req);
  res.setHeader(
    'Set-Cookie',
    buildClearSessionCookieHeader(SESSION_COOKIE_NAME, useSecure)
  );
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function recordServerMonitoringIssue(params: {
  category: TechnicalIssue['category'];
  severity: TechnicalIssue['severity'];
  module: string;
  description: string;
  errorCode: string;
  deviceId?: string;
}): void {
  try {
    clinicDb.upsertTechnicalIssue({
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
  const session = clinicDb.getSessionUser(token);
  if (!session) {
    clearSessionCookie(req, res);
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
      clinicDb.appendAuditLog({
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

function mapDomainErrorStatus(code: string): number {
  if (
    code === 'ERR_INVOICE_NOT_FOUND' ||
    code === 'ERR_CUSTODY_ACCOUNT_NOT_FOUND' ||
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));

  // Baseline security headers (preserve iframe compatibility for embedded preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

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
    res.json({
      ok: true,
      accounts: clinicDb.listDemoAccounts(),
    });
  });

  // Real Password-Verified Authentication with Sliding-Window Rate Limiting
  app.post('/api/auth/login', (req, res) => {
    const body = req.body as { username?: string; password?: string };
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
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

    const rateDecision = loginRateLimiter.check(clientIp, username);
    if (!rateDecision.allowed) {
      res.setHeader('Retry-After', String(rateDecision.retryAfterSeconds));
      clinicDb.appendAuditLog({
        id: createId('aud'),
        timestamp: new Date().toISOString(),
        actor: sanitizeLogString(username || 'unknown'),
        actorRole: 'system',
        deviceId,
        entityType: 'auth',
        entityId: sanitizeLogString(username || 'unknown'),
        action: 'login',
        summary: `Rate-limited sign-in attempts for ${sanitizeLogString(username)} (retry in ${rateDecision.retryAfterSeconds}s)`,
        result: 'Failure',
        errorCode: 'ERR_RATE_LIMITED',
      });
      res.status(429).json({
        ok: false,
        errorCode: 'ERR_RATE_LIMITED',
        retryAfterSeconds: rateDecision.retryAfterSeconds,
        error: `Too many failed sign-in attempts. Try again in ${Math.ceil(rateDecision.retryAfterSeconds / 60)} minute(s).`,
      });
      return;
    }

    const row = clinicDb.getUserByUsername(username);
    if (!row || !verifyPassword(password, row.password_hash)) {
      loginRateLimiter.recordFailure(clientIp, username);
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

    loginRateLimiter.recordSuccess(clientIp, username);
    const user = clinicDb.mapUserRow(row);
    const session = clinicDb.createSession(user.id);
    setSessionCookie(req, res, session.sessionId);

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
      res.status(200).json({ ok: false, authenticated: false, session: null });
      return;
    }
    const session = clinicDb.getSessionUser(token);
    if (!session) {
      clearSessionCookie(req, res);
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
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Role-Filtered Authoritative Clinic Snapshot
  app.get(
    '/api/sync/state',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const state = clinicDb.getFullState(user.role);
      res.json({
        ok: true,
        ...state,
      });
    }
  );

  // Bidirectional Offline Sync Push
  app.post(
    '/api/sync/push',
    requireAuth,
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
    requireAuth,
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
      const saved = clinicDb.upsertPatient({ actor: user, deviceId, patient });
      res.json({ ok: true, patient: saved });
    }
  );

  // Versioned Treatment Plans
  app.post(
    '/api/plans',
    requireAuth,
    requireRole('owner', 'admin', 'therapist', 'receptionist'),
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
    requireAuth,
    requireRole('owner', 'admin', 'therapist', 'receptionist'),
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
  app.get('/api/payment-methods', requireAuth, (_req, res) => {
    res.json({ ok: true, paymentMethods: clinicDb.listPaymentMethods() });
  });

  app.post(
    '/api/payment-methods',
    requireAuth,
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
    requireAuth,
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
    requireAuth,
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
    requireAuth,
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
    requireAuth,
    requireRole('owner', 'admin', 'receptionist'),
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
    requireAuth,
    requireRole('owner', 'admin', 'receptionist'),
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
        recordServerMonitoringIssue({
          category: 'Financial',
          severity: 'High',
          module: 'POST /api/payments/split',
          description: `Split payment atomic commit rejected: ${code}`,
          errorCode: code,
          deviceId: body.deviceId,
        });
        res.status(mapDomainErrorStatus(code)).json({ ok: false, errorCode: code, error: code });
      }
    }
  );

  // Receipt Reprint Logging & ESC/POS Bridge
  app.post(
    '/api/receipts/:txId/reprint',
    requireAuth,
    requireRole('owner', 'admin', 'receptionist'),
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
    requireAuth,
    requireRole('owner', 'admin', 'receptionist'),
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
    requireAuth,
    requireRole('owner', 'admin', 'receptionist'),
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
          error: code,
        });
      }
    }
  );

  // Atomic Refund Settlement: Option A (Cash -> Drawer Deduction) | Option B (InstaPay -> Mandatory Proof)
  app.post(
    '/api/refunds',
    requireAuth,
    requireRole('owner', 'admin', 'receptionist'),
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
        recordServerMonitoringIssue({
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
    requireAuth,
    requireRole('owner', 'admin', 'receptionist'),
    (req: AuthenticatedRequest, res) => {
      const user = req.clinicUser!;
      const body = req.body as {
        openingBalance?: number;
        currency?: CurrencyCode;
        deviceId?: string;
      };
      const employeeId = user.employeeId || 'emp-3';
      const openingBalance = Math.max(
        0,
        Math.round(Number(body?.openingBalance ?? 0) * 100) / 100
      );
      const targetCurrency: CurrencyCode =
        body?.currency ?? clinicDb.getClinicSettings().activeCurrency ?? 'EGP';

      try {
        const account = clinicDb.inTransaction(() => {
          const state = clinicDb.getFullState('owner');
          const existing = state.custodyAccounts.find(
            (a) =>
              a.employeeId === employeeId &&
              a.status === 'Open' &&
              (a.currency ?? 'USD') === targetCurrency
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
    requireAuth,
    requireRole('owner', 'admin', 'receptionist'),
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
    requireAuth,
    requireRole('owner', 'admin'),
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

  // Clinic Settings (Owner: full control; Admin: clinic operations & printer, blocked from discountPolicy & activeCurrency)
  app.put(
    '/api/settings',
    requireAuth,
    requireRole('owner', 'admin'),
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

      if (user.role !== 'owner' && (touchesDiscountPolicy || touchesCurrency)) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_FORBIDDEN_OWNER_ONLY',
          error: 'Only Super Admin (Owner) can modify discount policy or currency.',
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
      clinicDb.appendAuditLog({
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
      res.json({ ok: true, settings: next });
    }
  );

  // Technical Monitoring Endpoints
  app.get(
    '/api/monitoring/issues',
    requireAuth,
    requireRole('owner', 'admin'),
    (_req, res) => {
      res.json({
        ok: true,
        issues: clinicDb.listTechnicalIssues(),
      });
    }
  );

  app.post(
    '/api/monitoring/issues',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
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
      const isPrivileged = user.role === 'owner' || user.role === 'admin';
      const safeId = isPrivileged && candidate.id ? candidate.id : createId('iss');
      clinicDb.upsertTechnicalIssue({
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
    }
  );

  app.patch(
    '/api/monitoring/issues/:id',
    requireAuth,
    requireRole('owner', 'admin'),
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

startServer().catch((err) => {
  console.error('Failed to start Clinic OS server:', err);
  process.exit(1);
});
