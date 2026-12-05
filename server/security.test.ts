import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  isSecureRequest,
  isTrustedOriginRequest,
  LoginRateLimiter,
} from './security';

test('LoginRateLimiter enforces per-account sliding window and resets on success', () => {
  const limiter = new LoginRateLimiter({
    windowMs: 60_000,
    maxPerAccount: 3,
    maxPerIp: 10,
  });
  const t0 = 1_700_000_000_000;

  assert.equal(limiter.check('10.0.0.1', 'clara.chen', t0).allowed, true);
  limiter.recordFailure('10.0.0.1', 'clara.chen', t0 + 100);
  limiter.recordFailure('10.0.0.1', 'clara.chen', t0 + 200);
  limiter.recordFailure('10.0.0.1', 'clara.chen', t0 + 300);

  const blocked = limiter.check('10.0.0.1', 'clara.chen', t0 + 400);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 59);

  // Different account on same IP is still allowed under IP cap
  assert.equal(limiter.check('10.0.0.1', 'layla.hassan', t0 + 400).allowed, true);

  // After window expires, account is unlocked
  assert.equal(limiter.check('10.0.0.1', 'clara.chen', t0 + 61_000).allowed, true);

  // Record 2 failures then success clears account bucket
  limiter.recordFailure('10.0.0.2', 'nadia.admin', t0 + 70_000);
  limiter.recordFailure('10.0.0.2', 'nadia.admin', t0 + 70_100);
  limiter.recordSuccess('10.0.0.2', 'nadia.admin');
  const afterSuccess = limiter.check('10.0.0.2', 'nadia.admin', t0 + 70_200);
  assert.equal(afterSuccess.allowed, true);
  assert.equal(afterSuccess.remainingAttempts, 3);
});

test('LoginRateLimiter enforces IP-wide cap against username spraying', () => {
  const limiter = new LoginRateLimiter({
    windowMs: 60_000,
    maxPerAccount: 5,
    maxPerIp: 4,
  });
  const t0 = 1_700_000_000_000;
  limiter.recordFailure('192.168.1.9', 'user1', t0);
  limiter.recordFailure('192.168.1.9', 'user2', t0 + 10);
  limiter.recordFailure('192.168.1.9', 'user3', t0 + 20);
  limiter.recordFailure('192.168.1.9', 'user4', t0 + 30);

  const decision = limiter.check('192.168.1.9', 'user5', t0 + 40);
  assert.equal(decision.allowed, false);
});

test('Session cookie builder sets Secure, SameSite=None, Partitioned on HTTPS and SameSite=Lax on HTTP', () => {
  const httpsCookie = buildSessionCookieHeader('clinic_os_session', 'abc123', true, 3600);
  assert.match(httpsCookie, /HttpOnly/);
  assert.match(httpsCookie, /Secure/);
  assert.match(httpsCookie, /SameSite=None/);
  assert.match(httpsCookie, /Partitioned/);

  const httpCookie = buildSessionCookieHeader('clinic_os_session', 'abc123', false, 3600);
  assert.match(httpCookie, /HttpOnly/);
  assert.match(httpCookie, /SameSite=Lax/);
  assert.doesNotMatch(httpCookie, /Secure/);

  const clearHttps = buildClearSessionCookieHeader('clinic_os_session', true);
  assert.match(clearHttps, /Max-Age=0/);
  assert.match(clearHttps, /Secure/);
  assert.match(clearHttps, /SameSite=None/);
});

test('isSecureRequest detects direct TLS and x-forwarded-proto https', () => {
  assert.equal(isSecureRequest({ secure: true, headers: {} }), true);
  assert.equal(
    isSecureRequest({ secure: false, headers: { 'x-forwarded-proto': 'https, http' } }),
    true
  );
  assert.equal(
    isSecureRequest({ secure: false, headers: { 'x-forwarded-proto': 'http' } }),
    false
  );
});

test('isTrustedOriginRequest blocks cross-origin mutations and allows same-origin', () => {
  assert.equal(
    isTrustedOriginRequest({
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
    }),
    true
  );
  assert.equal(
    isTrustedOriginRequest({
      method: 'POST',
      headers: { host: 'localhost:3000', origin: 'http://127.0.0.1:3000' },
    }),
    true
  );
  assert.equal(
    isTrustedOriginRequest({
      method: 'POST',
      headers: { host: 'clinic.example.com', origin: 'https://evil.attacker.com' },
    }),
    false
  );
  assert.equal(
    isTrustedOriginRequest({
      method: 'GET',
      headers: { host: 'clinic.example.com', origin: 'https://evil.attacker.com' },
    }),
    true
  );
});
