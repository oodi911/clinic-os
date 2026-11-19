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
import { getIndexedDbHealth } from '../db/indexedDb';
import { getActiveAccountId, getAccountKeyId } from '../db/accountContext';
import { getWebCryptoHealthStatus } from '../security/localCrypto';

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
}

interface HealthSummary {
  apiOk: boolean;
  sqliteOk: boolean;
  idbOk: boolean;
  idbStoreCount: number;
  cryptoOk: boolean;
  swRegistered: boolean;
  checkedAt: string;
}

export function TechnicalMonitoringView({
  issues,
  pendingOperations,
  connectivityStatus,
  isOnline,
  onUpdateIssue,
}: TechnicalMonitoringViewProps) {
  const { locale } = useI18n();
  const isAr = locale === 'ar';

  const [health, setHealth] = useState<HealthSummary>({
    apiOk: false,
    sqliteOk: false,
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
      try {
        const res = await fetch('/api/health', { credentials: 'include' });
        if (res.ok) {
          const data = (await res.json()) as { ok?: boolean; sqliteOk?: boolean };
          apiOk = Boolean(data.ok);
          sqliteOk = Boolean(data.sqliteOk);
        }
      } catch {
        apiOk = false;
        sqliteOk = false;
      }

      let swRegistered = false;
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        swRegistered = regs.length > 0;
      }

      setHealth({
        apiOk,
        sqliteOk,
        idbOk: idb.ok,
        idbStoreCount: idb.storeCount,
        cryptoOk: cryptoStatus.available && cryptoStatus.keyReady,
        swRegistered,
        checkedAt: new Date().toLocaleTimeString(),
      });
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    void runHealthDiagnostics();
  }, []);

  const filteredIssues = useMemo(() => {
    const q = query.trim().toLowerCase();
    return issues.filter((iss) => {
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
  }, [issues, statusFilter, severityFilter, categoryFilter, query]);

  const pendingCount = pendingOperations.filter(
    (o) => o.status === 'pending' || o.status === 'error'
  ).length;
  const conflictCount = pendingOperations.filter((o) => o.status === 'conflict').length;
  const openIssueCount = issues.filter(
    (i) => i.status === 'Open' || i.status === 'Investigating'
  ).length;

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
        <div className="rounded-xl border border-[#E4EAE6] bg-white p-4 dark:border-[#36504A] dark:bg-[#213633]">
          <div className="flex items-center justify-between">
            <span className="typo-label text-[#64748B] dark:text-[#B3C3BD]">
              {isAr ? 'خادم SQLite & API' : 'Express API & SQLite WAL'}
            </span>
            <Database className="h-4 w-4 text-[#168C83]" />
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
          <p className="mt-1 typo-helper text-[#64748B] dark:text-[#B3C3BD]">
            {isAr ? 'آخر فحص:' : 'Checked:'} {health.checkedAt || '—'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E4EAE6] bg-white p-4 dark:border-[#36504A] dark:bg-[#213633]">
          <div className="flex items-center justify-between">
            <span className="typo-label text-[#64748B] dark:text-[#B3C3BD]">
              {isAr ? 'IndexedDB والتشفير' : 'IndexedDB & AES-GCM Crypto'}
            </span>
            <ShieldCheck className="h-4 w-4 text-[#168C83]" />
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
          <p className="mt-1 typo-helper text-[#64748B] dark:text-[#B3C3BD]">
            Web Crypto AES-256-GCM • PWA SW: {health.swRegistered ? 'Active' : 'Standard'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E4EAE6] bg-white p-4 dark:border-[#36504A] dark:bg-[#213633]">
          <div className="flex items-center justify-between">
            <span className="typo-label text-[#64748B] dark:text-[#B3C3BD]">
              {isAr ? 'حالة المزامنة والشبكة' : 'Sync Outbox & Connectivity'}
            </span>
            <Wifi className="h-4 w-4 text-[#168C83]" />
          </div>
          <p className="mt-2 typo-section-title">
            {isOnline ? (isAr ? 'متصل' : 'Online') : isAr ? 'غير متصل' : 'Offline'} (
            {connectivityStatus})
          </p>
          <p className="mt-1 font-mono-data typo-helper text-[#64748B] dark:text-[#B3C3BD]">
            Pending: {pendingCount} • Conflicts: {conflictCount}
          </p>
        </div>

        <div className="rounded-xl border border-[#E4EAE6] bg-white p-4 dark:border-[#36504A] dark:bg-[#213633]">
          <div className="flex items-center justify-between">
            <span className="typo-label text-[#64748B] dark:text-[#B3C3BD]">
              {isAr ? 'البلاغات التقنية المفتوحة' : 'Active Technical Issues'}
            </span>
            <AlertTriangle className="h-4 w-4 text-[#D97706]" />
          </div>
          <p className="mt-2 font-mono-data typo-kpi">{openIssueCount}</p>
          <button
            type="button"
            disabled={checkingHealth}
            onClick={() => void runHealthDiagnostics()}
            className="mt-1 inline-flex items-center gap-1 typo-helper text-[#168C83] hover:underline"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'تحديث الفحص الحي' : 'Run live diagnostics'}</span>
          </button>
        </div>
      </div>

      {/* Filters & Redacted Telemetry Log */}
      <div className="rounded-2xl border border-[#E4EAE6] bg-white p-5 space-y-4 dark:border-[#36504A] dark:bg-[#213633]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-[#168C83]" />
            <div>
              <h2 className="typo-section-title">
                {isAr ? 'سجل الأعطال التقنية والمعالجة' : 'Runtime & Persistence Issue Tracker'}
              </h2>
              <p className="typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                {isAr
                  ? 'مجهول الهوية تلقائياً — لا يتم تخزين بيانات مرضى أو رموز سرية'
                  : 'Automatically scrubbed of PHI, credentials, tokens, and image payloads'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isAr ? 'بحث في الوصف أو الكود...' : 'Search description or code...'}
                className="h-10 rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] ps-9 pe-3 typo-label dark:border-[#36504A] dark:bg-[#172927]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as TechnicalIssueCategory | 'all')
              }
              aria-label={isAr ? 'تصفية حسب الفئة' : 'Filter by category'}
              className="h-10 rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] px-2.5 typo-label dark:border-[#36504A] dark:bg-[#172927]"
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
              className="h-10 rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] px-2.5 typo-label dark:border-[#36504A] dark:bg-[#172927]"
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
              className="h-10 rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] px-2.5 typo-label dark:border-[#36504A] dark:bg-[#172927]"
            >
              <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
              <option value="Open">Open</option>
              <option value="Investigating">Investigating</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </select>
          </div>
        </div>

        {filteredIssues.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E4EAE6] py-10 text-center dark:border-[#36504A]">
            <CheckCircle2 className="h-8 w-8 text-[#168C83]" />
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
                className="rounded-xl border border-[#E4EAE6] bg-[#F7F9F7] p-4 dark:border-[#36504A] dark:bg-[#172927]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-semibold ${
                          issue.severity === 'Critical' || issue.severity === 'High'
                            ? 'bg-[#FEE2E2] text-[#991B1B] dark:bg-[#3B1C1D] dark:text-[#FCA5A5]'
                            : 'bg-[#FEF3C7] text-[#92400E] dark:bg-[#422006] dark:text-[#FCD34D]'
                        }`}
                      >
                        {issue.severity}
                      </span>
                      <span className="rounded bg-[#E6F4F2] px-2 py-0.5 text-xs font-medium text-[#176B67] dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                        {issue.category}
                      </span>
                      <span className="font-mono-data ltr-isolate typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                        {issue.errorCode}
                      </span>
                      <span className="font-mono-data ltr-isolate typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                        {issue.timestamp.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="typo-control font-medium">{issue.description}</p>
                    <p className="typo-helper text-[#64748B] dark:text-[#B3C3BD]">
                      {isAr ? 'الوحدة:' : 'Module:'} {issue.module} •{' '}
                      {isAr ? 'المسؤول:' : 'Assignee:'} {issue.assignee}
                    </p>
                    {issue.resolutionNotes && (
                      <p className="typo-helper text-[#168C83]">
                        {isAr ? 'ملاحظات الحل:' : 'Resolution:'} {issue.resolutionNotes}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        issue.status === 'Resolved' || issue.status === 'Closed'
                          ? 'bg-[#DCFCE7] text-[#166534] dark:bg-[#14532D] dark:text-[#86EFAC]'
                          : issue.status === 'Investigating'
                            ? 'bg-[#DBEAFE] text-[#1E40AF] dark:bg-[#1E3A8A] dark:text-[#93C5FD]'
                            : 'bg-[#FEE2E2] text-[#991B1B] dark:bg-[#3B1C1D] dark:text-[#FCA5A5]'
                      }`}
                    >
                      {issue.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEdit(issue)}
                      className="typo-btn h-9 rounded-lg border border-[#E4EAE6] bg-white px-3 typo-label hover:border-[#168C83] dark:border-[#36504A] dark:bg-[#213633]"
                    >
                      {isAr ? 'تحديث الحالة' : 'Manage Status'}
                    </button>
                  </div>
                </div>

                {editingId === issue.id && (
                  <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#E4EAE6] pt-3 md:grid-cols-4 dark:border-[#36504A]">
                    <select
                      value={draftStatus}
                      onChange={(e) =>
                        setDraftStatus(e.target.value as TechnicalIssueStatus)
                      }
                      aria-label={isAr ? 'حالة البلاغ' : 'Issue status'}
                      className="h-10 rounded-lg border border-[#E4EAE6] bg-white px-2.5 typo-label dark:border-[#36504A] dark:bg-[#213633]"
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
                      className="h-10 rounded-lg border border-[#E4EAE6] bg-white px-3 typo-label dark:border-[#36504A] dark:bg-[#213633]"
                    />
                    <input
                      type="text"
                      value={draftNotes}
                      onChange={(e) => setDraftNotes(e.target.value)}
                      placeholder={isAr ? 'ملاحظات المعالجة' : 'Resolution notes'}
                      className="h-10 rounded-lg border border-[#E4EAE6] bg-white px-3 typo-label dark:border-[#36504A] dark:bg-[#213633]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingIssue}
                        onClick={() => void handleSaveIssue(issue.id)}
                        className="typo-btn h-10 flex-1 rounded-lg bg-[#168C83] px-3 typo-label text-white hover:bg-[#176B67]"
                      >
                        {isAr ? 'حفظ' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="typo-btn h-10 rounded-lg border border-[#E4EAE6] bg-white px-3 typo-label dark:border-[#36504A] dark:bg-[#213633]"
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
