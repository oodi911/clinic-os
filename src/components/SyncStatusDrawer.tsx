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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#183B3A]/40 p-4 backdrop-blur-[8px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-drawer-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[#183B3A]/15 bg-white shadow-[0_20px_25px_-5px_rgba(24,59,58,0.12)] dark:border-[#36504A] dark:bg-[#29423D] max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E4EAE6] px-6 py-4 dark:border-[#36504A]">
          <div>
            <h2
              id="sync-drawer-title"
              className="typo-section-title text-[#202B2A] dark:text-[#F2F7F4]"
            >
              {tx(
                'Offline Persistence & Synchronization Outbox',
                'التخزين المحلي وصندوق المزامنة'
              )}
            </h2>
            <p className="typo-helper mt-0.5 text-[#64748B] dark:text-[#B3C3BD]">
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
            className="typo-btn flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4EAE6] text-[#64748B] hover:bg-[#F7F9F7] dark:border-[#36504A] dark:text-[#B3C3BD]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {(quarantinedLegacyOperationCount > 0 || blockedOps.length > 0) && (
            <div
              role="status"
              className="rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-4 py-3 typo-helper text-[#92400E] dark:border-[#FCD34D]/50 dark:bg-[#382A13] dark:text-[#FCD34D]"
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
            <div className="rounded-xl border border-[#E4EAE6] bg-[#F7F9F7] p-3.5 dark:border-[#36504A] dark:bg-[#213633]">
              <div className="typo-label flex items-center gap-2 font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                {connectivityStatus === 'online' && (
                  <CheckCircle2 className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
                )}
                {connectivityStatus === 'offline' && (
                  <CloudOff className="h-4 w-4 text-[#D97706] dark:text-[#FCD34D]" />
                )}
                {connectivityStatus === 'pending-sync' && (
                  <RefreshCw className="h-4 w-4 text-[#D97706] dark:text-[#FCD34D]" />
                )}
                {connectivityStatus === 'sync-error' && (
                  <AlertTriangle className="h-4 w-4 text-[#991B1B] dark:text-[#FCA5A5]" />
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
              <p className="typo-helper mt-1 text-[#64748B] dark:text-[#B3C3BD]">
                {tx(
                  `${pendingOrErrorOps.length} queued · ${conflictOps.length} conflict(s)`,
                  `${pendingOrErrorOps.length} بالانتظار · ${conflictOps.length} تعارض`
                )}
              </p>
            </div>

            <div className="rounded-xl border border-[#E4EAE6] bg-[#F7F9F7] p-3.5 dark:border-[#36504A] dark:bg-[#213633]">
              <div className="typo-label flex items-center gap-2 font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                <ShieldCheck className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
                <span>
                  {tx(
                    'Local Data Protection (AES-GCM 256)',
                    'حماية البيانات المحلية (AES-GCM 256)'
                  )}
                </span>
              </div>
              <p className="typo-helper mt-1 text-[#64748B] dark:text-[#B3C3BD]">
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
              className="rounded-xl border border-[#F87171] bg-[#FEF2F2] p-4 space-y-3 dark:border-[#F87171]/40 dark:bg-[#3B1C1D]"
            >
              <div className="typo-label flex items-center gap-2 font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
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
                    className="rounded-lg border border-[#F87171]/60 bg-white p-3.5 space-y-2.5 dark:bg-[#213633]"
                  >
                    <div className="typo-label font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                      {op.conflict?.reason ?? op.errorDetails}
                    </div>
                    {localAppt && (
                      <div className="typo-helper grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded bg-[#F7F9F7] p-2 dark:bg-[#172927]">
                          <p className="font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                            {tx('This Device Booking', 'حجز هذا الجهاز')}
                          </p>
                          <p className="text-[#64748B] dark:text-[#B3C3BD]">
                            <span className="font-mono-data ltr-isolate">
                              {localAppt.date} · {formatHourTime(localAppt.startHour)}
                            </span>{' '}
                            · {translateRoom(localAppt.room, locale)}
                          </p>
                          <p className="text-[#202B2A] dark:text-[#F2F7F4]">
                            {localAppt.reason}
                          </p>
                        </div>
                        {remoteAppt && (
                          <div className="rounded bg-[#F7F9F7] p-2 dark:bg-[#172927]">
                            <p className="font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                              {tx('Server / Other Device Booking', 'حجز الخادم / جهاز آخر')}
                            </p>
                            <p className="text-[#64748B] dark:text-[#B3C3BD]">
                              <span className="font-mono-data ltr-isolate">
                                {remoteAppt.date} · {formatHourTime(remoteAppt.startHour)}
                              </span>{' '}
                              · {translateRoom(remoteAppt.room, locale)}
                            </p>
                            <p className="text-[#202B2A] dark:text-[#F2F7F4]">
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
                        className="typo-btn typo-label h-8 rounded-lg bg-[#168C83] px-3 text-white hover:bg-[#176B67]"
                      >
                        {tx('Move to Next Open Slot', 'نقل إلى الموعد المتاح التالي')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(op.operationId, 'cancel-local')
                        }
                        className="typo-btn typo-label h-8 rounded-lg border border-[#F87171] px-3 text-[#991B1B] hover:bg-[#FEF2F2] dark:text-[#FCA5A5]"
                      >
                        {tx('Cancel Local Booking', 'إلغاء الحجز المحلي')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(op.operationId, 'override-local')
                        }
                        className="typo-btn typo-label h-8 rounded-lg border border-[#E4EAE6] px-3 text-[#202B2A] hover:bg-[#F7F9F7] dark:border-[#36504A] dark:text-[#F2F7F4]"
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
            <h3 className="typo-label font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
              {tx(
                `Synchronization Outbox (${pendingOperations.length} total)`,
                `صندوق عمليات المزامنة (الإجمالي ${pendingOperations.length})`
              )}
            </h3>
            {recentOps.length === 0 ? (
              <p className="typo-helper rounded-lg border border-dashed border-[#E4EAE6] py-6 text-center text-[#64748B] dark:border-[#36504A] dark:text-[#B3C3BD]">
                {tx(
                  'No pending or recent mutations recorded on this device yet.',
                  'لا توجد عمليات معلقة أو حديثة مسجلة على هذا الجهاز بعد.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-[#E4EAE6] rounded-xl border border-[#E4EAE6] dark:divide-[#36504A] dark:border-[#36504A]">
                {recentOps.map((op) => (
                  <div
                    key={op.operationId}
                    className="typo-helper flex flex-col gap-1 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                          {translateSyncEntityAction(
                            op.entityType,
                            op.operationType,
                            locale
                          )}
                        </span>
                        <span className="font-mono-data ltr-isolate text-[#64748B] dark:text-[#B3C3BD]">
                          {op.entityId.slice(0, 18)}
                        </span>
                      </div>
                      {op.errorDetails && (
                        <p className="mt-0.5 text-[#991B1B] dark:text-[#FCA5A5]">
                          {op.errorDetails}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[#64748B] dark:text-[#B3C3BD]">
                        {tx('retries:', 'محاولات:')}{' '}
                        <span className="font-mono-data ltr-isolate">
                          {op.retryCount}
                        </span>
                      </span>
                      <span
                        className={`typo-label rounded border px-2 py-0.5 font-semibold ${
                          op.status === 'synced'
                            ? 'border-[#A8BDA8] bg-[#E8F0E8] text-[#176B67] dark:bg-[#1D3732] dark:text-[#75C5B4]'
                            : op.status === 'pending'
                              ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#92400E] dark:bg-[#382A13] dark:text-[#FCD34D]'
                              : 'border-[#F87171] bg-[#FEF2F2] text-[#991B1B] dark:bg-[#3B1C1D] dark:text-[#FCA5A5]'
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
              <h3 className="typo-label font-semibold text-[#202B2A] dark:text-[#F2F7F4]">
                {tx(
                  `Recent Audit Trail (${auditLogs.length})`,
                  `سجل التدقيق الأخير (${auditLogs.length})`
                )}
              </h3>
              <div className="space-y-1.5">
                {auditLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="typo-helper flex items-center justify-between gap-2 rounded-lg border border-[#E4EAE6] bg-[#F7F9F7] px-3 py-2 dark:border-[#36504A] dark:bg-[#213633]"
                  >
                    <span className="text-[#202B2A] dark:text-[#F2F7F4] truncate">
                      {log.summary}
                    </span>
                    <span className="font-mono-data ltr-isolate text-[#64748B] dark:text-[#B3C3BD] shrink-0">
                      {log.timestamp.slice(11, 19)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#E4EAE6] px-6 py-3.5 dark:border-[#36504A]">
          <span className="typo-helper text-[#64748B] dark:text-[#B3C3BD]">
            {isOnline
              ? tx('Ready to push pending operations', 'جاهز لإرسال العمليات المعلقة')
              : tx('Waiting for internet connection', 'بانتظار توفر اتصال بالإنترنت')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="typo-btn typo-control h-9 rounded-lg border border-[#E4EAE6] px-4 text-[#202B2A] dark:border-[#36504A] dark:text-[#F2F7F4]"
            >
              {tx('Close', 'إغلاق')}
            </button>
            <button
              type="button"
              disabled={!isOnline || isSyncing || pendingOrErrorOps.length === 0}
              onClick={onManualSync}
              className="typo-btn typo-control inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#168C83] px-4 text-white hover:bg-[#176B67] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              />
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
