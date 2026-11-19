import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  getDemoAccountConfig,
  isDemoAccountIdentity,
  listDemoAccountPublicInfo,
  provisionDemoAccounts,
} from './demoAccounts';

function createUsersDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      display_name TEXT NOT NULL,
      employee_id TEXT,
      therapist_id TEXT,
      title TEXT NOT NULL,
      initials TEXT NOT NULL,
      avatar_url TEXT
    )
  `);
  return db;
}

const testHash = (password: string) => `test-hash:${password}`;
const testVerify = (password: string, storedHash: string) =>
  storedHash === testHash(password);

test('demo mode is disabled by default and always disabled in production', () => {
  assert.deepEqual(getDemoAccountConfig({}), { enabled: false });
  assert.deepEqual(
    getDemoAccountConfig({ NODE_ENV: 'development' }),
    { enabled: false }
  );
  assert.deepEqual(
    getDemoAccountConfig({
      NODE_ENV: 'production',
      CLINIC_DEMO_MODE: 'true',
      CLINIC_DEMO_PASSWORD: 'local-only-test-password',
    }),
    { enabled: false }
  );
  assert.deepEqual(
    getDemoAccountConfig({
      NODE_ENV: 'test',
      CLINIC_DEMO_MODE: 'true',
      CLINIC_DEMO_PASSWORD: 'local-only-test-password',
    }),
    { enabled: false }
  );
});

test('development demo mode requires an explicit password and returns no credentials', () => {
  assert.throws(
    () => getDemoAccountConfig({ NODE_ENV: 'development', CLINIC_DEMO_MODE: 'true' }),
    /CLINIC_DEMO_PASSWORD is required/
  );

  const config = getDemoAccountConfig({
    NODE_ENV: 'development',
    CLINIC_DEMO_MODE: 'true',
    CLINIC_DEMO_PASSWORD: 'local-only-test-password',
  });
  const accounts = listDemoAccountPublicInfo(config);
  assert.equal(config.enabled, true);
  assert.equal(accounts.length, 5);
  assert.ok(accounts.every((account) => !('password' in account)));
});

test('fresh production initialization provisions no demo users', () => {
  const db = createUsersDb();
  try {
    provisionDemoAccounts(
      db,
      getDemoAccountConfig({ NODE_ENV: 'production', CLINIC_DEMO_MODE: 'true' }),
      testHash,
      testVerify
    );
    const count = db.prepare('SELECT COUNT(*) AS count FROM users').get() as {
      count: number;
    };
    assert.equal(count.count, 0);
    assert.deepEqual(listDemoAccountPublicInfo({ enabled: false }), []);
  } finally {
    db.close();
  }
});

test('fresh development initialization provisions demo users with configured password only', () => {
  const db = createUsersDb();
  try {
    const config = getDemoAccountConfig({
      NODE_ENV: 'development',
      CLINIC_DEMO_MODE: 'true',
      CLINIC_DEMO_PASSWORD: 'local-only-test-password',
    });
    provisionDemoAccounts(db, config, testHash, testVerify);

    const users = db.prepare('SELECT id, password_hash FROM users').all() as Array<{
      id: string;
      password_hash: string;
    }>;
    assert.equal(users.length, 5);
    assert.ok(users.every((user) => user.password_hash === testHash(config.password!)));
    assert.equal(
      isDemoAccountIdentity({ id: 'usr-owner', username: 'clara.chen' }),
      true
    );
  } finally {
    db.close();
  }
});

test('upgrade initialization preserves non-demo users and is idempotent', () => {
  const db = createUsersDb();
  try {
    db.prepare(
      `INSERT INTO users
        (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'usr-owner',
      'clara.chen',
      'legacy-demo-hash',
      'owner',
      'Existing Owner',
      'emp-3',
      'ther-1',
      'Existing Title',
      'EO',
      null
    );
    db.prepare(
      `INSERT INTO users
        (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'usr-production-user',
      'clinic.owner',
      'existing-production-hash',
      'owner',
      'Production Owner',
      'emp-prod',
      null,
      'Owner',
      'PO',
      null
    );

    const beforeProductionUpgrade = db
      .prepare('SELECT id, username, password_hash FROM users ORDER BY id')
      .all();
    provisionDemoAccounts(
      db,
      getDemoAccountConfig({ NODE_ENV: 'production', CLINIC_DEMO_MODE: 'true' }),
      testHash,
      testVerify
    );
    const afterProductionUpgrade = db
      .prepare('SELECT id, username, password_hash FROM users ORDER BY id')
      .all();
    assert.deepEqual(afterProductionUpgrade, beforeProductionUpgrade);

    const devConfig = getDemoAccountConfig({
      NODE_ENV: 'development',
      CLINIC_DEMO_MODE: 'true',
      CLINIC_DEMO_PASSWORD: 'local-only-test-password',
    });
    provisionDemoAccounts(db, devConfig, testHash, testVerify);
    provisionDemoAccounts(db, devConfig, testHash, testVerify);

    const users = db.prepare('SELECT id, username, password_hash FROM users').all() as Array<{
      id: string;
      username: string;
      password_hash: string;
    }>;
    assert.equal(users.length, 6);
    assert.equal(
      users.find((user) => user.id === 'usr-owner')?.password_hash,
      testHash(devConfig.password!)
    );
    assert.equal(
      users.find((user) => user.id === 'usr-production-user')?.password_hash,
      'existing-production-hash'
    );

    const beforeProductionStart = JSON.stringify(users);
    provisionDemoAccounts(
      db,
      getDemoAccountConfig({ NODE_ENV: 'production', CLINIC_DEMO_MODE: 'true' }),
      testHash,
      testVerify
    );
    const afterProductionStart = db
      .prepare('SELECT id, username, password_hash FROM users')
      .all();
    assert.equal(JSON.stringify(afterProductionStart), beforeProductionStart);
    assert.equal(
      isDemoAccountIdentity({ id: 'usr-admin', username: 'nadia.admin' }),
      true
    );
    assert.equal(
      isDemoAccountIdentity({ id: 'usr-production-user', username: 'clinic.owner' }),
      false
    );
  } finally {
    db.close();
  }
});