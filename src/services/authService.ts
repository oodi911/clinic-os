import { AuthSession, UserRole } from '../types/clinic';
import { apiFetch, clearSessionToken, setSessionToken } from './apiClient';

export interface DemoStaffAccount {
  username: string;
  role: UserRole;
  displayName: string;
  title: string;
}

export async function fetchDemoAccounts(): Promise<DemoStaffAccount[]> {
  const res = await apiFetch('/api/auth/demo-accounts');
  if (!res.ok) return [];
  const data = (await res.json()) as { accounts?: DemoStaffAccount[] };
  return data.accounts ?? [];
}

export async function fetchCurrentSession(): Promise<AuthSession | null> {
  const res = await apiFetch('/api/auth/session');
  if (!res.ok) {
    clearSessionToken();
    return null;
  }
  const data = (await res.json()) as { ok?: boolean; session?: AuthSession };
  if (data.ok && data.session) {
    setSessionToken(data.session.sessionId);
    return data.session;
  }
  clearSessionToken();
  return null;
}

export async function loginWithCredentials(params: {
  username: string;
  password: string;
  deviceId: string;
}): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string; errorCode?: string }> {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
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
  setSessionToken(data.session.sessionId);
  return { ok: true, session: data.session };
}

export async function changePassword(params: {
  currentPassword: string;
  newPassword: string;
  deviceId: string;
}): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string; errorCode?: string }> {
  const res = await apiFetch('/api/auth/change-password', {
    method: 'POST',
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
  setSessionToken(data.session.sessionId);
  return { ok: true, session: data.session };
}

export async function logoutSession(deviceId: string): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', {
      method: 'POST',
      headers: {
        'x-device-id': deviceId,
      },
    });
  } catch {
    // clear client session state even if network is unreachable
  } finally {
    clearSessionToken();
  }
}
