import type { BackupRecord, BackupVerificationResult } from '../types/clinic';
import { apiFetch } from './apiClient';

interface BackupApiResponse {
  ok?: boolean;
  error?: string;
  errorCode?: string;
  backups?: BackupRecord[];
  backup?: BackupRecord;
  verification?: BackupVerificationResult;
  restoredBackupId?: string;
  preRestoreBackup?: BackupRecord;
}

function getBackupError(data: BackupApiResponse, fallback: string): Error {
  return new Error(data.errorCode || data.error || fallback);
}

export async function listClinicBackups(): Promise<BackupRecord[]> {
  const res = await apiFetch('/api/backups');
  const data = (await res.json()) as BackupApiResponse;
  if (!res.ok || !data.ok) {
    throw getBackupError(data, 'ERR_BACKUP_LIST_FAILED');
  }
  return data.backups ?? [];
}

export async function createClinicBackup(deviceId?: string): Promise<BackupRecord> {
  const res = await apiFetch('/api/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId }),
  });
  const data = (await res.json()) as BackupApiResponse;
  if (!res.ok || !data.ok || !data.backup) {
    throw getBackupError(data, 'ERR_BACKUP_CREATE_FAILED');
  }
  return data.backup;
}

export async function verifyClinicBackup(
  backupId: string
): Promise<BackupVerificationResult> {
  const res = await apiFetch(`/api/backups/${encodeURIComponent(backupId)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = (await res.json()) as BackupApiResponse;
  if (!res.ok || !data.ok || !data.verification) {
    throw getBackupError(data, 'ERR_BACKUP_VERIFY_FAILED');
  }
  return data.verification;
}

export async function restoreClinicBackup(
  backupId: string,
  confirmPhrase: string,
  deviceId?: string
): Promise<{
  restoredBackupId: string;
  preRestoreBackup: BackupRecord;
  verification: BackupVerificationResult;
}> {
  const res = await apiFetch(`/api/backups/${encodeURIComponent(backupId)}/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmPhrase, deviceId }),
  });
  const data = (await res.json()) as BackupApiResponse;
  if (
    !res.ok ||
    !data.ok ||
    !data.restoredBackupId ||
    !data.preRestoreBackup ||
    !data.verification
  ) {
    throw getBackupError(data, 'ERR_BACKUP_RESTORE_FAILED');
  }
  return {
    restoredBackupId: data.restoredBackupId,
    preRestoreBackup: data.preRestoreBackup,
    verification: data.verification,
  };
}
