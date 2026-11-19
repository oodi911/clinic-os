let activeAccountId: string | null = null;

export function setActiveAccountId(accountId: string | null): void {
  activeAccountId = accountId;
}

export function getActiveAccountId(): string | null {
  return activeAccountId;
}

export function requireActiveAccountId(): string {
  if (!activeAccountId) {
    throw new Error('An authenticated account scope is required for local clinic data.');
  }
  return activeAccountId;
}

export function getAccountDatabaseName(accountId: string): string {
  return `clinic_os_account_${encodeURIComponent(accountId)}`;
}

export function getAccountKeyId(accountId: string): string {
  return `clinic_os_local_master_${encodeURIComponent(accountId)}`;
}
