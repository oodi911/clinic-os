import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  Appointment,
  AuditLogEntry,
  ConnectivityStatus,
  PendingSyncOperation,
} from '../types/clinic';
import { formatHourTime } from '../utils/clinicLogic';
import { useI18n } from '../i18n/I18nContext';
import { PhysioSyncGlyph, PhysioSyncLoader } from './ui/PhysioLoaders';
import {
  translateRoom,
  translateSyncEntityAction,
  translateSyncOpStatus,
} from '../i18n/translations';

export type ConflictResolutionAction =
  | 'reschedule-next-slot'
  | 'cancel-local'
  | 'override-local';

interface SyncStatusDrawerProps {
  open: boolean;
  onClose: () => void;
  connectivityStatus: ConnectivityStatus;
  isOnline: boolean;
  isSyncing: boolean;
  deviceId: string;
  quarantinedLegacyOperationCount: number;
  pendingOperations: PendingSyncOperation[];
  auditLogs: AuditLogEntry[];
  onManualSync: () => void;
  onResolveConflict: (
    operationId: string,
    action: ConflictResolutionAction
  ) => void;
}

export function SyncStatusDrawer({
  open,
  onClose,
  connectivityStatus,
  isOnline,
  isSyncing,
  deviceId,
  quarantinedLegacyOperationCount,
  pendingOperations,
  auditLogs,
  onManualSync,
  onResolveConflict,
}: SyncStatusDrawerProps) {
  const { locale, tx } = useI18n();
  if (!open) return null;

  const conflictOps = pendingOperations.filter(
    (op) => op.status === 'conflict'
  );
  const pendingOrErrorOps = pendingOperations.filter(
    (op) => op.status === 'pending' || op.status === 'error'
  );
  const blockedOps = pendingOperations.filter((op) => op.status === 'blocked');
  const recentOps = pendingOperations.slice(0, 12);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay-base/40 p-4 backdrop-blur-[8px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-drawer-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-line/15 bg-white shadow-menu dark:border-line dark:bg-surface-elevated max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-6 py-4 dark:border-line">
          <div>
            <h2
              id="sync-drawer-title"
              className="typo-section-title text-ink dark:text-ink"
            >
              {tx(
                'Offline Persistence & Synchronization Outbox',
                'التخزين المحلي وصندوق المزامنة'
              )}
            </h2>
            <p className="typo-helper mt-0.5 text-ink-muted dark:text-ink-muted">
              {tx('Device', 'الجهاز')}{' '}
              <span className="font-mono-data ltr-isolate">
                {deviceId.slice(0, 14)}
              </span>{' '}
              · IndexedDB + Web Crypto AES-GCM
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx('Close sync status dialog', 'إغلاق نافذة حالة المزامنة')}
            className="typo-btn flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted hover:bg-canvas dark:border-line dark:text-ink-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {isSyncing ? (
            <PhysioSyncLoader
              locale={locale}
              pendingCount={pendingOrErrorOps.length}
            />
          ) : null}
          {(quarantinedLegacyOperationCount > 0 || blockedOps.length > 0) && (
            <div
              role="status"
              className="rounded-lg border border-warning-line bg-warning-bg px-4 py-3 typo-helper text-warning dark:border-warning-line/50 dark:bg-warning-bg dark:text-warning"
            >
              {quarantinedLegacyOperationCount > 0 && (
                <p>
                  {tx(
                    `${quarantinedLegacyOperationCount} operation(s) from the previous shared-device outbox are preserved and quarantined. They were not assigned to this account or replayed.`,
                    `تم الاحتفاظ بـ ${quarantinedLegacyOperationCount} عملية من صندوق الجهاز السابق وعزلها. لم تُنسب إلى هذا الحساب ولم تتم إعادة إرسالها.`
                  )}
                </p>
              )}
              {blockedOps.length > 0 && (
                <p>
                  {tx(
                    `${blockedOps.length} operation(s) are blocked because their authenticated origin does not match this account. They remain preserved and will not be retried.`,
                    `تم حظر ${blockedOps.length} عملية لأن الحساب الأصلي لا يطابق هذا الحساب. ستظل محفوظة ولن يعاد إرسالها.`
                  )}
                </p>
              )}
            </div>
          )}

          {/* Status + Local Encryption Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-canvas p-3.5 dark:border-line dark:bg-surface">
              <div className="typo-label flex items-center gap-2 font-semibold text-ink dark:text-ink">
                {connectivityStatus === 'online' && (
                  <CheckCircle2 className="h-4 w-4 text-primary dark:text-accent-text" />
                )}
                {connectivityStatus === 'offline' && (
                  <CloudOff className="h-4 w-4 text-warning dark:text-warning" />
                )}
                {connectivityStatus === 'pending-sync' && (
                  <RefreshCw className="h-4 w-4 text-warning dark:text-warning" />
                )}
                {connectivityStatus === 'sync-error' && (
                  <AlertTriangle className="h-4 w-4 text-danger dark:text-danger" />
                )}
                <span>
                  {connectivityStatus === 'online' &&
                    tx('Online — All Changes Synced', 'متصل — تمت مزامنة كافة التعديلات')}
                  {connectivityStatus === 'offline' &&
                    tx(
                      'Offline — Saving Locally to IndexedDB',
                      'غير متصل — يتم الحفظ محلياً في IndexedDB'
                    )}
                  {connectivityStatus === 'pending-sync' &&
                    tx(
                      `Pending Synchronization (${pendingOrErrorOps.length})`,
                      `عمليات بانتظار المزامنة (${pendingOrErrorOps.length})`
                    )}
                  {connectivityStatus === 'sync-error' &&
                    tx(
                      'Synchronization Error / Conflict Requires Attention',
                      'خطأ في المزامنة / تعارض يتطلب المراجعة'
                    )}
                </span>
              </div>
              <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                {tx(
                  `${pendingOrErrorOps.length} queued · ${conflictOps.length} conflict(s)`,
                  `${pendingOrErrorOps.length} بالانتظار · ${conflictOps.length} تعارض`
                )}
              </p>
            </div>

            <div className="rounded-xl border border-line bg-canvas p-3.5 dark:border-line dark:bg-surface">
              <div className="typo-label flex items-center gap-2 font-semibold text-ink dark:text-ink">
                <ShieldCheck className="h-4 w-4 text-primary dark:text-accent-text" />
                <span>
                  {tx(
                    'Local Data Protection (AES-GCM 256)',
                    'حماية البيانات المحلية (AES-GCM 256)'
                  )}
                </span>
              </div>
              <p className="typo-helper mt-1 text-ink-muted dark:text-ink-muted">
                {tx(
                  'PHI & financial stores are encrypted with a non-extractable Web Crypto key in an isolated keystore (never localStorage).',
                  'يتم تشفير السجلات الطبية والمالية بمفتاح Web Crypto غير قابل للاستخراج داخل مخزن معزول (وليس عبر localStorage).'
                )}
              </p>
            </div>
          </div>

          {/* Multi-Device Conflict Resolution Panel */}
          {conflictOps.length > 0 && (
            <section
              aria-label={tx(
                'Multi-device appointment conflicts',
                'تعارضات المواعيد بين الأجهزة'
              )}
              className="rounded-xl border border-danger-line bg-danger-bg p-4 space-y-3 dark:border-danger-line/40 dark:bg-danger-bg"
            >
              <div className="typo-label flex items-center gap-2 font-semibold text-danger dark:text-danger">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {tx(
                    `Multi-Device Conflict Detected (${conflictOps.length}) — Explicit Resolution Required`,
                    `تم رصد تعارض بين الأجهزة (${conflictOps.length}) — يلزم اتخاذ قرار صريح`
                  )}
                </span>
              </div>

              {conflictOps.map((op) => {
                const payload = op.payload as
                  | { appointment?: Appointment }
                  | Appointment;
                const localAppt =
                  payload &&
                  typeof payload === 'object' &&
                  'appointment' in payload &&
                  payload.appointment
                    ? payload.appointment
                    : (payload as Appointment);
                const remoteAppt = op.conflict?.conflictingAppointment;

                return (
                  <div
                    key={op.operationId}
                    className="rounded-lg border border-danger-line/60 bg-white p-3.5 space-y-2.5 dark:bg-surface"
                  >
                    <div className="typo-label font-semibold text-danger dark:text-danger">
                      {op.conflict?.reason ?? op.errorDetails}
                    </div>
                    {localAppt && (
                      <div className="typo-helper grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded bg-canvas p-2 dark:bg-canvas">
                          <p className="font-semibold text-ink dark:text-ink">
                            {tx('This Device Booking', 'حجز هذا الجهاز')}
                          </p>
                          <p className="text-ink-muted dark:text-ink-muted">
                            <span className="font-mono-data ltr-isolate">
                              {localAppt.date} · {formatHourTime(localAppt.startHour)}
                            </span>{' '}
                            · {translateRoom(localAppt.room, locale)}
                          </p>
                          <p className="text-ink dark:text-ink">
                            {localAppt.reason}
                          </p>
                        </div>
                        {remoteAppt && (
                          <div className="rounded bg-canvas p-2 dark:bg-canvas">
                            <p className="font-semibold text-ink dark:text-ink">
                              {tx('Server / Other Device Booking', 'حجز الخادم / جهاز آخر')}
                            </p>
                            <p className="text-ink-muted dark:text-ink-muted">
                              <span className="font-mono-data ltr-isolate">
                                {remoteAppt.date} · {formatHourTime(remoteAppt.startHour)}
                              </span>{' '}
                              · {translateRoom(remoteAppt.room, locale)}
                            </p>
                            <p className="text-ink dark:text-ink">
                              {remoteAppt.reason}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(op.operationId, 'reschedule-next-slot')
                        }
                        className="typo-btn typo-label h-8 rounded-lg bg-primary px-3 text-white hover:bg-primary-hover"
                      >
                        {tx('Move to Next Open Slot', 'نقل إلى الموعد المتاح التالي')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(op.operationId, 'cancel-local')
                        }
                        className="typo-btn typo-label h-8 rounded-lg border border-danger-line px-3 text-danger hover:bg-danger-bg dark:text-danger"
                      >
                        {tx('Cancel Local Booking', 'إلغاء الحجز المحلي')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(op.operationId, 'override-local')
                        }
                        className="typo-btn typo-label h-8 rounded-lg border border-line px-3 text-ink hover:bg-canvas dark:border-line dark:text-ink"
                      >
                        {tx('Keep Local Slot (Override)', 'الاحتفاظ بالموعد المحلي (تجاوز)')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Outbox Operations Queue */}
          <section className="space-y-2">
            <h3 className="typo-label font-semibold text-ink dark:text-ink">
              {tx(
                `Synchronization Outbox (${pendingOperations.length} total)`,
                `صندوق عمليات المزامنة (الإجمالي ${pendingOperations.length})`
              )}
            </h3>
            {recentOps.length === 0 ? (
              <p className="typo-helper rounded-lg border border-dashed border-line py-6 text-center text-ink-muted dark:border-line dark:text-ink-muted">
                {tx(
                  'No pending or recent mutations recorded on this device yet.',
                  'لا توجد عمليات معلقة أو حديثة مسجلة على هذا الجهاز بعد.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-line rounded-xl border border-line dark:divide-line dark:border-line">
                {recentOps.map((op) => (
                  <div
                    key={op.operationId}
                    className="typo-helper flex flex-col gap-1 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink dark:text-ink">
                          {translateSyncEntityAction(
                            op.entityType,
                            op.operationType,
                            locale
                          )}
                        </span>
                        <span className="font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted">
                          {op.entityId.slice(0, 18)}
                        </span>
                      </div>
                      {op.errorDetails && (
                        <p className="mt-0.5 text-danger dark:text-danger">
                          {op.errorDetails}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-ink-muted dark:text-ink-muted">
                        {tx('retries:', 'محاولات:')}{' '}
                        <span className="font-mono-data ltr-isolate">
                          {op.retryCount}
                        </span>
                      </span>
                      <span
                        className={`typo-label rounded border px-2 py-0.5 font-semibold ${
                          op.status === 'synced'
                            ? 'border-line-strong bg-success-bg text-accent-text dark:bg-success-bg dark:text-accent-text'
                            : op.status === 'pending'
                              ? 'border-warning-line bg-warning-bg text-warning dark:bg-warning-bg dark:text-warning'
                              : 'border-danger-line bg-danger-bg text-danger dark:bg-danger-bg dark:text-danger'
                        }`}
                      >
                        {translateSyncOpStatus(op.status, locale)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Local Audit Trail */}
          {auditLogs.length > 0 && (
            <section className="space-y-2">
              <h3 className="typo-label font-semibold text-ink dark:text-ink">
                {tx(
                  `Recent Audit Trail (${auditLogs.length})`,
                  `سجل التدقيق الأخير (${auditLogs.length})`
                )}
              </h3>
              <div className="space-y-1.5">
                {auditLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="typo-helper flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-3 py-2 dark:border-line dark:bg-surface"
                  >
                    <span className="text-ink dark:text-ink truncate">
                      {log.summary}
                    </span>
                    <span className="font-mono-data ltr-isolate text-ink-muted dark:text-ink-muted shrink-0">
                      {log.timestamp.slice(11, 19)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line px-6 py-3.5 dark:border-line">
          <span className="typo-helper text-ink-muted dark:text-ink-muted">
            {isOnline
              ? tx('Ready to push pending operations', 'جاهز لإرسال العمليات المعلقة')
              : tx('Waiting for internet connection', 'بانتظار توفر اتصال بالإنترنت')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="typo-btn typo-control h-9 rounded-lg border border-line px-4 text-ink dark:border-line dark:text-ink"
            >
              {tx('Close', 'إغلاق')}
            </button>
            <button
              type="button"
              disabled={!isOnline || isSyncing || pendingOrErrorOps.length === 0}
              onClick={onManualSync}
              className="typo-btn typo-control inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {isSyncing ? (
                <PhysioSyncGlyph active className="physio-sync-glyph-compact" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>
                {isSyncing
                  ? tx('Syncing...', 'جارٍ المزامنة...')
                  : tx('Sync Now', 'مزامنة الآن')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
