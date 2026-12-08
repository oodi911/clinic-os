import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type express from 'express';
import { ClinicDatabase, hashPassword } from './database.ts';
import { createClinicApp, setSessionCookie } from '../server.ts';

function tempDatabase(seedInitialData = false): { db: ClinicDatabase; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-os-login-rate-'));
  return { db: new ClinicDatabase(path.join(dir, 'test.sqlite'), seedInitialData), dir };
}

test('HTTPS session cookies emit SameSite=None; Secure; Partitioned and local HTTP emits SameSite=Lax without Secure', () => {
  let header = '';
  const res = {
    setHeader: (name: string, value: string) => {
      assert.equal(name, 'Set-Cookie');
      header = value;
    },
  } as unknown as express.Response;

  setSessionCookie(res, 'synthetic-session', true);
  assert.match(header, /Secure/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=None/);
  assert.match(header, /Partitioned/);

  header = '';
  setSessionCookie(res, 'synthetic-session', false);
  assert.doesNotMatch(header, /Secure/);
  assert.doesNotMatch(header, /Partitioned/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
});

test('login failures are counted atomically in the shared database and can clear', () => {
  const { db, dir } = tempDatabase();
  try {
    const key = 'hashed-rate-key';
    const windowMs = 1000;
    const now = 100;

    assert.equal(db.isLoginRateLimited(key, 2, windowMs, now), false);
    assert.equal(db.recordLoginFailure(key, windowMs, now), 1);
    assert.equal(db.recordLoginFailure(key, windowMs, now + 10), 2);
    assert.equal(db.isLoginRateLimited(key, 2, windowMs, now + 10), true);
    assert.equal(db.isLoginRateLimited(key, 2, windowMs, now + windowMs), false);

    db.clearLoginFailures(key);
    assert.equal(db.isLoginRateLimited(key, 2, windowMs, now + 10), false);
  } finally {
    db.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('persistent login rate limiting survives a new database connection', () => {
  const { db, dir } = tempDatabase();
  try {
    const dbPath = path.join(dir, 'test.sqlite');
    const key = 'hashed-rate-key';
    const windowMs = 60_000;
    const now = Date.now();

    db.recordLoginFailure(key, windowMs, now);
    db.recordLoginFailure(key, windowMs, now);
    assert.equal(db.isLoginRateLimited(key, 2, windowMs, now), true);
    db.db.close();

    const reopened = new ClinicDatabase(dbPath, false);
    try {
      assert.equal(reopened.isLoginRateLimited(key, 2, windowMs, now), true);
    } finally {
      reopened.db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('login endpoint returns 429 after repeated invalid synthetic credentials', async () => {
  const { db, dir } = tempDatabase();
  try {
    db.db
      .prepare(
        `INSERT INTO users (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
         VALUES ('synthetic-user', 'synthetic.user', ?, 'owner', 'Synthetic User', NULL, NULL, 'Test', 'SU', NULL)`
      )
      .run(hashPassword('synthetic-test-password'));

    const app = createClinicApp(db);
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.on('listening', resolve));
    const address = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const attempts = 8;
      for (let i = 0; i < attempts; i += 1) {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'synthetic.user', password: 'wrong-synthetic-password' }),
        });
        assert.equal(res.status, 401);
      }

      const limited = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'synthetic.user', password: 'wrong-synthetic-password' }),
      });
      assert.equal(limited.status, 429);
      const data = (await limited.json()) as { errorCode: string; error: string };
      assert.equal(data.errorCode, 'ERR_LOGIN_RATE_LIMITED');
      assert.doesNotMatch(data.error, /synthetic\.user|wrong-synthetic-password|synthetic-test-password/);

      const successAfterLimit = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'synthetic.user', password: 'synthetic-test-password' }),
      });
      assert.equal(successAfterLimit.status, 429);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  } finally {
    db.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
