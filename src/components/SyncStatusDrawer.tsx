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
  const recentOps = pendingOperations.slice(0, 12);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1524]/60 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-drawer-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[#DDE4EE] bg-white/95 backdrop-blur-xl shadow-2xl dark:border-white/14 dark:bg-[#122036]/96 max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#DDE4EE] px-6 py-4 dark:border-white/10">
          <div>
            <h2
              id="sync-drawer-title"
              className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]"
            >
              {tx(
                'Offline Persistence & Synchronization Outbox',
                'التخزين المحلي وصندوق المزامنة'
              )}
            </h2>
            <p className="typo-helper mt-0.5 text-[#52637A] dark:text-[#B8C4D5]">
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
            className="typo-btn flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDE4EE] bg-white text-[#52637A] transition-colors hover:bg-[#F4F7FB] hover:text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5] dark:hover:bg-[#1A2D49] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Status + Local Encryption Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
              <div className="typo-label flex items-center gap-2 font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                {connectivityStatus === 'online' && (
                  <CheckCircle2 className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
                )}
                {connectivityStatus === 'offline' && (
                  <CloudOff className="h-4 w-4 text-[#B89242] dark:text-[#E8CF96]" />
                )}
                {connectivityStatus === 'pending-sync' && (
                  <RefreshCw className="h-4 w-4 text-[#B89242] dark:text-[#E8CF96]" />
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
              <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
                {tx(
                  `${pendingOrErrorOps.length} queued · ${conflictOps.length} conflict(s)`,
                  `${pendingOrErrorOps.length} بالانتظار · ${conflictOps.length} تعارض`
                )}
              </p>
            </div>

            <div className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-3.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
              <div className="typo-label flex items-center gap-2 font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                <ShieldCheck className="h-4 w-4 text-[#168C83] dark:text-[#75C5B4]" />
                <span>
                  {tx(
                    'Local Data Protection (AES-GCM 256)',
                    'حماية البيانات المحلية (AES-GCM 256)'
                  )}
                </span>
              </div>
              <p className="typo-helper mt-1 text-[#52637A] dark:text-[#B8C4D5]">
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
              className="rounded-xl border border-[#F87171]/50 bg-[#FEF2F2] p-4 space-y-3 dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/70"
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
                    className="rounded-lg border border-[#F87171]/40 bg-white p-3.5 space-y-2.5 dark:border-[#F87171]/30 dark:bg-[#122036]/90"
                  >
                    <div className="typo-label font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                      {op.conflict?.reason ?? op.errorDetails}
                    </div>
                    {localAppt && (
                      <div className="typo-helper grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded-lg border border-[#DDE4EE] bg-[#F8F7F4]/90 p-2.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                          <p className="font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                            {tx('This Device Booking', 'حجز هذا الجهاز')}
                          </p>
                          <p className="text-[#52637A] dark:text-[#B8C4D5]">
                            <span className="font-mono-data ltr-isolate">
                              {localAppt.date} · {formatHourTime(localAppt.startHour)}
                            </span>{' '}
                            · {translateRoom(localAppt.room, locale)}
                          </p>
                          <p className="text-[#101D31] dark:text-[#F4F6FA]">
                            {localAppt.reason}
                          </p>
                        </div>
                        {remoteAppt && (
                          <div className="rounded-lg border border-[#DDE4EE] bg-[#F8F7F4]/90 p-2.5 dark:border-white/10 dark:bg-[#0E1B2F]/80">
                            <p className="font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                              {tx('Server / Other Device Booking', 'حجز الخادم / جهاز آخر')}
                            </p>
                            <p className="text-[#52637A] dark:text-[#B8C4D5]">
                              <span className="font-mono-data ltr-isolate">
                                {remoteAppt.date} · {formatHourTime(remoteAppt.startHour)}
                              </span>{' '}
                              · {translateRoom(remoteAppt.room, locale)}
                            </p>
                            <p className="text-[#101D31] dark:text-[#F4F6FA]">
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
                        className="typo-btn typo-label h-8 rounded-lg bg-[#168C83] px-3 text-white shadow-xs transition-colors hover:bg-[#176B67]"
                      >
                        {tx('Move to Next Open Slot', 'نقل إلى الموعد المتاح التالي')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(op.operationId, 'cancel-local')
                        }
                        className="typo-btn typo-label h-8 rounded-lg border border-[#F87171]/60 bg-white px-3 text-[#991B1B] transition-colors hover:bg-[#FEF2F2] dark:border-[#F87171]/40 dark:bg-[#132238] dark:text-[#FCA5A5] dark:hover:bg-[#3B1C1D]/70"
                      >
                        {tx('Cancel Local Booking', 'إلغاء الحجز المحلي')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(op.operationId, 'override-local')
                        }
                        className="typo-btn typo-label h-8 rounded-lg border border-[#DDE4EE] bg-white px-3 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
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
            <h3 className="typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA]">
              {tx(
                `Synchronization Outbox (${pendingOperations.length} total)`,
                `صندوق عمليات المزامنة (الإجمالي ${pendingOperations.length})`
              )}
            </h3>
            {recentOps.length === 0 ? (
              <p className="typo-helper rounded-xl border border-dashed border-[#DDE4EE] bg-[#F8F7F4]/60 py-6 text-center text-[#52637A] dark:border-white/12 dark:bg-[#0E1B2F]/50 dark:text-[#B8C4D5]">
                {tx(
                  'No pending or recent mutations recorded on this device yet.',
                  'لا توجد عمليات معلقة أو حديثة مسجلة على هذا الجهاز بعد.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-[#E6ECF4] rounded-xl border border-[#DDE4EE] bg-white/80 dark:divide-white/8 dark:border-white/10 dark:bg-[#0E1B2F]/60">
                {recentOps.map((op) => (
                  <div
                    key={op.operationId}
                    className="typo-helper flex flex-col gap-1 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                          {translateSyncEntityAction(
                            op.entityType,
                            op.operationType,
                            locale
                          )}
                        </span>
                        <span className="font-mono-data ltr-isolate text-[#52637A] dark:text-[#B8C4D5]">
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
                      <span className="text-[#52637A] dark:text-[#B8C4D5]">
                        {tx('retries:', 'محاولات:')}{' '}
                        <span className="font-mono-data ltr-isolate">
                          {op.retryCount}
                        </span>
                      </span>
                      <span
                        className={`typo-label rounded-md border px-2 py-0.5 font-semibold ${
                          op.status === 'synced'
                            ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                            : op.status === 'pending'
                              ? 'border-[#D6B978]/50 bg-[#FDF8EC] text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]'
                              : 'border-[#F87171]/50 bg-[#FEF2F2] text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]'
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
              <h3 className="typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                {tx(
                  `Recent Audit Trail (${auditLogs.length})`,
                  `سجل التدقيق الأخير (${auditLogs.length})`
                )}
              </h3>
              <div className="space-y-1.5">
                {auditLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="typo-helper flex items-center justify-between gap-2 rounded-lg border border-[#DDE4EE] bg-[#F8F7F4]/90 px-3 py-2 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                  >
                    <span className="text-[#101D31] dark:text-[#F4F6FA] truncate">
                      {log.summary}
                    </span>
                    <span className="font-mono-data ltr-isolate text-[#52637A] dark:text-[#B8C4D5] shrink-0">
                      {log.timestamp.slice(11, 19)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#DDE4EE] px-6 py-3.5 dark:border-white/10">
          <span className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
            {isOnline
              ? tx('Ready to push pending operations', 'جاهز لإرسال العمليات المعلقة')
              : tx('Waiting for internet connection', 'بانتظار توفر اتصال بالإنترنت')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="typo-btn typo-control h-9 rounded-lg border border-[#DDE4EE] bg-white px-4 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
            >
              {tx('Close', 'إغلاق')}
            </button>
            <button
              type="button"
              disabled={!isOnline || isSyncing || pendingOrErrorOps.length === 0}
              onClick={onManualSync}
              className="typo-btn typo-control inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#168C83] px-4 text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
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
