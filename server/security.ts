import type { Request } from 'express';

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
}

interface AttemptBucket {
  timestamps: number[];
}

export class LoginRateLimiter {
  private readonly accountBuckets = new Map<string, AttemptBucket>();
  private readonly ipBuckets = new Map<string, AttemptBucket>();
  private readonly windowMs: number;
  private readonly maxPerAccount: number;
  private readonly maxPerIp: number;

  constructor(options?: {
    windowMs?: number;
    maxPerAccount?: number;
    maxPerIp?: number;
  }) {
    this.windowMs = options?.windowMs ?? 15 * 60 * 1000;
    this.maxPerAccount = options?.maxPerAccount ?? 5;
    this.maxPerIp = options?.maxPerIp ?? 25;
  }

  private prune(bucket: AttemptBucket | undefined, now: number): number[] {
    if (!bucket) return [];
    const cutoff = now - this.windowMs;
    const active = bucket.timestamps.filter((t) => t > cutoff);
    bucket.timestamps = active;
    return active;
  }

  private cleanupStale(now: number): void {
    if (this.accountBuckets.size > 2000) {
      for (const [k, b] of this.accountBuckets.entries()) {
        if (this.prune(b, now).length === 0) this.accountBuckets.delete(k);
      }
    }
    if (this.ipBuckets.size > 2000) {
      for (const [k, b] of this.ipBuckets.entries()) {
        if (this.prune(b, now).length === 0) this.ipBuckets.delete(k);
      }
    }
  }

  private accountKey(ip: string, username: string): string {
    return `${ip.trim().toLowerCase()}::${username.trim().toLowerCase()}`;
  }

  check(ip: string, username: string, now = Date.now()): RateLimitDecision {
    const accKey = this.accountKey(ip, username);
    const normIp = ip.trim().toLowerCase() || 'unknown';

    const accHits = this.prune(this.accountBuckets.get(accKey), now);
    const ipHits = this.prune(this.ipBuckets.get(normIp), now);

    if (accHits.length >= this.maxPerAccount) {
      const oldest = accHits[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.windowMs - now) / 1000)
      );
      return {
        allowed: false,
        retryAfterSeconds,
        remainingAttempts: 0,
      };
    }

    if (ipHits.length >= this.maxPerIp) {
      const oldest = ipHits[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.windowMs - now) / 1000)
      );
      return {
        allowed: false,
        retryAfterSeconds,
        remainingAttempts: 0,
      };
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remainingAttempts: Math.min(
        this.maxPerAccount - accHits.length,
        this.maxPerIp - ipHits.length
      ),
    };
  }

  recordFailure(ip: string, username: string, now = Date.now()): void {
    this.cleanupStale(now);
    const accKey = this.accountKey(ip, username);
    const normIp = ip.trim().toLowerCase() || 'unknown';

    const accBucket = this.accountBuckets.get(accKey) ?? { timestamps: [] };
    this.prune(accBucket, now);
    accBucket.timestamps.push(now);
    this.accountBuckets.set(accKey, accBucket);

    const ipBucket = this.ipBuckets.get(normIp) ?? { timestamps: [] };
    this.prune(ipBucket, now);
    ipBucket.timestamps.push(now);
    this.ipBuckets.set(normIp, ipBucket);
  }

  recordSuccess(ip: string, username: string): void {
    const accKey = this.accountKey(ip, username);
    this.accountBuckets.delete(accKey);
  }
}

export function isSecureRequest(req: Pick<Request, 'secure' | 'headers'>): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    const first = forwardedProto.split(',')[0]?.trim().toLowerCase();
    if (first === 'https') return true;
  }
  return false;
}

export function buildSessionCookieHeader(
  cookieName: string,
  sessionId: string,
  isHttps: boolean,
  maxAgeSeconds = 60 * 60 * 12
): string {
  const attributes = [
    `${cookieName}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    attributes.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attributes.push('SameSite=Lax');
  }
  return attributes.join('; ');
}

export function buildClearSessionCookieHeader(
  cookieName: string,
  isHttps: boolean
): string {
  const attributes = [
    `${cookieName}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
  ];
  if (isHttps) {
    attributes.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attributes.push('SameSite=Lax');
  }
  return attributes.join('; ');
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^127\.0\.0\.1(?=:|$)/, 'localhost');
}

export function isTrustedOriginRequest(
  req: Pick<Request, 'method' | 'headers'>
): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') {
    // Same-origin non-browser or server-to-server requests without Origin
    return true;
  }
  const rawHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0]
      : undefined) ||
    (typeof req.headers.host === 'string' ? req.headers.host : '');

  if (!rawHost) return false;

  try {
    const parsedOrigin = new URL(originHeader);
    return normalizeHost(parsedOrigin.host) === normalizeHost(rawHost);
  } catch {
    return false;
  }
}

export function getClientIp(req: Pick<Request, 'ip' | 'headers' | 'socket'>): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}
