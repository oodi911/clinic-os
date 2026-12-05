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
        getWebCryptoHealthStatus(),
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
        <div className="glass-surface relative overflow-hidden rounded-2xl p-5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#294F7F] to-[#4A78B0]" />
          <div className="flex items-center justify-between">
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {isAr ? 'خادم SQLite & API' : 'Express API & SQLite WAL'}
            </span>
            <Database className="h-4 w-4 text-[#294F7F] dark:text-[#93B8E8]" />
          </div>
          <p className="mt-2 typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
            {health.apiOk && health.sqliteOk
              ? isAr
                ? 'متصل ومستقر'
                : 'Healthy & Persistent'
              : isAr
                ? 'غير متصل'
                : 'Degraded / Offline'}
          </p>
          <p className="mt-1 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
            {isAr ? 'آخر فحص:' : 'Checked:'} {health.checkedAt || '—'}
          </p>
        </div>

        <div className="glass-surface relative overflow-hidden rounded-2xl p-5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#168C83] to-[#176B67]" />
          <div className="flex items-center justify-between">
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {isAr ? 'IndexedDB والتشفير' : 'IndexedDB & AES-GCM Crypto'}
            </span>
            <ShieldCheck className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
          </div>
          <p className="mt-2 typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
            {health.idbOk && health.cryptoOk
              ? isAr
                ? 'مفعّل ومشفر'
                : `Active (${health.idbStoreCount} stores)`
              : isAr
                ? 'تنبيه أمني'
                : 'Integrity Warning'}
          </p>
          <p className="mt-1 typo-helper text-[#52637A] dark:text-[#B8C4D5]">
            Web Crypto AES-256-GCM • PWA SW: {health.swRegistered ? 'Active' : 'Standard'}
          </p>
        </div>

        <div className="glass-surface relative overflow-hidden rounded-2xl p-5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#101D31] to-[#294F7F]" />
          <div className="flex items-center justify-between">
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {isAr ? 'حالة المزامنة والشبكة' : 'Sync Outbox & Connectivity'}
            </span>
            <Wifi className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
          </div>
          <p className="mt-2 typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
            {isOnline ? (isAr ? 'متصل' : 'Online') : isAr ? 'غير متصل' : 'Offline'} (
            {connectivityStatus})
          </p>
          <p className="mt-1 font-mono-data typo-helper text-[#52637A] dark:text-[#B8C4D5]">
            Pending: {pendingCount} • Conflicts: {conflictCount}
          </p>
        </div>

        <div className="glass-surface relative overflow-hidden rounded-2xl p-5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#D6B978] to-[#B89242]" />
          <div className="flex items-center justify-between">
            <span className="typo-label text-[#52637A] dark:text-[#B8C4D5]">
              {isAr ? 'البلاغات التقنية المفتوحة' : 'Active Technical Issues'}
            </span>
            <AlertTriangle className="h-4 w-4 text-[#8A6920] dark:text-[#E8CF96]" />
          </div>
          <p className="mt-2 font-mono-data typo-kpi text-[#101D31] dark:text-[#F4F6FA]">
            {openIssueCount}
          </p>
          <button
            type="button"
            disabled={checkingHealth}
            onClick={() => void runHealthDiagnostics()}
            className="mt-1 inline-flex items-center gap-1 typo-helper text-[#294F7F] hover:underline dark:text-[#93B8E8]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'تحديث الفحص الحي' : 'Run live diagnostics'}</span>
          </button>
        </div>
      </div>

      {/* Filters & Redacted Telemetry Log */}
      <div className="glass-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#294F7F]/20 bg-[#F1F5FA] text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
              <Activity className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                {isAr ? 'سجل الأعطال التقنية والمعالجة' : 'Runtime & Persistence Issue Tracker'}
              </h2>
              <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {isAr
                  ? 'مجهول الهوية تلقائياً — لا يتم تخزين بيانات مرضى أو رموز سرية'
                  : 'Automatically scrubbed of PHI, credentials, tokens, and image payloads'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#52637A] dark:text-[#94A3B8]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isAr ? 'بحث في الوصف أو الكود...' : 'Search description or code...'}
                className="h-10 rounded-lg border border-[#DDE4EE] bg-white/95 ps-9 pe-3 typo-label text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as TechnicalIssueCategory | 'all')
              }
              aria-label={isAr ? 'تصفية حسب الفئة' : 'Filter by category'}
              className="h-10 rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 typo-label text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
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
              className="h-10 rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 typo-label text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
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
              className="h-10 rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 typo-label text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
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
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#DDE4EE] bg-[#F8F7F4]/70 py-10 text-center dark:border-white/12 dark:bg-[#0E1B2F]/60">
            <CheckCircle2 className="h-8 w-8 text-[#168C83] dark:text-[#75C5B4]" />
            <p className="mt-2 typo-control font-medium text-[#101D31] dark:text-[#F4F6FA]">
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
                className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 dark:border-white/10 dark:bg-[#0E1B2F]/80"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                          issue.severity === 'Critical' || issue.severity === 'High'
                            ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]'
                            : 'border-[#D6B978]/50 bg-[#FDF8EC] text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]'
                        }`}
                      >
                        {issue.severity}
                      </span>
                      <span className="rounded-md border border-[#168C83]/30 bg-[#E9F5F2] px-2 py-0.5 text-xs font-medium text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                        {issue.category}
                      </span>
                      <span className="font-mono-data ltr-isolate typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                        {issue.errorCode}
                      </span>
                      <span className="font-mono-data ltr-isolate typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                        {issue.timestamp.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="typo-control font-medium text-[#101D31] dark:text-[#F4F6FA]">
                      {issue.description}
                    </p>
                    <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                      {isAr ? 'الوحدة:' : 'Module:'} {issue.module} •{' '}
                      {isAr ? 'المسؤول:' : 'Assignee:'} {issue.assignee}
                    </p>
                    {issue.resolutionNotes && (
                      <p className="typo-helper text-[#168C83] dark:text-[#75C5B4]">
                        {isAr ? 'ملاحظات الحل:' : 'Resolution:'} {issue.resolutionNotes}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        issue.status === 'Resolved' || issue.status === 'Closed'
                          ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                          : issue.status === 'Investigating'
                            ? 'border-[#294F7F]/25 bg-[#F1F5FA] text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]'
                            : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/40 dark:bg-[#3B1C1D] dark:text-[#FCA5A5]'
                      }`}
                    >
                      {issue.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEdit(issue)}
                      className="typo-btn h-9 rounded-lg border border-[#DDE4EE] bg-white px-3 typo-label text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                    >
                      {isAr ? 'تحديث الحالة' : 'Manage Status'}
                    </button>
                  </div>
                </div>

                {editingId === issue.id && (
                  <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#E6ECF4] pt-3 md:grid-cols-4 dark:border-white/10">
                    <select
                      value={draftStatus}
                      onChange={(e) =>
                        setDraftStatus(e.target.value as TechnicalIssueStatus)
                      }
                      aria-label={isAr ? 'حالة البلاغ' : 'Issue status'}
                      className="h-10 rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 typo-label text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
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
                      className="h-10 rounded-lg border border-[#DDE4EE] bg-white/95 px-3 typo-label text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                    />
                    <input
                      type="text"
                      value={draftNotes}
                      onChange={(e) => setDraftNotes(e.target.value)}
                      placeholder={isAr ? 'ملاحظات المعالجة' : 'Resolution notes'}
                      className="h-10 rounded-lg border border-[#DDE4EE] bg-white/95 px-3 typo-label text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingIssue}
                        onClick={() => void handleSaveIssue(issue.id)}
                        className="typo-btn h-10 flex-1 rounded-lg bg-[#168C83] px-3 typo-label text-white shadow-xs transition-colors hover:bg-[#176B67]"
                      >
                        {isAr ? 'حفظ' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="typo-btn h-10 rounded-lg border border-[#DDE4EE] bg-white px-3 typo-label text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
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
