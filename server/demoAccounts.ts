import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { UserRole } from '../src/types/clinic.ts';

export interface DemoAccountConfig {
  enabled: boolean;
  password?: string;
}

export interface DemoAccountEnvironment {
  NODE_ENV?: string;
  CLINIC_DEMO_MODE?: string;
  CLINIC_DEMO_PASSWORD?: string;
}

export interface DemoAccountPublicInfo {
  username: string;
  role: UserRole;
  displayName: string;
  title: string;
}

interface DemoAccountDefinition extends DemoAccountPublicInfo {
  id: string;
  employeeId: string | null;
  therapistId: string | null;
  initials: string;
  avatarUrl: string | null;
}

const DEMO_ACCOUNTS: DemoAccountDefinition[] = [
  {
    id: 'usr-owner',
    username: 'clara.chen',
    role: 'owner',
    displayName: 'Dr. Clara Chen',
    title: 'Clinic Director & Senior PT',
    employeeId: 'emp-3',
    therapistId: 'ther-1',
    initials: 'CC',
    avatarUrl: '/src/assets/images/doctor_chief_surgeon_1794648265653.jpg',
  },
  {
    id: 'usr-reception',
    username: 'layla.hassan',
    role: 'receptionist',
    displayName: 'Layla Hassan',
    title: 'Lead Receptionist',
    employeeId: 'emp-1',
    therapistId: null,
    initials: 'LH',
    avatarUrl: null,
  },
  {
    id: 'usr-reception-evening',
    username: 'omar.mansoor',
    role: 'receptionist',
    displayName: 'Omar Al-Mansoor',
    title: 'Evening Front Desk',
    employeeId: 'emp-2',
    therapistId: null,
    initials: 'OM',
    avatarUrl: null,
  },
  {
    id: 'usr-therapist',
    username: 'alex.bennett',
    role: 'therapist',
    displayName: 'Dr. Alexander Bennett',
    title: 'Senior Sports PT',
    employeeId: null,
    therapistId: 'ther-2',
    initials: 'AB',
    avatarUrl: '/src/assets/images/doctor_attending_male_1794648265960.jpg',
  },
  {
    id: 'usr-admin',
    username: 'nadia.admin',
    role: 'admin',
    displayName: 'Nadia Farid',
    title: 'Clinic Operations Admin',
    employeeId: 'emp-4',
    therapistId: null,
    initials: 'NF',
    avatarUrl: null,
  },
];

export function getDemoAccountConfig(
  env: DemoAccountEnvironment = process.env
): DemoAccountConfig {
  if (env.NODE_ENV !== 'development' || env.CLINIC_DEMO_MODE !== 'true') {
    return { enabled: false };
  }

  const password = env.CLINIC_DEMO_PASSWORD;
  if (!password?.trim()) {
    throw new Error(
      'CLINIC_DEMO_PASSWORD is required when local development demo mode is enabled.'
    );
  }

  return { enabled: true, password };
}

export function listDemoAccountPublicInfo(
  config: DemoAccountConfig
): DemoAccountPublicInfo[] {
  if (!config.enabled) return [];
  return DEMO_ACCOUNTS.map(({ username, role, displayName, title }) => ({
    username,
    role,
    displayName,
    title,
  }));
}

export function isDemoAccountIdentity(user: {
  id: string;
  username: string;
}): boolean {
  const normalizedUsername = user.username.trim().toLowerCase();
  return DEMO_ACCOUNTS.some(
    (account) =>
      account.id === user.id || account.username === normalizedUsername
  );
}

export function provisionDemoAccounts(
  db: DatabaseSync,
  config: DemoAccountConfig,
  hashPassword: (password: string) => string,
  verifyPassword: (password: string, storedHash: string) => boolean
): void {
  if (!config.enabled || !config.password) return;

  const insert = db.prepare(
    `INSERT OR IGNORE INTO users
      (id, username, password_hash, role, display_name, employee_id, therapist_id, title, initials, avatar_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const find = db.prepare(
    'SELECT password_hash FROM users WHERE id = ? AND username = ?'
  );
  const updatePassword = db.prepare(
    'UPDATE users SET password_hash = ? WHERE id = ? AND username = ?'
  );

  for (const account of DEMO_ACCOUNTS) {
    insert.run(
      account.id,
      account.username,
      hashPassword(config.password),
      account.role,
      account.displayName,
      account.employeeId,
      account.therapistId,
      account.title,
      account.initials,
      account.avatarUrl
    );

    const existing = find.get(account.id, account.username) as
      | { password_hash: string }
      | undefined;
    if (existing && !verifyPassword(config.password, existing.password_hash)) {
      updatePassword.run(
        hashPassword(config.password) as SQLInputValue,
        account.id,
        account.username
      );
    }
  }
}