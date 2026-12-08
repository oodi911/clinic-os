import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  RefreshCw,
  Search,
  ShieldCheck,
  Wifi,
  AlertTriangle,
} from 'lucide-react';
import {
  ConnectivityStatus,
  PendingSyncOperation,
  TechnicalIssue,
  TechnicalIssueCategory,
  TechnicalIssueSeverity,
  TechnicalIssueStatus,
} from '../types/clinic';
import { useI18n } from '../i18n/I18nContext';
import { PhysioButtonLoader } from './ui/PhysioLoaders';
import { getIndexedDbHealth } from '../db/indexedDb';
import { getActiveAccountId, getAccountKeyId } from '../db/accountContext';
import { getWebCryptoHealthStatus } from '../security/localCrypto';
import { apiFetch } from '../services/apiClient';

interface TechnicalMonitoringViewProps {
  issues: TechnicalIssue[];
  pendingOperations: PendingSyncOperation[];
  connectivityStatus: ConnectivityStatus;
  isOnline: boolean;
  onUpdateIssue: (
    issueId: string,
    updates: {
      status: TechnicalIssueStatus;
      assignee: string;
      resolutionNotes: string;
    }
  ) => Promise<void>;
  /** Reports failed live diagnostics through the existing scrubbed telemetry flow. */
  onReportIssue?: (params: {
    category: TechnicalIssue['category'];
    severity: TechnicalIssue['severity'];
    module: string;
    description: string;
    errorCode: string;
  }) => void;
}

interface HealthSummary {
  apiOk: boolean;
  sqliteOk: boolean;
  backupCount: number | null;
  lastBackupAt: string | null;
  idbOk: boolean;
  idbStoreCount: number;
  cryptoOk: boolean;
  swRegistered: boolean;
  checkedAt: string;
}

const SEVERITY_RANK: Record<TechnicalIssueSeverity, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

export function TechnicalMonitoringView({
  issues,
  pendingOperations,
  connectivityStatus,
  isOnline,
  onUpdateIssue,
  onReportIssue,
}: TechnicalMonitoringViewProps) {
  const { locale } = useI18n();
  const isAr = locale === 'ar';

  const [health, setHealth] = useState<HealthSummary>({
    apiOk: false,
    sqliteOk: false,
    backupCount: null,
    lastBackupAt: null,
    idbOk: true,
    idbStoreCount: 0,
    cryptoOk: true,
    swRegistered: false,
    checkedAt: '',
  });
  const [checkingHealth, setCheckingHealth] = useState(false);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<TechnicalIssueStatus | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<TechnicalIssueSeverity | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<TechnicalIssueCategory | 'all'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'severity'>('newest');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<TechnicalIssueStatus>('Investigating');
  const [draftAssignee, setDraftAssignee] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [savingIssue, setSavingIssue] = useState(false);

  const runHealthDiagnostics = async () => {
    setCheckingHealth(true);
    try {
      const [idb, cryptoStatus] = await Promise.all([
        getIndexedDbHealth(),
        getWebCryptoHealthStatus(
          getAccountKeyId(getActiveAccountId() ?? '')
        ),
      ]);
      let apiOk = false;
      let sqliteOk = false;
      let backupCount: number | null = null;
      let lastBackupAt: string | null = null;
      let healthFailure: string | null = null;
      try {
        const res = await apiFetch('/api/health');
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            sqliteOk?: boolean;
            backupCount?: number;
            lastBackupAt?: string | null;
          };
          apiOk = Boolean(data.ok);
          sqliteOk = Boolean(data.sqliteOk);
          if (typeof data.backupCount === 'number') {
            backupCount = data.backupCount;
          }
          lastBackupAt = typeof data.lastBackupAt === 'string' ? data.lastBackupAt : null;
          if (!apiOk || !sqliteOk) {
            healthFailure = 'Health endpoint reported a degraded API or SQLite state';
          }
        } else {
          healthFailure = `Health endpoint returned HTTP ${res.status}`;
        }
      } catch {
        apiOk = false;
        sqliteOk = false;
        healthFailure = 'Health endpoint unreachable';
      }

      let swRegistered = false;
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        swRegistered = regs.length > 0;
      }

      setHealth({
        apiOk,
        sqliteOk,
        backupCount,
        lastBackupAt,
        idbOk: idb.ok,
        idbStoreCount: idb.storeCount,
        cryptoOk: cryptoStatus.available && cryptoStatus.keyReady,
        swRegistered,
        checkedAt: new Date().toLocaleTimeString(),
      });

      if (healthFailure) {
        onReportIssue?.({
          category: 'API',
          severity: healthFailure === 'Health endpoint unreachable' ? 'High' : 'Medium',
          module: 'runHealthDiagnostics',
          description: healthFailure,
          errorCode: 'ERR_HEALTH_CHECK_FAILED',
        });
      }
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    void runHealthDiagnostics();
  }, []);

  const filteredIssues = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = issues.filter((iss) => {
      if (statusFilter !== 'all' && iss.status !== statusFilter) return false;
      if (severityFilter !== 'all' && iss.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && iss.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        iss.description.toLowerCase().includes(q) ||
        iss.module.toLowerCase().includes(q) ||
        iss.errorCode.toLowerCase().includes(q)
      );
    });
    return matched.sort((a, b) => {
      if (sortBy === 'severity') {
        const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
        if (bySeverity !== 0) return bySeverity;
      }
      const byTime = b.timestamp.localeCompare(a.timestamp);
      return sortBy === 'oldest' ? -byTime : byTime;
    });
  }, [issues, statusFilter, severityFilter, categoryFilter, query, sortBy]);

  const pendingCount = pendingOperations.filter(
    (o) => o.status === 'pending' || o.status === 'error'
  ).length;
  const conflictCount = pendingOperations.filter((o) => o.status === 'conflict').length;
  const openIssueCount = issues.filter(
    (i) => i.status === 'Open' || i.status === 'Investigating'
  ).length;
  const severityCounts = issues.reduce<Record<TechnicalIssueSeverity, number>>(
    (counts, issue) => {
      counts[issue.severity] += 1;
      return counts;
    },
    { Critical: 0, High: 0, Medium: 0, Low: 0 }
  );
  const statusCounts = issues.reduce<Record<TechnicalIssueStatus, number>>(
    (counts, issue) => {
      counts[issue.status] += 1;
      return counts;
    },
    { Open: 0, Investigating: 0, Resolved: 0, Closed: 0 }
  );

  const startEdit = (issue: TechnicalIssue) => {
    setEditingId(issue.id);
    setDraftStatus(issue.status);
    setDraftAssignee(issue.assignee);
    setDraftNotes(issue.resolutionNotes);
  };

  const handleSaveIssue = async (issueId: string) => {
    setSavingIssue(true);
    try {
      await onUpdateIssue(issueId, {
        status: draftStatus,
        assignee: draftAssignee,
        resolutionNotes: draftNotes,
      });
      setEditingId(null);
    } finally {
      setSavingIssue(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="technical-monitoring-view">
      {/* Live Runtime Health Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
          <div className="flex items-center justify-between">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {isAr ? 'خادم SQLite & API' : 'Express API & SQLite WAL'}
            </span>
            <Database className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 typo-section-title">
            {health.apiOk && health.sqliteOk
              ? isAr
                ? 'متصل ومستقر'
                : 'Healthy & Persistent'
              : isAr
                ? 'غير متصل'
                : 'Degraded / Offline'}
          </p>
          <p className="mt-1 typo-helper text-ink-muted dark:text-ink-muted">
            {isAr ? 'آخر فحص:' : 'Checked:'} {health.checkedAt || '—'}
          </p>
          <p
            className="mt-1 font-mono-data typo-helper text-ink-muted dark:text-ink-muted"
            data-testid="monitoring-backup-status"
          >
            {health.backupCount === null
              ? isAr
                ? 'النسخ الاحتياطي: جاري الفحص'
                : 'Backups: Checking...'
              : health.backupCount === 0
                ? isAr
                  ? 'النسخ الاحتياطي: لا توجد نسخ محفوظة بعد'
                  : 'Backups: 0 saved snapshots'
                : isAr
                  ? `النسخ المحفوظة: ${health.backupCount} • الأحدث: ${health.lastBackupAt?.slice(0, 19).replace('T', ' ') ?? '—'}`
                  : `Backups: ${health.backupCount} • Latest: ${health.lastBackupAt?.slice(0, 19).replace('T', ' ') ?? '—'}`}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
          <div className="flex items-center justify-between">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {isAr ? 'IndexedDB والتشفير' : 'IndexedDB & AES-GCM Crypto'}
            </span>
            <ShieldCheck className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 typo-section-title">
            {health.idbOk && health.cryptoOk
              ? isAr
                ? 'مفعّل ومشفر'
                : `Active (${health.idbStoreCount} stores)`
              : isAr
                ? 'تنبيه أمني'
                : 'Integrity Warning'}
          </p>
          <p className="mt-1 typo-helper text-ink-muted dark:text-ink-muted">
            Web Crypto AES-256-GCM • PWA SW: {health.swRegistered ? 'Active' : 'Standard'}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
          <div className="flex items-center justify-between">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {isAr ? 'حالة المزامنة والشبكة' : 'Sync Outbox & Connectivity'}
            </span>
            <Wifi className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 typo-section-title">
            {isOnline ? (isAr ? 'متصل' : 'Online') : isAr ? 'غير متصل' : 'Offline'} (
            {connectivityStatus})
          </p>
          <p className="mt-1 font-mono-data typo-helper text-ink-muted dark:text-ink-muted">
            Pending: {pendingCount} • Conflicts: {conflictCount}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-white p-4 dark:border-line dark:bg-surface">
          <div className="flex items-center justify-between">
            <span className="typo-label text-ink-muted dark:text-ink-muted">
              {isAr ? 'البلاغات التقنية المفتوحة' : 'Active Technical Issues'}
            </span>
            <AlertTriangle className="h-4 w-4 text-warning" />
          </div>
          <p className="mt-2 font-mono-data typo-kpi">{openIssueCount}</p>
          <button
            type="button"
            disabled={checkingHealth}
            onClick={() => void runHealthDiagnostics()}
            className="mt-1 inline-flex items-center gap-1 typo-helper text-primary hover:underline"
          >
            {checkingHealth ? (
              <PhysioButtonLoader />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            <span>{isAr ? 'تحديث الفحص الحي' : 'Run live diagnostics'}</span>
          </button>
        </div>
      </div>

      {/* Recorded issue distribution — derived only from existing issue records */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3 dark:border-line dark:bg-surface">
        <span className="typo-label text-ink-muted dark:text-ink-muted">
          {isAr ? 'توزيع البلاغات:' : 'Issue distribution:'}
        </span>
        {(['Critical', 'High', 'Medium', 'Low'] as const).map((severity) => (
          <span
            key={severity}
            className="rounded-md border border-line bg-canvas px-2 py-1 font-mono-data typo-helper text-ink dark:border-line dark:bg-canvas dark:text-ink"
          >
            {severity}: {severityCounts[severity]}
          </span>
        ))}
        {(['Open', 'Investigating', 'Resolved', 'Closed'] as const).map((status) => (
          <span
            key={status}
            className="rounded-md border border-line bg-canvas px-2 py-1 font-mono-data typo-helper text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted"
          >
            {status}: {statusCounts[status]}
          </span>
        ))}
      </div>

      {/* Filters & Redacted Telemetry Log */}
      <div className="rounded-2xl border border-line bg-white p-5 space-y-4 dark:border-line dark:bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />
            <div>
              <h2 className="typo-section-title">
                {isAr ? 'سجل الأعطال التقنية والمعالجة' : 'Runtime & Persistence Issue Tracker'}
              </h2>
              <p className="typo-helper text-ink-muted dark:text-ink-muted">
                {isAr
                  ? 'مجهول الهوية تلقائياً — لا يتم تخزين بيانات مرضى أو رموز سرية'
                  : 'Automatically scrubbed of PHI, credentials, tokens, and image payloads'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isAr ? 'بحث في الوصف أو الكود...' : 'Search description or code...'}
                className="h-10 rounded-lg border border-line bg-canvas ps-9 pe-3 typo-label dark:border-line dark:bg-canvas"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as TechnicalIssueCategory | 'all')
              }
              aria-label={isAr ? 'تصفية حسب الفئة' : 'Filter by category'}
              className="h-10 rounded-lg border border-line bg-canvas px-2.5 typo-label dark:border-line dark:bg-canvas"
            >
              <option value="all">{isAr ? 'كل الفئات' : 'All Categories'}</option>
              <option value="Runtime">Runtime</option>
              <option value="IndexedDB">IndexedDB</option>
              <option value="Encryption">Encryption</option>
              <option value="Sync">Sync</option>
              <option value="API">API</option>
              <option value="Financial">Financial</option>
              <option value="Auth">Auth</option>
            </select>

            <select
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as TechnicalIssueSeverity | 'all')
              }
              aria-label={isAr ? 'تصفية حسب الخطورة' : 'Filter by severity'}
              className="h-10 rounded-lg border border-line bg-canvas px-2.5 typo-label dark:border-line dark:bg-canvas"
            >
              <option value="all">{isAr ? 'كل المستويات' : 'All Severities'}</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as TechnicalIssueStatus | 'all')
              }
              aria-label={isAr ? 'تصفية حسب الحالة' : 'Filter by status'}
              className="h-10 rounded-lg border border-line bg-canvas px-2.5 typo-label dark:border-line dark:bg-canvas"
            >
              <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
              <option value="Open">Open</option>
              <option value="Investigating">Investigating</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'severity')}
              aria-label={isAr ? 'ترتيب البلاغات' : 'Sort issues'}
              className="h-10 rounded-lg border border-line bg-canvas px-2.5 typo-label dark:border-line dark:bg-canvas"
            >
              <option value="newest">{isAr ? 'الأحدث أولاً' : 'Newest first'}</option>
              <option value="oldest">{isAr ? 'الأقدم أولاً' : 'Oldest first'}</option>
              <option value="severity">{isAr ? 'حسب الخطورة' : 'By severity'}</option>
            </select>
          </div>
        </div>

        {filteredIssues.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line py-10 text-center dark:border-line">
            <CheckCircle2 className="h-8 w-8 text-primary" />
            <p className="mt-2 typo-control font-medium">
              {isAr
                ? 'لا توجد أعطال تقنية مطابقة للتصفية الحالية'
                : 'No technical issues match current filters'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredIssues.map((issue) => (
              <div
                key={issue.id}
                className="rounded-xl border border-line bg-canvas p-4 dark:border-line dark:bg-canvas"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold ${
                          issue.severity === 'Critical' || issue.severity === 'High'
                            ? 'bg-danger-bg text-danger dark:bg-danger-bg dark:text-danger'
                            : 'bg-warning-bg text-warning dark:bg-warning-bg dark:text-warning'
                        }`}
                      >
                        {issue.severity}
                      </span>
                      <span className="rounded bg-primary/12 px-2 py-0.5 text-xs font-medium text-accent-text dark:bg-primary/20 dark:text-accent-text">
                        {issue.category}
                      </span>
                      <span className="font-mono-data ltr-isolate typo-helper text-ink-muted dark:text-ink-muted">
                        {issue.errorCode}
                      </span>
                      <span className="font-mono-data ltr-isolate typo-helper text-ink-muted dark:text-ink-muted">
                        {issue.timestamp.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="typo-control font-medium">{issue.description}</p>
                    <p className="typo-helper text-ink-muted dark:text-ink-muted">
                      {isAr ? 'الوحدة:' : 'Module:'} {issue.module} •{' '}
                      {isAr ? 'المسؤول:' : 'Assignee:'} {issue.assignee}
                    </p>
                    {issue.resolutionNotes && (
                      <p className="typo-helper text-primary">
                        {isAr ? 'ملاحظات الحل:' : 'Resolution:'} {issue.resolutionNotes}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        issue.status === 'Resolved' || issue.status === 'Closed'
                          ? 'bg-success-bg text-success dark:bg-success-bg dark:text-success'
                          : issue.status === 'Investigating'
                            ? 'bg-info-bg text-info dark:bg-info-bg dark:text-info'
                            : 'bg-danger-bg text-danger dark:bg-danger-bg dark:text-danger'
                      }`}
                    >
                      {issue.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEdit(issue)}
                      className="typo-btn h-9 rounded-lg border border-line bg-white px-3 typo-label hover:border-primary dark:border-line dark:bg-surface"
                    >
                      {isAr ? 'تحديث الحالة' : 'Manage Status'}
                    </button>
                  </div>
                </div>

                {editingId === issue.id && (
                  <div className="mt-3 grid grid-cols-1 gap-3 border-t border-line pt-3 md:grid-cols-4 dark:border-line">
                    <select
                      value={draftStatus}
                      onChange={(e) =>
                        setDraftStatus(e.target.value as TechnicalIssueStatus)
                      }
                      aria-label={isAr ? 'حالة البلاغ' : 'Issue status'}
                      className="h-10 rounded-lg border border-line bg-white px-2.5 typo-label dark:border-line dark:bg-surface"
                    >
                      <option value="Open">Open</option>
                      <option value="Investigating">Investigating</option>
                      <option value="Resolved">Resolved</option>
                      <option value="Closed">Closed</option>
                    </select>
                    <input
                      type="text"
                      value={draftAssignee}
                      onChange={(e) => setDraftAssignee(e.target.value)}
                      placeholder={isAr ? 'اسم المسؤول' : 'Assignee'}
                      className="h-10 rounded-lg border border-line bg-white px-3 typo-label dark:border-line dark:bg-surface"
                    />
                    <input
                      type="text"
                      value={draftNotes}
                      onChange={(e) => setDraftNotes(e.target.value)}
                      placeholder={isAr ? 'ملاحظات المعالجة' : 'Resolution notes'}
                      className="h-10 rounded-lg border border-line bg-white px-3 typo-label dark:border-line dark:bg-surface"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingIssue}
                        onClick={() => void handleSaveIssue(issue.id)}
                        className="typo-btn h-10 flex-1 rounded-lg bg-primary px-3 typo-label text-white hover:bg-primary-hover"
                      >
                        {isAr ? 'حفظ' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="typo-btn h-10 rounded-lg border border-line bg-white px-3 typo-label dark:border-line dark:bg-surface"
                      >
                        {isAr ? 'إلغاء' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
