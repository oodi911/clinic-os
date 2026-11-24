import { AuthSession, UserRole } from '../types/clinic';

export interface DemoStaffAccount {
  username: string;
  role: UserRole;
  displayName: string;
  title: string;
}

export async function fetchDemoAccounts(): Promise<DemoStaffAccount[]> {
  const res = await fetch('/api/auth/demo-accounts', {
    credentials: 'include',
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { accounts?: DemoStaffAccount[] };
  return data.accounts ?? [];
}

export async function fetchCurrentSession(): Promise<AuthSession | null> {
  const res = await fetch('/api/auth/session', {
    credentials: 'include',
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { ok?: boolean; session?: AuthSession };
  return data.ok && data.session ? data.session : null;
}

export async function loginWithCredentials(params: {
  username: string;
  password: string;
  deviceId: string;
}): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string; errorCode?: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'x-device-id': params.deviceId,
    },
    body: JSON.stringify({
      username: params.username,
      password: params.password,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    session?: AuthSession;
    error?: string;
    errorCode?: string;
  };
  if (!res.ok || !data.ok || !data.session) {
    return {
      ok: false,
      error: data.error || 'Authentication failed.',
      errorCode: data.errorCode,
    };
  }
  return { ok: true, session: data.session };
}

export async function changePassword(params: {
  currentPassword: string;
  newPassword: string;
  deviceId: string;
}): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string; errorCode?: string }> {
  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'x-device-id': params.deviceId,
    },
    body: JSON.stringify({
      currentPassword: params.currentPassword,
      newPassword: params.newPassword,
      deviceId: params.deviceId,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    session?: AuthSession;
    error?: string;
    errorCode?: string;
  };
  if (!res.ok || !data.ok || !data.session) {
    return {
      ok: false,
      error: data.error || 'Password could not be changed.',
      errorCode: data.errorCode,
    };
  }
  return { ok: true, session: data.session };
}

export async function logoutSession(deviceId: string): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'x-device-id': deviceId,
      },
    });
  } catch {
    // clear client session state even if network is unreachable
  }
}
