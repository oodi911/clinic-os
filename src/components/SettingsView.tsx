import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  CreditCard,
  Database,
  Lock,
  Percent,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  BackupRecord,
  BackupVerificationResult,
  BodyModelId,
  ClinicSettings,
  ConnectivityStatus,
  DensityMode,
  DiscountPolicy,
  LanguageDirection,
  PaymentMethodConfig,
  PrinterConfig,
  UserRole,
} from '../types/clinic';
import { BODY_MODEL_PRESETS } from '../data/bodyModels';
import {
  canAccessAdminSettings,
  canManageSuperAdminBillingSettings,
} from '../utils/clinicLogic';
import { PWAInstallButton } from './PWAInstallButton';
import { useI18n } from '../i18n/I18nContext';
import { translateConnectivityShort } from '../i18n/translations';
import { EscPosBridgePreview } from './ReceiptPrintModal';
import { StaffManagementSection } from './StaffManagementSection';
import {
  createClinicBackup,
  listClinicBackups,
  restoreClinicBackup,
  verifyClinicBackup,
} from '../services/backupService';
import type { DemoDatasetCounts } from '../services/demoService';

interface SettingsViewProps {
  currentRole: UserRole;
  currentUserId?: string;
  clinicSettings: ClinicSettings;
  paymentMethods: PaymentMethodConfig[];
  onUpdateBodyModel: (modelId: BodyModelId) => Promise<void>;
  onUpdateSettings: (partial: Partial<ClinicSettings>) => Promise<void>;
  onSavePaymentMethod: (
    method: Partial<PaymentMethodConfig> & {
      code: string;
      nameEn: string;
      nameAr: string;
      isCash: boolean;
    }
  ) => Promise<void>;
  onTogglePaymentMethod: (id: string, isActive: boolean) => Promise<void>;
  onDeletePaymentMethod: (id: string) => Promise<void>;
  onTestPrinterBridge: () => Promise<EscPosBridgePreview>;
  onOpenTechnicalMonitoring?: () => void;
  darkMode: boolean;
  onChangeDarkMode: (dark: boolean) => void;
  density: DensityMode;
  onChangeDensity: (density: DensityMode) => void;
  direction: LanguageDirection;
  onChangeDirection: (dir: LanguageDirection) => void;
  connectivityStatus: ConnectivityStatus;
  pendingSyncCount: number;
  onOpenSyncDrawer: () => void;
  onBackupRestored?: () => Promise<void>;
  demoMode?: boolean;
  demoAllowed?: boolean;
  demoCounts?: DemoDatasetCounts | null;
  onDemoGenerate?: () => Promise<void>;
  onDemoReset?: (confirmPhrase: string) => Promise<void>;
  onToggleDemoMode?: (enabled: boolean) => Promise<void>;
}

export function SettingsView({
  currentRole,
  currentUserId,
  clinicSettings,
  paymentMethods,
  onUpdateBodyModel,
  onUpdateSettings,
  onSavePaymentMethod,
  onTogglePaymentMethod,
  onDeletePaymentMethod,
  onTestPrinterBridge,
  onOpenTechnicalMonitoring,
  darkMode,
  onChangeDarkMode,
  density,
  onChangeDensity,
  direction,
  onChangeDirection,
  connectivityStatus,
  pendingSyncCount,
  onOpenSyncDrawer,
  onBackupRestored,
  demoMode = false,
  demoAllowed = false,
  demoCounts = null,
  onDemoGenerate,
  onDemoReset,
  onToggleDemoMode,
}: SettingsViewProps) {
  const { locale, tx } = useI18n();
  const isOwnerAdmin = canAccessAdminSettings(currentRole);
  const isSuperAdmin = canManageSuperAdminBillingSettings(currentRole);

  const [demoResetOpen, setDemoResetOpen] = useState(false);
  const [demoResetPhrase, setDemoResetPhrase] = useState('');
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoMessage, setDemoMessage] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);

  const [savingModel, setSavingModel] = useState<BodyModelId | null>(null);
  const [modelMessage, setModelMessage] = useState<string | null>(null);

  const [discountPolicy, setDiscountPolicy] = useState<DiscountPolicy>(
    clinicSettings.discountPolicy ?? {
      maxFixedDiscountEgp: 500,
      maxPercentDiscount: 25,
      requireReason: true,
      allowCashierDiscount: true,
    }
  );
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);

  const [printerConfig, setPrinterConfig] = useState<PrinterConfig>(
    clinicSettings.printerConfig ?? {
      model: 'Xprinter XP-D200N',
      paperWidthMm: 80,
      connectionMode: 'browser-print',
      endpointUrl: 'http://localhost:9100/escpos',
      autoOpenCashDrawer: true,
      autoCutPaper: true,
    }
  );
  const [savingPrinter, setSavingPrinter] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState(false);
  const [printerNotice, setPrinterNotice] = useState<string | null>(null);
  const [printerTestPreview, setPrinterTestPreview] =
    useState<EscPosBridgePreview | null>(null);

  const [pmCode, setPmCode] = useState('');
  const [pmNameEn, setPmNameEn] = useState('');
  const [pmNameAr, setPmNameAr] = useState('');
  const [pmIsCash, setPmIsCash] = useState(false);
  const [savingPm, setSavingPm] = useState(false);
  const [pmError, setPmError] = useState<string | null>(null);
  const [pmNotice, setPmNotice] = useState<string | null>(null);

  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [verifyingBackupId, setVerifyingBackupId] = useState<string | null>(null);
  const [verificationById, setVerificationById] = useState<
    Record<string, BackupVerificationResult>
  >({});
  const [restoreTargetId, setRestoreTargetId] = useState<string | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const loadBackups = async () => {
    if (!isOwnerAdmin) return;
    setLoadingBackups(true);
    try {
      const list = await listClinicBackups();
      setBackups(list);
    } catch {
      // keep existing list if offline
    } finally {
      setLoadingBackups(false);
    }
  };

  useEffect(() => {
    if (isOwnerAdmin) {
      void loadBackups();
    }
  }, [isOwnerAdmin]);

  const handleCreateBackup = async () => {
    setBackupError(null);
    setBackupNotice(null);
    setCreatingBackup(true);
    try {
      const created = await createClinicBackup();
      setBackups((prev) => [created, ...prev.filter((b) => b.id !== created.id)]);
      setBackupNotice(
        tx(
          `Verified backup ${created.filename} created (${Math.max(1, Math.round(created.sizeBytes / 1024))} KB).`,
          `تم إنشاء النسخة الاحتياطية الموثّقة ${created.filename} بنجاح.`
        )
      );
    } catch (err) {
      setBackupError(
        err instanceof Error
          ? err.message
          : tx('Failed to create database backup.', 'تعذر إنشاء النسخة الاحتياطية.')
      );
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleVerifyBackup = async (backupId: string) => {
    setBackupError(null);
    setBackupNotice(null);
    setVerifyingBackupId(backupId);
    try {
      const result = await verifyClinicBackup(backupId);
      setVerificationById((prev) => ({ ...prev, [backupId]: result }));
      if (result.integrityOk && result.hasRequiredTables && result.hasActiveOwner) {
        setBackupNotice(
          tx(
            `Integrity & SHA-256 verified for ${backupId}.`,
            `تم التحقق من سلامة قاعدة البيانات والبصمة الرقمية للنسخة ${backupId}.`
          )
        );
      } else {
        setBackupError(
          tx(
            `Backup ${backupId} failed verification (${result.error ?? 'integrity error'}).`,
            `فشل التحقق من سلامة النسخة ${backupId}.`
          )
        );
      }
    } catch (err) {
      setBackupError(
        err instanceof Error
          ? err.message
          : tx('Verification failed.', 'فشل التحقق من النسخة.')
      );
    } finally {
      setVerifyingBackupId(null);
    }
  };

  const handleConfirmRestore = async (backupId: string) => {
    setBackupError(null);
    setBackupNotice(null);
    setRestoringBackup(true);
    try {
      const result = await restoreClinicBackup(backupId, restoreConfirmText.trim());
      setRestoreTargetId(null);
      setRestoreConfirmText('');
      await loadBackups();
      if (onBackupRestored) {
        await onBackupRestored();
      }
      setBackupNotice(
        tx(
          `Restored ${result.restoredBackupId}. Pre-restore safety snapshot saved as ${result.preRestoreBackup.filename}.`,
          `تمت استعادة النسخة ${result.restoredBackupId} بنجاح مع حفظ نسخة أمان تلقائية قبل الاستعادة.`
        )
      );
    } catch (err) {
      setBackupError(
        err instanceof Error
          ? err.message
          : tx('Database restore failed.', 'فشلت استعادة قاعدة البيانات.')
      );
    } finally {
      setRestoringBackup(false);
    }
  };

  useEffect(() => {
    if (clinicSettings.discountPolicy) {
      setDiscountPolicy(clinicSettings.discountPolicy);
    }
    if (clinicSettings.printerConfig) {
      setPrinterConfig(clinicSettings.printerConfig);
    }
  }, [clinicSettings]);

  const handleSelectModel = async (modelId: BodyModelId) => {
    if (!isOwnerAdmin || savingModel) return;
    setSavingModel(modelId);
    setModelMessage(null);
    try {
      await onUpdateBodyModel(modelId);
      setModelMessage(
        tx(
          'Clinic 3D anatomical preset updated across all patient & session workspaces.',
          'تم تحديث نموذج الجسم ثلاثي الأبعاد المعتمد في جميع ملفات المرضى والجلسات.'
        )
      );
    } finally {
      setSavingModel(null);
    }
  };

  const handleToggleLifestyle = async () => {
    if (!isOwnerAdmin) return;
    await onUpdateSettings({
      enableLifestyleIntake: !(clinicSettings.enableLifestyleIntake ?? true),
    });
  };

  const handleSaveDiscountPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || savingPolicy) return;
    setSavingPolicy(true);
    setPolicyError(null);
    setPolicyNotice(null);
    try {
      await onUpdateSettings({ discountPolicy });
      setPolicyNotice(
        tx(
          'Super Admin discount policy updated.',
          'تم تحديث سياسة الخصومات الخاصة بالمدير الأعلى.'
        )
      );
    } catch (err) {
      setPolicyError(
        err instanceof Error
          ? err.message
          : tx('Unable to save discount policy.', 'تعذر حفظ سياسة الخصم.')
      );
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSavePrinter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnerAdmin || savingPrinter) return;
    setSavingPrinter(true);
    setPrinterNotice(null);
    try {
      await onUpdateSettings({ printerConfig });
      setPrinterNotice(
        tx(
          'Xprinter XP-D200N 80mm thermal settings saved.',
          'تم حفظ إعدادات الطابعة الحرارية Xprinter XP-D200N (80mm).'
        )
      );
    } finally {
      setSavingPrinter(false);
    }
  };

  const handleRunTestEscPos = async () => {
    if (!isOwnerAdmin || testingPrinter) return;
    setTestingPrinter(true);
    try {
      const res = await onTestPrinterBridge();
      setPrinterTestPreview(res);
    } finally {
      setTestingPrinter(false);
    }
  };

  const handleAddPaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || savingPm) return;
    if (!pmCode.trim() || !pmNameEn.trim() || !pmNameAr.trim()) {
      setPmError(
        tx(
          'Code, English name, and Arabic name are required.',
          'الكود والاسم بالإنجليزية والاسم بالعربية حقول مطلوبة.'
        )
      );
      return;
    }
    setSavingPm(true);
    setPmError(null);
    setPmNotice(null);
    try {
      await onSavePaymentMethod({
        code: pmCode.trim(),
        nameEn: pmNameEn.trim(),
        nameAr: pmNameAr.trim(),
        isCash: pmIsCash,
      });
      setPmCode('');
      setPmNameEn('');
      setPmNameAr('');
      setPmIsCash(false);
      setPmNotice(
        tx(
          'Payment method saved and synced across Cashier POS.',
          'تم حفظ طريقة الدفع ومزامنتها مع شاشة الكاشير.'
        )
      );
    } catch (err) {
      setPmError(
        err instanceof Error
          ? err.message
          : tx('Unable to save payment method.', 'تعذر حفظ طريقة الدفع.')
      );
    } finally {
      setSavingPm(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      {/* User Workspace Preferences */}
      <section className="glass-surface rounded-2xl p-6 space-y-6">
        <div>
          <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
            {tx('Clinic OS Workspace Preferences', 'تفضيلات مساحة عمل Clinic OS')}
          </h2>
          <p className="typo-body mt-1 text-[#52637A] dark:text-[#B8C4D5]">
            {tx(
              'Configure surface contrast, table density, and English / Arabic RTL orientation.',
              'ضبط تباين العرض، كثافة الجداول، واتجاه الواجهة بين الإنجليزية والعربية (RTL).'
            )}
          </p>
        </div>

        <div className="flex flex-col gap-3 border-t border-[#DDE4EE] pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
          <div>
            <h3 className="typo-body font-medium text-[#101D31] dark:text-[#F4F6FA]">
              {tx('Clinical Surface Theme', 'مظهر السطح السريري')}
            </h3>
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                'Warm Ivory daylight or Deep Navy low-glare Liquid Glass mode',
                'الوضع النهاري العاجي أو الوضع الليلي الكحلي منخفض التوهج'
              )}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[#DDE4EE] bg-[#F4F6FA] p-1 dark:border-white/10 dark:bg-[#0D1A2D]">
            <button
              type="button"
              onClick={() => onChangeDarkMode(false)}
              className={`typo-btn typo-label rounded-lg px-3.5 py-1.5 transition-colors ${
                !darkMode
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              {tx('Light Mode', 'الوضع النهاري')}
            </button>
            <button
              type="button"
              onClick={() => onChangeDarkMode(true)}
              className={`typo-btn typo-label rounded-lg px-3.5 py-1.5 transition-colors ${
                darkMode
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              {tx('Dark Mode', 'الوضع الليلي')}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-[#DDE4EE] pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
          <div>
            <h3 className="typo-body font-medium text-[#101D31] dark:text-[#F4F6FA]">
              {tx('Operational Grid Density', 'كثافة الجداول التشغيلية')}
            </h3>
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                'Standard (40px) for reception or Compact (32px) for high-volume schedule scanning',
                'قياسي (40px) للاستقبال أو مكثف (32px) لاستعراض جداول المواعيد المزدحمة'
              )}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[#DDE4EE] bg-[#F4F6FA] p-1 dark:border-white/10 dark:bg-[#0D1A2D]">
            <button
              type="button"
              onClick={() => onChangeDensity('standard')}
              className={`typo-btn typo-label rounded-lg px-3.5 py-1.5 transition-colors ${
                density === 'standard'
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              {tx('Standard', 'قياسي')}
            </button>
            <button
              type="button"
              onClick={() => onChangeDensity('compact')}
              className={`typo-btn typo-label rounded-lg px-3.5 py-1.5 transition-colors ${
                density === 'compact'
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              {tx('Compact', 'مكثف')}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-[#DDE4EE] pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
          <div>
            <h3 className="typo-body font-medium text-[#101D31] dark:text-[#F4F6FA]">
              {tx(
                'Interface Language & RTL Alignment',
                'لغة الواجهة واتجاه التخطيط (RTL)'
              )}
            </h3>
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
              {tx(
                'Switch between English (LTR) and العربية (IBM Plex Sans Arabic RTL) without losing active state',
                'التبديل الفوري بين الإنجليزية (LTR) والعربية (IBM Plex Sans Arabic RTL) مع الحفاظ على الحالة الحالية'
              )}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[#DDE4EE] bg-[#F4F6FA] p-1 dark:border-white/10 dark:bg-[#0D1A2D]">
            <button
              type="button"
              onClick={() => onChangeDirection('ltr')}
              className={`typo-btn typo-label rounded-lg px-3.5 py-1.5 transition-colors ${
                direction === 'ltr'
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              English (LTR)
            </button>
            <button
              type="button"
              onClick={() => onChangeDirection('rtl')}
              className={`typo-btn typo-label rounded-lg px-3.5 py-1.5 transition-colors ${
                direction === 'rtl'
                  ? 'bg-[#101D31] text-white shadow-xs dark:bg-[#294F7F] dark:text-white'
                  : 'text-[#52637A] hover:text-[#101D31] dark:text-[#B8C4D5] dark:hover:text-white'
              }`}
            >
              العربية (RTL)
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-[#DDE4EE] pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
          <div>
            <h3 className="typo-body font-medium text-[#101D31] dark:text-[#F4F6FA]">
              {tx(
                'Offline App Shell & Encrypted Storage',
                'وضع العمل دون إنترنت والتخزين المشفر'
              )}
            </h3>
            <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
              {tx('Status:', 'الحالة:')}{' '}
              {translateConnectivityShort(
                connectivityStatus,
                pendingSyncCount,
                0,
                locale
              )}{' '}
              ·{' '}
              {tx(
                `${pendingSyncCount} queued operation(s) · IndexedDB protected via Web Crypto AES-GCM`,
                `${pendingSyncCount} عملية بالانتظار · قاعدة IndexedDB محمية بتشفير Web Crypto AES-GCM`
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onOpenSyncDrawer}
              className="typo-btn typo-label inline-flex h-9 items-center rounded-lg border border-[#DDE4EE] bg-white px-3 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
            >
              {tx('View Sync Outbox', 'عرض صندوق المزامنة')}
            </button>
          </div>
        </div>
      </section>

      {/* Owner & Operations Admin: Clinical 3D Model */}
      {isOwnerAdmin && (
        <section className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#294F7F]/25 bg-[#F1F5FA] text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
                <Box className="h-4 w-4" />
              </div>
              <div>
                <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx(
                    'Clinic 3D Human Body Model (Admin Configuration)',
                    'نموذج الجسم البشري ثلاثي الأبعاد المعتمد'
                  )}
                </h2>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {tx(
                    'Select the standardized anatomical 3D body preset used across Registration, Patient EMR, and Sessions.',
                    'اختر النموذج التشريحي ثلاثي الأبعاد المعتمد في التسجيل والسجل الطبي وجلسات العلاج.'
                  )}
                </p>
              </div>
            </div>
            <span className="typo-helper font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
              {tx('Updated by:', 'آخر تحديث:')}{' '}
              {clinicSettings.updatedBy}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {BODY_MODEL_PRESETS.map((preset) => {
              const active = clinicSettings.selectedBodyModelId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={savingModel !== null}
                  onClick={() => void handleSelectModel(preset.id)}
                  className={`min-w-0 whitespace-normal rounded-xl border p-4 text-start transition-colors ${
                    active
                      ? 'border-[#294F7F] bg-[#F1F5FA] dark:border-[#93B8E8] dark:bg-[#294F7F]/25'
                      : 'border-[#DDE4EE] bg-[#F8F7F4]/90 hover:border-[#294F7F]/50 dark:border-white/10 dark:bg-[#0E1B2F]/80 dark:hover:border-[#93B8E8]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                      {locale === 'ar' ? preset.nameAr : preset.nameEn}
                    </span>
                    {active && (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#168C83] dark:text-[#75C5B4]" />
                    )}
                  </div>
                  <p className="typo-helper mt-1.5 whitespace-normal break-words text-[#52637A] dark:text-[#B8C4D5]">
                    {locale === 'ar' ? preset.descriptionAr : preset.descriptionEn}
                  </p>
                </button>
              );
            })}
          </div>

          {modelMessage && (
            <p className="typo-label text-[#176B67] dark:text-[#75C5B4]">
              {modelMessage}
            </p>
          )}
        </section>
      )}

      {/* Intake Toggle & Super-Admin Discount Policy */}
      {isOwnerAdmin && (
        <section className="glass-surface rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDE4EE] pb-4 dark:border-white/10">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#294F7F]/25 bg-[#F1F5FA] text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
                <Percent className="h-4 w-4" />
              </div>
              <div>
                <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx(
                    'Patient Intake & Discount Policy',
                    'سياسة تسجيل المرضى والخصومات'
                  )}
                </h2>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {tx(
                    'Control optional lifestyle questions in Step 3 and enforce billing discount caps.',
                    'التحكم في أسئلة نمط الحياة الاختيارية بالخطوة 3 وضبط حدود الخصم في الفواتير.'
                  )}
                </p>
              </div>
            </div>
            <span className="typo-label rounded-lg border border-[#168C83]/30 bg-[#E9F5F2] px-2.5 py-1 font-mono-data text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
              {tx('Active Currency:', 'العملة النشطة:')} {clinicSettings.activeCurrency ?? 'EGP'}
            </span>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="typo-body font-medium text-[#101D31] dark:text-[#F4F6FA]">
                {tx(
                  'Include Lifestyle Intake Questions in Patient Registration',
                  'تضمين أسئلة نمط الحياة في نموذج تسجيل المريض'
                )}
              </h3>
              <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                {tx(
                  'Optional smoking, sleep, nutrition, and hydration section in Step 3.',
                  'قسم اختياري للتدخين والنوم والتغذية والترطيب في الخطوة الثالثة.'
                )}
              </p>
            </div>
            <button
              type="button"
              data-testid="toggle-lifestyle-intake"
              onClick={() => void handleToggleLifestyle()}
              className={`typo-btn typo-label inline-flex h-9 items-center rounded-lg px-4 transition-colors ${
                clinicSettings.enableLifestyleIntake ?? true
                  ? 'bg-[#168C83] text-white shadow-xs hover:bg-[#176B67]'
                  : 'border border-[#DDE4EE] bg-white text-[#52637A] hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]'
              }`}
            >
              {(clinicSettings.enableLifestyleIntake ?? true)
                ? tx('Enabled', 'مفعّل')
                : tx('Disabled', 'معطّل')}
            </button>
          </div>

          {/* Super Admin Only Discount Policy */}
          <form
            onSubmit={(e) => void handleSaveDiscountPolicy(e)}
            className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-4 dark:border-white/10 dark:bg-[#0E1B2F]/80"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="typo-body font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                  {tx('Manual Discount Caps (Super Admin Only)', 'حدود الخصم اليدوي (المدير الأعلى فقط)')}
                </span>
              </div>
              {!isSuperAdmin && (
                <span
                  data-testid="discount-policy-locked-badge"
                  className="inline-flex items-center gap-1 rounded-md border border-[#D6B978]/50 bg-[#FDF8EC] px-2.5 py-1 typo-label text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>
                    {tx(
                      'Locked for Clinic Operations Admin (Owner Only)',
                      'مقفل لمدير التشغيل (متاح للمالك فقط)'
                    )}
                  </span>
                </span>
              )}
            </div>

            {policyError && (
              <div className="flex items-center gap-2 rounded-xl border border-[#F87171]/50 bg-[#FEF2F2] px-3 py-2 typo-helper text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#3B1C1D]/80 dark:text-[#FCA5A5]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{policyError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="policy-max-fixed"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
                >
                  {tx('Max Fixed Discount (EGP)', 'أقصى خصم ثابت (ج.م)')}
                </label>
                <input
                  id="policy-max-fixed"
                  type="number"
                  dir="ltr"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={discountPolicy.maxFixedDiscountEgp}
                  onChange={(e) =>
                    setDiscountPolicy({
                      ...discountPolicy,
                      maxFixedDiscountEgp: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none disabled:opacity-60 dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>

              <div>
                <label
                  htmlFor="policy-max-percent"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
                >
                  {tx('Max Percentage Discount (%)', 'أقصى نسبة خصم (%)')}
                </label>
                <input
                  id="policy-max-percent"
                  type="number"
                  dir="ltr"
                  min="0"
                  max="100"
                  disabled={!isSuperAdmin}
                  value={discountPolicy.maxPercentDiscount}
                  onChange={(e) =>
                    setDiscountPolicy({
                      ...discountPolicy,
                      maxPercentDiscount: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                    })
                  }
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none disabled:opacity-60 dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 text-[#101D31] dark:text-[#F4F6FA]">
              <label className="inline-flex items-center gap-2 typo-body cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={discountPolicy.allowCashierDiscount}
                  onChange={(e) =>
                    setDiscountPolicy({
                      ...discountPolicy,
                      allowCashierDiscount: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-[#294F7F]"
                />
                <span>
                  {tx(
                    'Allow Cashier & Admin to apply discounts within policy',
                    'السماح للكاشير ومدير التشغيل بتطبيق الخصم ضمن الحد المسموح'
                  )}
                </span>
              </label>

              <label className="inline-flex items-center gap-2 typo-body cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={discountPolicy.requireReason}
                  onChange={(e) =>
                    setDiscountPolicy({
                      ...discountPolicy,
                      requireReason: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-[#294F7F]"
                />
                <span>
                  {tx('Require written reason on every discount', 'إلزام كتابة سبب الخصم')}
                </span>
              </label>
            </div>

            {isSuperAdmin && (
              <div className="flex items-center justify-between gap-3">
                <span className="typo-label text-[#176B67] dark:text-[#75C5B4]">
                  {policyNotice ?? ''}
                </span>
                <button
                  type="submit"
                  data-testid="save-discount-policy-btn"
                  disabled={savingPolicy}
                  className="typo-btn typo-label h-9 rounded-lg bg-[#101D31] px-4 text-white shadow-xs transition-colors hover:bg-[#1B2F4D] disabled:opacity-50 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
                >
                  {savingPolicy
                    ? tx('Saving...', 'جارٍ الحفظ...')
                    : tx('Save Discount Policy', 'حفظ سياسة الخصم')}
                </button>
              </div>
            )}
          </form>
        </section>
      )}

      {/* Xprinter XP-D200N 80mm Thermal POS & ESC/POS Bridge */}
      {isOwnerAdmin && (
        <section className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#294F7F]/25 bg-[#F1F5FA] text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
                <Printer className="h-4 w-4" />
              </div>
              <div>
                <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx(
                    'Xprinter XP-D200N (80mm Thermal POS & Cash Drawer)',
                    'طابعة الإيصالات الحرارية Xprinter XP-D200N (80mm)'
                  )}
                </h2>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {tx(
                    'Supports 80mm browser thermal roll printing plus ESC/POS payload generation (native USB/RJ11 24V drawer kick requires a local workstation bridge).',
                    'تدعم الطباعة الحرارية 80mm عبر المتصفح وتجهيز أوامر ESC/POS (يتطلب فتح الدرج عبر RJ11 24V وجود جسر طباعة محلي).'
                  )}
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={(e) => void handleSavePrinter(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="printer-conn-mode"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
                >
                  {tx('Connection Mode', 'وضع الاتصال')}
                </label>
                <select
                  id="printer-conn-mode"
                  value={printerConfig.connectionMode}
                  onChange={(e) =>
                    setPrinterConfig({
                      ...printerConfig,
                      connectionMode: e.target.value as PrinterConfig['connectionMode'],
                    })
                  }
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                >
                  <option value="browser-print">
                    {tx('Browser 80mm Print (Direct)', 'طباعة المتصفح 80mm (مباشر)')}
                  </option>
                  <option value="usb-bridge-sim">
                    {tx('USB ESC/POS Bridge (Simulated)', 'جسر USB ESC/POS (محاكى)')}
                  </option>
                  <option value="network-bridge-sim">
                    {tx('Network LAN ESC/POS Bridge (Simulated)', 'جسر شبكة ESC/POS (محاكى)')}
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="printer-endpoint"
                  className="typo-label block text-[#101D31] dark:text-[#F4F6FA]"
                >
                  {tx('Local Bridge Endpoint URL', 'رابط جسر الطباعة المحلي')}
                </label>
                <input
                  id="printer-endpoint"
                  type="text"
                  dir="ltr"
                  value={printerConfig.endpointUrl ?? ''}
                  onChange={(e) =>
                    setPrinterConfig({
                      ...printerConfig,
                      endpointUrl: e.target.value,
                    })
                  }
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-[#DDE4EE] bg-white/95 px-3 font-mono-data text-[#101D31] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 text-[#101D31] dark:text-[#F4F6FA]">
              <label className="inline-flex items-center gap-2 typo-body cursor-pointer">
                <input
                  type="checkbox"
                  checked={printerConfig.autoOpenCashDrawer}
                  onChange={(e) =>
                    setPrinterConfig({
                      ...printerConfig,
                      autoOpenCashDrawer: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-[#294F7F]"
                />
                <span>
                  {tx(
                    'Include RJ11 Cash Drawer Kick Command (ESC p 0)',
                    'تضمين أمر فتح درج النقدية (ESC p 0)'
                  )}
                </span>
              </label>

              <label className="inline-flex items-center gap-2 typo-body cursor-pointer">
                <input
                  type="checkbox"
                  checked={printerConfig.autoCutPaper}
                  onChange={(e) =>
                    setPrinterConfig({
                      ...printerConfig,
                      autoCutPaper: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-[#294F7F]"
                />
                <span>
                  {tx('Auto-Cut Paper Command (GS V 66)', 'أمر القص التلقائي للورق (GS V 66)')}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="typo-label text-[#176B67] dark:text-[#75C5B4]">
                {printerNotice ?? ''}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="test-escpos-btn"
                  disabled={testingPrinter}
                  onClick={() => void handleRunTestEscPos()}
                  className="typo-btn typo-label h-9 rounded-lg border border-[#DDE4EE] bg-white px-3.5 text-[#101D31] transition-colors hover:bg-[#F4F7FB] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                >
                  {testingPrinter
                    ? tx('Testing...', 'جارٍ الاختبار...')
                    : tx('Test ESC/POS', 'اختبار ESC/POS')}
                </button>
                <button
                  type="submit"
                  disabled={savingPrinter}
                  className="typo-btn typo-label h-9 rounded-lg bg-[#101D31] px-4 text-white shadow-xs transition-colors hover:bg-[#1B2F4D] disabled:opacity-50 dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
                >
                  {savingPrinter
                    ? tx('Saving...', 'جارٍ الحفظ...')
                    : tx('Save Printer Settings', 'حفظ إعدادات الطابعة')}
                </button>
              </div>
            </div>
          </form>

          {printerTestPreview && (
            <div
              data-testid="settings-escpos-preview"
              className="rounded-xl border border-[#294F7F]/30 bg-[#F8F7F4]/90 p-4 space-y-2 dark:border-[#294F7F]/40 dark:bg-[#0E1B2F]/80"
            >
              <div className="flex items-center justify-between">
                <span className="typo-label font-semibold text-[#294F7F] dark:text-[#C5D8F2]">
                  {tx(
                    'ESC/POS Test Output (Simulated Bridge)',
                    'مخرجات اختبار ESC/POS (جسر محاكى)'
                  )}
                </span>
                <span className="typo-helper font-mono-data text-[#52637A] dark:text-[#B8C4D5]">
                  {printerTestPreview.timestamp}
                </span>
              </div>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-lg border border-[#DDE4EE] bg-white/95 p-2.5 text-[11px] font-mono-data text-[#101D31] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA]"
              >
                {printerTestPreview.textPreview}
              </pre>
              <p dir="ltr" className="truncate font-mono-data text-[11px] text-[#52637A] dark:text-[#B8C4D5]">
                HEX: {printerTestPreview.hexPreview}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Super Admin Only: Payment Methods CRUD */}
      {isOwnerAdmin && (
        <section className="glass-surface rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#294F7F]/25 bg-[#F1F5FA] text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/25 dark:text-[#C5D8F2]">
                <CreditCard className="h-4 w-4" />
              </div>
              <div>
                <h2 className="typo-section-title text-[#101D31] dark:text-[#F4F6FA]">
                  {tx(
                    'Payment Methods Administration (Super Admin Only)',
                    'إدارة طرق الدفع (المدير الأعلى فقط)'
                  )}
                </h2>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {tx(
                    'Configure Cash vs Non-Cash split-payment methods available at the Cashier desk.',
                    'إدارة طرق الدفع النقدية وغير النقدية المتاحة في الدفع المقسم بالكاشير.'
                  )}
                </p>
              </div>
            </div>
            {!isSuperAdmin && (
              <span
                data-testid="payment-methods-locked-badge"
                className="inline-flex items-center gap-1 rounded-md border border-[#D6B978]/50 bg-[#FDF8EC] px-2.5 py-1 typo-label text-[#8A6920] dark:border-[#D6B978]/35 dark:bg-[#D6B978]/15 dark:text-[#E8CF96]"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>
                  {tx(
                    'Read-Only for Clinic Admin (Super Admin Only)',
                    'للقراءة فقط لمدير التشغيل (متاح للمالك فقط)'
                  )}
                </span>
              </span>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#DDE4EE] dark:border-white/10">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="typo-label border-b border-[#DDE4EE] bg-[#F8F7F4]/90 text-[#52637A] dark:border-white/10 dark:bg-[#0D1A2D]/70 dark:text-[#B8C4D5]">
                  <th className="py-2.5 px-3 text-start font-medium">{tx('Code', 'الكود')}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{tx('English Name', 'الاسم بالإنجليزية')}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{tx('Arabic Name', 'الاسم بالعربية')}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{tx('Drawer Impact', 'تأثير العهدة')}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{tx('Status', 'الحالة')}</th>
                  {isSuperAdmin && (
                    <th className="py-2.5 px-3 text-end font-medium">{tx('Actions', 'الإجراءات')}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6ECF4] dark:divide-white/8">
                {paymentMethods.map((pm) => (
                  <tr
                    key={pm.id}
                    className="typo-body text-[#101D31] transition-colors hover:bg-[#F4F7FB]/80 dark:text-[#F4F6FA] dark:hover:bg-[#162740]/50"
                  >
                    <td className="py-2.5 px-3 font-mono-data font-semibold">{pm.code}</td>
                    <td className="py-2.5 px-3">{pm.nameEn}</td>
                    <td className="py-2.5 px-3">{pm.nameAr}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`typo-label rounded-md px-2 py-0.5 border ${
                          pm.isCash
                            ? 'border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]'
                            : 'border-[#DDE4EE] bg-[#F4F6FA] text-[#52637A] dark:border-white/12 dark:bg-[#132238] dark:text-[#B8C4D5]'
                        }`}
                      >
                        {pm.isCash
                          ? tx('Credits Cash Custody', 'يُضاف للعهدة النقدية')
                          : tx('Non-Cash (Bank/Digital)', 'غير نقدي')}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`typo-label font-semibold ${
                          pm.isActive
                            ? 'text-[#176B67] dark:text-[#75C5B4]'
                            : 'text-[#52637A] dark:text-[#94A3B8]'
                        }`}
                      >
                        {pm.isActive ? tx('Active', 'نشط') : tx('Inactive', 'معطل')}
                      </span>
                    </td>
                    {isSuperAdmin && (
                      <td className="py-2.5 px-3 text-end">
                        <div className="inline-flex items-center gap-2">
                          {pm.code !== 'Cash' && (
                            <button
                              type="button"
                              onClick={() => void onTogglePaymentMethod(pm.id, !pm.isActive)}
                              className="typo-btn typo-label rounded-lg border border-[#DDE4EE] bg-white px-2.5 py-1 text-[#101D31] transition-colors hover:border-[#294F7F] hover:bg-[#F1F5FA] dark:border-white/12 dark:bg-[#132238] dark:text-[#F4F6FA] dark:hover:bg-[#1A2D49]"
                            >
                              {pm.isActive
                                ? tx('Disable', 'تعطيل')
                                : tx('Enable', 'تفعيل')}
                            </button>
                          )}
                          {!pm.isSystem && (
                            <button
                              type="button"
                              onClick={() => void onDeletePaymentMethod(pm.id)}
                              aria-label={tx(`Delete ${pm.nameEn}`, `حذف ${pm.nameAr}`)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#F87171]/50 text-[#991B1B] transition-colors hover:bg-[#FEF2F2] dark:border-[#F87171]/35 dark:text-[#FCA5A5] dark:hover:bg-[#3B1C1D]/60"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {isSuperAdmin && (
            <form
              onSubmit={(e) => void handleAddPaymentMethod(e)}
              className="rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 p-4 space-y-3 dark:border-white/10 dark:bg-[#0E1B2F]/80"
            >
              <h3 className="typo-label flex items-center gap-1.5 font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                <Plus className="h-3.5 w-3.5 text-[#294F7F] dark:text-[#93B8E8]" />
                <span>{tx('Add Custom Payment Method', 'إضافة طريقة دفع مخصصة')}</span>
              </h3>

              {pmError && (
                <p className="typo-helper text-[#991B1B] dark:text-[#FCA5A5]">{pmError}</p>
              )}
              {pmNotice && (
                <p className="typo-helper text-[#176B67] dark:text-[#75C5B4]">{pmNotice}</p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="text"
                  data-testid="pm-code-input"
                  value={pmCode}
                  onChange={(e) => setPmCode(e.target.value)}
                  placeholder={tx('Code (e.g. VodafoneCash)', 'الكود')}
                  className="typo-control h-9 rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 font-mono-data text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
                <input
                  type="text"
                  data-testid="pm-name-en-input"
                  value={pmNameEn}
                  onChange={(e) => setPmNameEn(e.target.value)}
                  placeholder={tx('English Name (e.g. Vodafone Cash)', 'الاسم بالإنجليزية')}
                  className="typo-control h-9 rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
                <input
                  type="text"
                  data-testid="pm-name-ar-input"
                  value={pmNameAr}
                  onChange={(e) => setPmNameAr(e.target.value)}
                  placeholder={tx('Arabic Name (فودافون كاش)', 'الاسم بالعربية')}
                  className="typo-control h-9 rounded-lg border border-[#DDE4EE] bg-white/95 px-2.5 text-[#101D31] placeholder:text-[#7B8BA1] focus:border-[#294F7F] focus:outline-none dark:border-white/12 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 typo-label cursor-pointer text-[#101D31] dark:text-[#F4F6FA]">
                    <input
                      type="checkbox"
                      checked={pmIsCash}
                      onChange={(e) => setPmIsCash(e.target.checked)}
                      className="h-4 w-4 accent-[#294F7F]"
                    />
                    <span>{tx('Cash Drawer?', 'عهدة نقدية؟')}</span>
                  </label>
                  <button
                    type="submit"
                    data-testid="add-payment-method-btn"
                    disabled={savingPm}
                    className="typo-btn typo-label h-9 rounded-lg bg-[#168C83] px-3.5 text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
                  >
                    {tx('Add Method', 'إضافة')}
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Staff & User Management (Owner & Admin Only) */}
      {isOwnerAdmin && (
        <StaffManagementSection
          currentRole={currentRole}
          currentUserId={currentUserId}
        />
      )}

      {/* Database Backup & Restore Governance (Owner & Admin Only) */}
      {isOwnerAdmin && (
        <section
          className="glass-surface rounded-2xl p-6 space-y-4"
          data-testid="database-backup-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[#101D31] dark:text-[#F4F6FA]">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#294F7F]/25 bg-[#EEF4FB] text-[#294F7F] dark:border-[#294F7F]/40 dark:bg-[#294F7F]/20 dark:text-[#93B8E6]">
                <Database className="h-4 w-4" />
              </div>
              <div>
                <h2 className="typo-section-title">
                  {tx('Database Backup & Recovery', 'النسخ الاحتياطي واستعادة قاعدة البيانات')}
                </h2>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {tx(
                    'Atomic SQLite snapshots with SHA-256 verification and automatic pre-restore protection.',
                    'نسخ احتياطية ذرية لقاعدة SQLite مع فحص البصمة الرقمية SHA-256 وحماية تلقائية قبل الاستعادة.'
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingBackups}
                onClick={() => void loadBackups()}
                className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DDE4EE] bg-white px-3 text-[#101D31] transition-colors hover:border-[#294F7F] dark:border-white/12 dark:bg-[#122036] dark:text-[#F4F6FA]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingBackups ? 'animate-spin' : ''}`} />
                <span>{tx('Refresh', 'تحديث')}</span>
              </button>
              <button
                type="button"
                data-testid="create-backup-btn"
                disabled={creatingBackup}
                onClick={() => void handleCreateBackup()}
                className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#168C83] px-3.5 text-white shadow-xs transition-colors hover:bg-[#176B67] disabled:opacity-50"
              >
                <Database className="h-4 w-4" />
                <span>
                  {creatingBackup
                    ? tx('Creating Snapshot...', 'جاري إنشاء النسخة...')
                    : tx('Create Verified Backup', 'إنشاء نسخة احتياطية موثّقة')}
                </span>
              </button>
            </div>
          </div>

          {backupError && (
            <div className="flex items-center gap-2 rounded-xl border border-[#F87171]/40 bg-[#FEF2F2] px-3.5 py-2.5 typo-label text-[#991B1B] dark:bg-[#3B1C1D] dark:text-[#FCA5A5]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{backupError}</span>
            </div>
          )}

          {backupNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-[#168C83]/35 bg-[#E9F5F2] px-3.5 py-2.5 typo-label text-[#176B67] dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{backupNotice}</span>
            </div>
          )}

          {backups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DDE4EE] px-4 py-6 text-center typo-helper text-[#52637A] dark:border-white/12 dark:text-[#B8C4D5]">
              {tx(
                'No SQLite backups stored yet. Create a verified snapshot before major operational changes.',
                'لا توجد نسخ احتياطية محفوظة بعد. أنشئ نسخة احتياطية موثّقة قبل أي تغييرات تشغيلية كبيرة.'
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {backups.map((b) => {
                const verification = verificationById[b.id];
                const isRestoreOpen = restoreTargetId === b.id;
                return (
                  <div
                    key={b.id}
                    data-testid={`backup-row-${b.id}`}
                    className="rounded-xl border border-[#DDE4EE] bg-white/80 p-3.5 space-y-2.5 dark:border-white/10 dark:bg-[#0E1B2F]/80"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-data typo-label font-semibold text-[#101D31] dark:text-[#F4F6FA]">
                            {b.filename}
                          </span>
                          <span className="rounded-md border border-[#294F7F]/25 bg-[#EEF4FB] px-2 py-0.5 text-[11px] font-semibold uppercase text-[#294F7F] dark:bg-[#294F7F]/25 dark:text-[#93B8E6]">
                            {b.kind}
                          </span>
                          {b.integrityOk && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#E9F5F2] px-2 py-0.5 text-[11px] font-semibold text-[#176B67] dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
                              <CheckCircle2 className="h-3 w-3" />
                              {tx('Integrity OK', 'سليمة')}
                            </span>
                          )}
                        </div>
                        <p className="font-mono-data typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                          {b.createdAt.slice(0, 19).replace('T', ' ')} •{' '}
                          {Math.max(1, Math.round(b.sizeBytes / 1024))} KB • SHA-256:{' '}
                          {b.sha256.slice(0, 12)}… •{' '}
                          {tx(
                            `${b.counts.patients} patients, ${b.counts.invoices} invoices, ${b.counts.users} users`,
                            `${b.counts.patients} مريض، ${b.counts.invoices} فاتورة، ${b.counts.users} مستخدم`
                          )}
                        </p>
                        {verification && (
                          <p className="typo-helper text-[#176B67] dark:text-[#75C5B4]">
                            {tx(
                              `Verified ${verification.verifiedAt.slice(11, 19)} — Integrity: ${verification.integrityOk ? 'OK' : 'FAIL'}, Tables: ${verification.hasRequiredTables ? 'OK' : 'FAIL'}, Active Owner: ${verification.hasActiveOwner ? 'OK' : 'FAIL'}`,
                              `تم التحقق ${verification.verifiedAt.slice(11, 19)} — السلامة: ${verification.integrityOk ? 'سليمة' : 'خطأ'}`
                            )}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={verifyingBackupId === b.id}
                          onClick={() => void handleVerifyBackup(b.id)}
                          className="typo-btn typo-helper h-8 rounded-lg border border-[#DDE4EE] bg-white px-2.5 font-semibold text-[#101D31] hover:border-[#294F7F] dark:border-white/12 dark:bg-[#122036] dark:text-[#F4F6FA]"
                        >
                          {verifyingBackupId === b.id
                            ? tx('Verifying...', 'جاري الفحص...')
                            : tx('Verify Integrity', 'فحص السلامة')}
                        </button>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreTargetId(isRestoreOpen ? null : b.id);
                              setRestoreConfirmText('');
                            }}
                            className="typo-btn typo-helper inline-flex h-8 items-center gap-1 rounded-lg border border-[#F59E0B]/40 bg-[#FEF3C7]/60 px-2.5 font-semibold text-[#92400E] hover:bg-[#FEF3C7] dark:bg-[#78350F]/30 dark:text-[#FCD34D]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{tx('Restore', 'استعادة')}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {isRestoreOpen && isSuperAdmin && (
                      <div className="rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] p-3 space-y-2.5 dark:border-[#F59E0B]/30 dark:bg-[#2A2010]">
                        <p className="typo-helper text-[#92400E] dark:text-[#FCD34D]">
                          {tx(
                            'Owner confirmation required: Restoring replaces live clinic tables after saving an automatic pre-restore safety snapshot. Type RESTORE to proceed.',
                            'يلزم تأكيد المالك: ستستبدل الاستعادة الجداول الحالية بعد حفظ نسخة أمان تلقائية. اكتب RESTORE للمتابعة.'
                          )}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={restoreConfirmText}
                            onChange={(e) => setRestoreConfirmText(e.target.value)}
                            placeholder="RESTORE"
                            className="typo-control h-9 w-44 rounded-lg border border-[#DDE4EE] bg-white px-2.5 font-mono-data text-[#101D31] dark:border-white/15 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                          />
                          <button
                            type="button"
                            disabled={
                              restoringBackup || restoreConfirmText.trim() !== 'RESTORE'
                            }
                            onClick={() => void handleConfirmRestore(b.id)}
                            className="typo-btn typo-label h-9 rounded-lg bg-[#B45309] px-3.5 text-white hover:bg-[#92400E] disabled:opacity-45"
                          >
                            {restoringBackup
                              ? tx('Restoring...', 'جاري الاستعادة...')
                              : tx('Confirm Restore', 'تأكيد الاستعادة')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreTargetId(null);
                              setRestoreConfirmText('');
                            }}
                            className="typo-btn typo-label h-9 rounded-lg border border-[#DDE4EE] bg-white px-3 text-[#52637A] dark:border-white/12 dark:bg-[#122036] dark:text-[#B8C4D5]"
                          >
                            {tx('Cancel', 'إلغاء')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Owner & Admin Isolated Demo Environment Controls (never rendered in production unless explicitly enabled) */}
      {isOwnerAdmin && demoAllowed && onDemoReset && onToggleDemoMode && (
        <section
          data-testid="demo-environment-controls"
          className="glass-surface rounded-2xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[#101D31] dark:text-[#F4F6FA]">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#F59E0B]/35 bg-[#FEF3C7]/70 text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#78350F]/30 dark:text-[#FCD34D]">
                <Database className="h-4 w-4" />
              </div>
              <div>
                <h2 className="typo-section-title">
                  {tx('Demo Presentation Environment', 'بيئة العرض التجريبي المعزولة')}
                </h2>
                <p className="typo-helper text-[#52637A] dark:text-[#B8C4D5]">
                  {demoMode
                    ? tx(
                        'Active: Isolated DEMO database. Live clinic database is untouched and stored separately.',
                        'نشط: قاعدة بيانات تجريبية معزولة. قاعدة بيانات العيادة الحقيقية منفصلة ومحفوظة بالكامل.'
                      )
                    : tx(
                        'Active: Live Clinic Database. Generate or switch to isolated DEMO data safely without affecting real records.',
                        'نشط: قاعدة بيانات العيادة الحقيقية. يمكنك توليد أو تفعيل البيانات التجريبية المعزولة بأمان دون التأثير على السجلات الحقيقية.'
                      )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!demoMode && onDemoGenerate && (
                <button
                  type="button"
                  data-testid="demo-generate-btn"
                  disabled={demoBusy}
                  onClick={async () => {
                    setDemoBusy(true);
                    setDemoError(null);
                    setDemoMessage(null);
                    try {
                      await onDemoGenerate();
                      setDemoMessage(
                        tx(
                          'Isolated demo dataset verified and enabled.',
                          'تم توليد وتفعيل قاعدة البيانات التجريبية المعزولة بنجاح.'
                        )
                      );
                    } catch (err) {
                      setDemoError(
                        err instanceof Error
                          ? err.message
                          : tx('Unable to generate demo data.', 'تعذر توليد البيانات التجريبية.')
                      );
                    } finally {
                      setDemoBusy(false);
                    }
                  }}
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#168C83]/35 bg-[#168C83] px-3 font-semibold text-white hover:bg-[#176B67] disabled:opacity-50"
                >
                  <Database className="h-3.5 w-3.5" />
                  <span>{tx('Generate & Enable Demo Data', 'توليد وتفعيل البيانات التجريبية')}</span>
                </button>
              )}

              {demoMode && (
                <button
                  type="button"
                  data-testid="demo-reset-toggle-btn"
                  disabled={demoBusy}
                  onClick={() => {
                    setDemoResetOpen((open) => !open);
                    setDemoResetPhrase('');
                    setDemoError(null);
                  }}
                  className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#FEF3C7]/70 px-3 font-semibold text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-50 dark:bg-[#78350F]/30 dark:text-[#FCD34D]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{tx('Reset & Reseed Demo Data', 'إعادة ضبط البيانات التجريبية')}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="demo-mode-switch-btn"
                disabled={demoBusy}
                onClick={async () => {
                  setDemoBusy(true);
                  setDemoError(null);
                  setDemoMessage(null);
                  try {
                    await onToggleDemoMode(!demoMode);
                  } catch (err) {
                    setDemoError(
                      err instanceof Error
                        ? err.message
                        : tx('Unable to switch environment mode.', 'تعذر تبديل وضع البيئة.')
                    );
                  } finally {
                    setDemoBusy(false);
                  }
                }}
                className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DDE4EE] bg-white px-3 font-semibold text-[#101D31] hover:border-[#294F7F] disabled:opacity-50 dark:border-white/15 dark:bg-[#122036] dark:text-[#F4F6FA]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${demoBusy ? 'animate-spin' : ''}`} />
                <span>
                  {demoMode
                    ? tx('Switch to Live Clinic Data', 'العودة إلى بيانات العيادة الحقيقية')
                    : tx('Enable Isolated Demo Mode', 'تفعيل الوضع التجريبي المعزول')}
                </span>
              </button>
            </div>
          </div>

          {demoMode && demoCounts && (
            <div
              data-testid="demo-counts-summary"
              className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[#DDE4EE] bg-[#F8F7F4]/90 px-3.5 py-2.5 typo-helper font-mono-data text-[#52637A] dark:border-white/10 dark:bg-[#0E1B2F]/80 dark:text-[#B8C4D5]"
            >
              <span>
                {demoCounts.patients} {tx('patients', 'مريض')}
              </span>
              <span>·</span>
              <span>
                {demoCounts.appointments} {tx('appointments', 'موعد')}
              </span>
              <span>·</span>
              <span>
                {demoCounts.sessions} {tx('sessions', 'جلسة')}
              </span>
              <span>·</span>
              <span>
                {demoCounts.invoices} {tx('invoices', 'فاتورة')}
              </span>
              <span>·</span>
              <span>
                {demoCounts.transactions} {tx('payments/refunds', 'معاملة مالية')}
              </span>
              <span>·</span>
              <span>
                {demoCounts.custodyAccounts} {tx('custody drawers', 'عهدة نقدية')}
              </span>
            </div>
          )}

          {demoMessage && (
            <div className="rounded-lg border border-[#168C83]/30 bg-[#E9F5F2] px-3 py-2 typo-helper text-[#176B67] dark:bg-[#168C83]/15 dark:text-[#75C5B4]">
              {demoMessage}
            </div>
          )}

          {demoError && (
            <div className="rounded-lg border border-[#F87171]/40 bg-[#FEF2F2] px-3 py-2 typo-helper text-[#991B1B] dark:bg-[#3B1C1D] dark:text-[#FCA5A5]">
              {demoError}
            </div>
          )}

          {demoResetOpen && demoMode && (
            <div className="rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] p-3 space-y-2.5 dark:border-[#F59E0B]/30 dark:bg-[#2A2010]">
              <p className="typo-helper text-[#92400E] dark:text-[#FCD34D]">
                {tx(
                  'Admin confirmation required: Resets ONLY the isolated DEMO database back to its clean 25-patient presentation snapshot. Live clinic records are never touched. Type RESET DEMO to proceed.',
                  'يلزم تأكيد الإدارة: يعيد ضبط قاعدة البيانات التجريبية المعزولة فقط دون المساس ببيانات العيادة الحقيقية. اكتب RESET DEMO للمتابعة.'
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={demoResetPhrase}
                  onChange={(e) => setDemoResetPhrase(e.target.value)}
                  placeholder="RESET DEMO"
                  aria-label={tx('Type RESET DEMO to confirm', 'اكتب RESET DEMO للتأكيد')}
                  className="typo-control h-9 w-48 rounded-lg border border-[#DDE4EE] bg-white px-2.5 font-mono-data text-[#101D31] dark:border-white/15 dark:bg-[#0E1B2F] dark:text-[#F4F6FA]"
                />
                <button
                  type="button"
                  disabled={demoBusy || demoResetPhrase.trim() !== 'RESET DEMO'}
                  onClick={async () => {
                    setDemoBusy(true);
                    setDemoError(null);
                    setDemoMessage(null);
                    try {
                      await onDemoReset(demoResetPhrase.trim());
                      setDemoResetOpen(false);
                      setDemoResetPhrase('');
                      setDemoMessage(
                        tx(
                          'Demo database cleanly reset and reseeded (25 patients, 52 appointments, 35 sessions).',
                          'تمت إعادة ضبط قاعدة البيانات التجريبية بنجاح (25 مريضاً و52 موعداً و35 جلسة).'
                        )
                      );
                    } catch (err) {
                      setDemoError(
                        err instanceof Error
                          ? err.message
                          : tx('Demo reset failed.', 'فشلت إعادة ضبط البيانات التجريبية.')
                      );
                    } finally {
                      setDemoBusy(false);
                    }
                  }}
                  className="typo-btn typo-label h-9 rounded-lg bg-[#B45309] px-3.5 text-white hover:bg-[#92400E] disabled:opacity-45"
                >
                  {demoBusy
                    ? tx('Resetting...', 'جاري إعادة الضبط...')
                    : tx('Confirm Demo Reset', 'تأكيد إعادة الضبط')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDemoResetOpen(false);
                    setDemoResetPhrase('');
                  }}
                  className="typo-btn typo-label h-9 rounded-lg border border-[#DDE4EE] bg-white px-3 text-[#52637A] dark:border-white/12 dark:bg-[#122036] dark:text-[#B8C4D5]"
                >
                  {tx('Cancel', 'إلغاء')}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Security, SQLite WAL Persistence & Owner Monitoring */}
      <section className="glass-surface rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[#101D31] dark:text-[#F4F6FA]">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#168C83]/30 bg-[#E9F5F2] text-[#176B67] dark:border-[#168C83]/35 dark:bg-[#168C83]/20 dark:text-[#75C5B4]">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <h2 className="typo-section-title">
              {tx(
                'Production Persistence, Security & Diagnostics',
                'حفظ البيانات الإنتاجي والأمان والتشخيص'
              )}
            </h2>
          </div>

          {isOwnerAdmin && onOpenTechnicalMonitoring && (
            <button
              type="button"
              onClick={onOpenTechnicalMonitoring}
              className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#101D31] px-3.5 text-white shadow-xs transition-colors hover:bg-[#1B2F4D] dark:bg-[#294F7F] dark:hover:bg-[#35629B]"
            >
              <Terminal className="h-4 w-4" />
              <span>
                {tx(
                  'Open Technical Monitoring Center',
                  'فتح مركز المراقبة التقنية'
                )}
              </span>
            </button>
          )}
        </div>

        <ul className="typo-helper space-y-1.5 text-[#52637A] dark:text-[#B8C4D5]">
          <li>
            <strong className="font-medium text-[#176B67] dark:text-[#75C5B4]">
              {tx('Server Persistence:', 'حفظ الخادم الدائم:')}
            </strong>{' '}
            {tx(
              'Authoritative SQLite WAL relational persistence with salted scrypt authentication, HTTP-only sessions, server RBAC, and atomic payment/refund/custody transactions.',
              'قاعدة بيانات SQLite WAL دائمة مع مصادقة scrypt محمية، جلسات HTTP-only، صلاحيات خادم صارمة، ومعاملات مالية ذرية.'
            )}
          </li>
          <li>
            <strong className="font-medium text-[#176B67] dark:text-[#75C5B4]">
              {tx('Local Offline Vault:', 'الخزنة المحلية دون إنترنت:')}
            </strong>{' '}
            {tx(
              'Fail-closed Web Crypto AES-256-GCM encryption across PHI & financial IndexedDB stores with deterministic integer-cent arithmetic and offline sync outbox.',
              'تشفير إلزامي AES-256-GCM عبر Web Crypto لبيانات المرضى والمالية في IndexedDB مع حسابات مالية دقيقة بالسنت وصندوق مزامنة.'
            )}
          </li>
        </ul>
      </section>
    </div>
  );
}
