import { useMemo, useState } from 'react';
import { ScrollText, Search } from 'lucide-react';
import { AuditEntityType, AuditLogEntry, UserRole } from '../types/clinic';
import { useI18n } from '../i18n/I18nContext';
import { translateUserRole } from '../i18n/translations';

interface AuditLogViewProps {
  currentRole: UserRole;
  auditLogs: AuditLogEntry[];
}

const ENTITY_OPTIONS: AuditEntityType[] = [
  'auth',
  'user',
  'role',
  'rbac',
  'settings',
  'invoice',
  'payment',
  'cash_custody',
  'cash_handover',
  'collection_request',
  'patient',
  'treatment_session',
  'technical_issue',
  'sync',
];

export function AuditLogView({ currentRole, auditLogs }: AuditLogViewProps) {
  const { locale, tx } = useI18n();
  const [query, setQuery] = useState('');
  const [entityFilter, setEntityFilter] = useState<'all' | AuditEntityType>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (entityFilter !== 'all' && log.entityType !== entityFilter) return false;
      if (!q) return true;
      return [
        log.actor,
        log.entityType,
        log.entityId,
        log.action,
        log.summary,
        log.beforeValue ?? '',
        log.afterValue ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [auditLogs, entityFilter, query]);

  return (
    <div className="space-y-5" data-testid="audit-log-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ScrollText className="h-5 w-5 text-primary" />
          <span className="typo-helper text-ink-muted dark:text-ink-muted">
            {tx(
              'Persisted audit records for sensitive operations. Visible to Owners and Admins only.',
              'سجلات تدقيق محفوظة للعمليات الحساسة. متاحة للمالك ومدير التشغيل فقط.'
            )}
          </span>
        </div>
        <span className="typo-label rounded-md bg-canvas px-2 py-1 text-ink-muted dark:bg-canvas dark:text-ink-muted">
          {tx(`${filtered.length} records`, `${filtered.length} سجل`)}
        </span>
      </div>

      <div className="flex flex-wrap gap-3">
        <label className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            data-testid="audit-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tx('Search actor, action, entity, summary...', 'ابحث عن الفاعل، الإجراء، الكيان، الملخص...')}
            className="typo-body w-full rounded-lg border border-line bg-surface py-2 pe-3 ps-9 text-ink outline-none focus:border-primary dark:border-line dark:bg-surface dark:text-ink"
          />
        </label>
        <select
          data-testid="audit-entity-filter"
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value as 'all' | AuditEntityType)}
          className="typo-body rounded-lg border border-line bg-surface px-3 py-2 text-ink outline-none focus:border-primary dark:border-line dark:bg-surface dark:text-ink"
        >
          <option value="all">{tx('All entity types', 'كل أنواع الكيانات')}</option>
          {ENTITY_OPTIONS.map((entity) => (
            <option key={entity} value={entity}>
              {entity}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface dark:border-line dark:bg-surface">
        <table className="w-full min-w-[900px] text-start" data-testid="audit-log-table">
          <thead>
            <tr className="border-b border-line bg-canvas text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted">
              {[
                tx('Timestamp', 'الوقت'),
                tx('Actor', 'الفاعل'),
                tx('Entity', 'الكيان'),
                tx('Action', 'الإجراء'),
                tx('Summary', 'الملخص'),
                tx('Result', 'النتيجة'),
              ].map((label) => (
                <th key={label} className="typo-label px-4 py-3 text-start font-semibold">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="typo-body px-4 py-10 text-center text-ink-muted dark:text-ink-muted">
                  {tx('No audit records match the current filters.', 'لا توجد سجلات تدقيق تطابق عوامل التصفية الحالية.')}
                </td>
              </tr>
            ) : (
              filtered.map((log) => (
                <tr key={log.id} className="border-b border-line align-top last:border-0 dark:border-line">
                  <td className="typo-helper whitespace-nowrap px-4 py-3 text-ink-muted dark:text-ink-muted">
                    {new Date(log.timestamp).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-GB')}
                  </td>
                  <td className="typo-body px-4 py-3 text-ink dark:text-ink">
                    <div className="font-semibold">{log.actor}</div>
                    <div className="typo-helper text-ink-muted dark:text-ink-muted">
                      {log.actorRole ? translateUserRole(log.actorRole as UserRole, locale) : tx('System', 'النظام')}
                    </div>
                  </td>
                  <td className="typo-helper px-4 py-3 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                    <div>{log.entityType}</div>
                    <div className="max-w-[180px] truncate" title={log.entityId}>{log.entityId}</div>
                  </td>
                  <td className="typo-label px-4 py-3 text-ink dark:text-ink">{log.action}</td>
                  <td className="typo-body px-4 py-3 text-ink dark:text-ink">
                    <div>{log.summary}</div>
                    {(log.beforeValue || log.afterValue) && (
                      <details className="mt-1">
                        <summary className="typo-helper cursor-pointer text-ink-muted dark:text-ink-muted">
                          {tx('Details', 'التفاصيل')}
                        </summary>
                        <div className="typo-helper mt-1 space-y-1 font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                          {log.beforeValue && <div>before: {log.beforeValue}</div>}
                          {log.afterValue && <div>after: {log.afterValue}</div>}
                        </div>
                      </details>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`typo-label rounded-md px-2 py-1 ${
                        log.result === 'Failure'
                          ? 'bg-danger-bg text-danger'
                          : 'bg-success-bg text-success'
                      }`}
                    >
                      {log.result === 'Failure' ? tx('Failure', 'فشل') : tx('Success', 'نجاح')}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
