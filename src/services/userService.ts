import { StaffUserAccount, UserRole } from '../types/clinic';
import { apiFetch } from './apiClient';

export interface StaffUsersResponse {
  users: StaffUserAccount[];
  activeOwnerCount: number;
}

interface ApiResult<T> {
  ok?: boolean;
  error?: string;
  errorCode?: string;
  users?: StaffUserAccount[];
  user?: StaffUserAccount;
  activeOwnerCount?: number;
  data?: T;
}

function getApiError(data: ApiResult<unknown>, fallback: string): Error {
  return new Error(data.errorCode || data.error || fallback);
}

export async function fetchStaffUsers(): Promise<StaffUsersResponse> {
  const res = await apiFetch('/api/users');
  const data = (await res.json()) as ApiResult<StaffUsersResponse>;
  if (!res.ok || !data.ok) {
    throw getApiError(data, 'ERR_USERS_FETCH_FAILED');
  }
  return {
    users: data.users ?? [],
    activeOwnerCount: data.activeOwnerCount ?? 1,
  };
}

export async function createStaffUser(payload: {
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
  title: string;
  employeeId?: string;
  deviceId?: string;
}): Promise<{ user: StaffUserAccount; activeOwnerCount: number }> {
  const res = await apiFetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as ApiResult<StaffUserAccount>;
  if (!res.ok || !data.ok || !data.user) {
    throw getApiError(data, 'ERR_USER_CREATE_FAILED');
  }
  return {
    user: data.user,
    activeOwnerCount: data.activeOwnerCount ?? 1,
  };
}

export async function updateStaffUser(
  userId: string,
  payload: {
    displayName: string;
    title: string;
    role: UserRole;
    deviceId?: string;
  }
): Promise<{ user: StaffUserAccount; activeOwnerCount: number }> {
  const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as ApiResult<StaffUserAccount>;
  if (!res.ok || !data.ok || !data.user) {
    throw getApiError(data, 'ERR_USER_UPDATE_FAILED');
  }
  return {
    user: data.user,
    activeOwnerCount: data.activeOwnerCount ?? 1,
  };
}

export async function toggleStaffUserStatus(
  userId: string,
  isActive: boolean,
  deviceId?: string
): Promise<{ user: StaffUserAccount; activeOwnerCount: number }> {
  const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isActive, deviceId }),
  });
  const data = (await res.json()) as ApiResult<StaffUserAccount>;
  if (!res.ok || !data.ok || !data.user) {
    throw getApiError(data, 'ERR_USER_STATUS_FAILED');
  }
  return {
    user: data.user,
    activeOwnerCount: data.activeOwnerCount ?? 1,
  };
}

export async function resetStaffUserPassword(
  userId: string,
  newPassword: string,
  deviceId?: string
): Promise<StaffUserAccount> {
  const res = await apiFetch(
    `/api/users/${encodeURIComponent(userId)}/reset-password`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword, deviceId }),
    }
  );
  const data = (await res.json()) as ApiResult<StaffUserAccount>;
  if (!res.ok || !data.ok || !data.user) {
    throw getApiError(data, 'ERR_PASSWORD_RESET_FAILED');
  }
  return data.user;
}

export async function changeStaffUserRole(
  userId: string,
  role: UserRole,
  deviceId?: string
): Promise<StaffUserAccount> {
  const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/role`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, deviceId }),
  });
  const data = (await res.json()) as ApiResult<StaffUserAccount>;
  if (!res.ok || !data.ok || !data.user) {
    throw getApiError(data, 'ERR_ROLE_UPDATE_FAILED');
  }
  return data.user;
}

export async function updateStaffUserPermissions(
  userId: string,
  permissions: Record<string, unknown>,
  deviceId?: string
): Promise<StaffUserAccount> {
  const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/permissions`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissions, deviceId }),
  });
  const data = (await res.json()) as ApiResult<StaffUserAccount>;
  if (!res.ok || !data.ok || !data.user) {
    throw getApiError(data, 'ERR_PERMISSIONS_UPDATE_FAILED');
  }
  return data.user;
}

