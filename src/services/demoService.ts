import { apiFetch } from './apiClient';

export interface DemoDatasetCounts {
  patients: number;
  therapists: number;
  staffUsers: number;
  appointments: number;
  sessions: number;
  plans: number;
  invoices: number;
  transactions: number;
  custodyAccounts: number;
  handovers: number;
}

export interface DemoStatusResponse {
  demoMode: boolean;
  demoAllowed: boolean;
  datasetVersion: string;
  seededAt?: string;
  counts?: DemoDatasetCounts;
}

export interface DemoResetResponse {
  ok: boolean;
  datasetVersion: string;
  resetAt: string;
  counts: DemoDatasetCounts;
}

export interface DemoSeedResponse extends DemoStatusResponse {
  ok: boolean;
  seededNow: boolean;
  reauthRequired?: boolean;
}

export interface DemoModeSwitchResponse extends DemoStatusResponse {
  ok: boolean;
  reauthRequired?: boolean;
}

export async function fetchDemoStatus(): Promise<DemoStatusResponse> {
  try {
    const res = await apiFetch('/api/demo/status');
    if (!res.ok) {
      return { demoMode: false, demoAllowed: false, datasetVersion: '' };
    }
    const data = (await res.json()) as DemoStatusResponse & { ok?: boolean };
    return {
      demoMode: Boolean(data.demoMode),
      demoAllowed: Boolean(data.demoAllowed),
      datasetVersion: data.datasetVersion ?? '',
      seededAt: data.seededAt,
      counts: data.counts,
    };
  } catch {
    return { demoMode: false, demoAllowed: false, datasetVersion: '' };
  }
}

export async function seedDemoDataset(
  deviceId: string,
  enableDemoMode = true
): Promise<DemoSeedResponse> {
  const res = await apiFetch('/api/demo/seed', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-device-id': deviceId,
    },
    body: JSON.stringify({ enableDemoMode, deviceId }),
  });
  const data = (await res.json()) as DemoSeedResponse & {
    errorCode?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.errorCode || data.error || 'ERR_DEMO_SEED_FAILED');
  }
  return data;
}

export async function resetDemoDataset(
  confirmPhrase: string,
  deviceId: string
): Promise<DemoResetResponse> {
  const res = await apiFetch('/api/demo/reset', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-device-id': deviceId,
    },
    body: JSON.stringify({ confirmPhrase, deviceId }),
  });
  const data = (await res.json()) as DemoResetResponse & {
    errorCode?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.errorCode || data.error || 'ERR_DEMO_RESET_FAILED');
  }
  return data;
}

export async function switchDemoMode(
  enabled: boolean,
  deviceId: string
): Promise<DemoModeSwitchResponse> {
  const res = await apiFetch('/api/demo/mode', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-device-id': deviceId,
    },
    body: JSON.stringify({ enabled, deviceId }),
  });
  const data = (await res.json()) as DemoModeSwitchResponse & {
    errorCode?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.errorCode || data.error || 'ERR_DEMO_MODE_SWITCH_FAILED');
  }
  return data;
}
