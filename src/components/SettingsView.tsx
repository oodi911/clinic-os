import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  CreditCard,
  Lock,
  Percent,
  Plus,
  Printer,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  BodyModelId,
  ClinicSettings,
  ConnectivityStatus,
  DensityMode,
  DiscountPolicy,
  LanguageDirection,
  PaymentMethodConfig,
  PaymentPermissionState,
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

interface SettingsViewProps {
  currentRole: UserRole;
  clinicSettings: ClinicSettings;
  paymentMethods: PaymentMethodConfig[];
  /** Real staff accounts used for explicit admin collection grants. */
  staffUsers?: Array<{ id: string; displayName: string; username: string; role: UserRole }>;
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
}

export function SettingsView({
  currentRole,
  clinicSettings,
  paymentMethods,
  staffUsers = [],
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
}: SettingsViewProps) {
  const { locale, tx } = useI18n();
  const isOwnerAdmin = canAccessAdminSettings(currentRole);
  const isSuperAdmin = canManageSuperAdminBillingSettings(currentRole);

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

  const [paymentPermissions, setPaymentPermissions] = useState<PaymentPermissionState>(
    clinicSettings.paymentPermissions ?? { adminPaymentCollectorUserIds: [] }
  );
  const [savingCollector, setSavingCollector] = useState<string | null>(null);
  const [collectorNotice, setCollectorNotice] = useState<string | null>(null);
  const [collectorError, setCollectorError] = useState<string | null>(null);

  useEffect(() => {
    if (clinicSettings.discountPolicy) {
      setDiscountPolicy(clinicSettings.discountPolicy);
    }
    if (clinicSettings.printerConfig) {
      setPrinterConfig(clinicSettings.printerConfig);
    }
    setPaymentPermissions(
      clinicSettings.paymentPermissions ?? { adminPaymentCollectorUserIds: [] }
    );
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

  const handleToggleAdminCollector = async (userId: string, enabled: boolean) => {
    if (!isSuperAdmin || savingCollector) return;
    setSavingCollector(userId);
    setCollectorError(null);
    setCollectorNotice(null);
    const nextIds = enabled
      ? Array.from(
          new Set([...paymentPermissions.adminPaymentCollectorUserIds, userId])
        )
      : paymentPermissions.adminPaymentCollectorUserIds.filter((id) => id !== userId);
    try {
      await onUpdateSettings({
        paymentPermissions: { adminPaymentCollectorUserIds: nextIds },
      });
      setCollectorNotice(
        enabled
          ? tx(
              'Collection permission granted. Server-side checks remain authoritative.',
              'تم منح صلاحية التحصيل. تظل تحققات الخادم هي المرجع المعتمد.'
            )
          : tx(
              'Collection permission revoked. Future server requests are denied immediately.',
              'تم سحب صلاحية التحصيل. تُرفض طلبات الخادم المستقبلية فوراً.'
            )
      );
    } catch (err) {
      setCollectorError(
        err instanceof Error
          ? err.message
          : tx('Unable to update collection permission.', 'تعذر تحديث صلاحية التحصيل.')
      );
    } finally {
      setSavingCollector(null);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      {/* User Workspace Preferences */}
      <section className="rounded-xl border border-line bg-white p-6 space-y-6 dark:border-line dark:bg-surface">
        <div>
          <h2 className="typo-section-title text-ink dark:text-ink">
            {tx('Clinic OS Workspace Preferences', 'تفضيلات مساحة عمل Clinic OS')}
          </h2>
          <p className="typo-body mt-1 text-ink-muted dark:text-ink-muted">
            {tx(
              'Configure surface contrast, table density, and English / Arabic RTL orientation.',
              'ضبط تباين العرض، كثافة الجداول، واتجاه الواجهة بين الإنجليزية والعربية (RTL).'
            )}
          </p>
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-line">
          <div>
            <h3 className="typo-body font-medium text-ink dark:text-ink">
              {tx('Clinical Surface Theme', 'مظهر السطح السريري')}
            </h3>
            <p className="typo-helper text-ink-muted dark:text-ink-muted">
              {tx(
                'Cloud White limestone daylight or Obsidian Green low-glare mode',
                'الوضع النهاري الفاتح أو الوضع الليلي الأخضر منخفض التوهج'
              )}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-line bg-canvas p-1 dark:border-line dark:bg-canvas">
            <button
              type="button"
              onClick={() => onChangeDarkMode(false)}
              className={`typo-btn typo-label rounded-md px-3.5 py-1.5 transition-colors ${
                !darkMode
                  ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                  : 'text-ink-muted dark:text-ink-muted'
              }`}
            >
              {tx('Light Mode', 'الوضع النهاري')}
            </button>
            <button
              type="button"
              onClick={() => onChangeDarkMode(true)}
              className={`typo-btn typo-label rounded-md px-3.5 py-1.5 transition-colors ${
                darkMode
                  ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                  : 'text-ink-muted dark:text-ink-muted'
              }`}
            >
              {tx('Dark Mode', 'الوضع الليلي')}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-line">
          <div>
            <h3 className="typo-body font-medium text-ink dark:text-ink">
              {tx('Operational Grid Density', 'كثافة الجداول التشغيلية')}
            </h3>
            <p className="typo-helper text-ink-muted dark:text-ink-muted">
              {tx(
                'Standard (40px) for reception or Compact (32px) for high-volume schedule scanning',
                'قياسي (40px) للاستقبال أو مكثف (32px) لاستعراض جداول المواعيد المزدحمة'
              )}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-line bg-canvas p-1 dark:border-line dark:bg-canvas">
            <button
              type="button"
              onClick={() => onChangeDensity('standard')}
              className={`typo-btn typo-label rounded-md px-3.5 py-1.5 transition-colors ${
                density === 'standard'
                  ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                  : 'text-ink-muted dark:text-ink-muted'
              }`}
            >
              {tx('Standard', 'قياسي')}
            </button>
            <button
              type="button"
              onClick={() => onChangeDensity('compact')}
              className={`typo-btn typo-label rounded-md px-3.5 py-1.5 transition-colors ${
                density === 'compact'
                  ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                  : 'text-ink-muted dark:text-ink-muted'
              }`}
            >
              {tx('Compact', 'مكثف')}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-line">
          <div>
            <h3 className="typo-body font-medium text-ink dark:text-ink">
              {tx(
                'Interface Language & RTL Alignment',
                'لغة الواجهة واتجاه التخطيط (RTL)'
              )}
            </h3>
            <p className="typo-helper text-ink-muted dark:text-ink-muted">
              {tx(
                'Switch between English (LTR) and العربية (IBM Plex Sans Arabic RTL) without losing active state',
                'التبديل الفوري بين الإنجليزية (LTR) والعربية (IBM Plex Sans Arabic RTL) مع الحفاظ على الحالة الحالية'
              )}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-line bg-canvas p-1 dark:border-line dark:bg-canvas">
            <button
              type="button"
              onClick={() => onChangeDirection('ltr')}
              className={`typo-btn typo-label rounded-md px-3.5 py-1.5 transition-colors ${
                direction === 'ltr'
                  ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                  : 'text-ink-muted dark:text-ink-muted'
              }`}
            >
              English (LTR)
            </button>
            <button
              type="button"
              onClick={() => onChangeDirection('rtl')}
              className={`typo-btn typo-label rounded-md px-3.5 py-1.5 transition-colors ${
                direction === 'rtl'
                  ? 'bg-white text-ink shadow-xs dark:bg-surface-elevated dark:text-ink'
                  : 'text-ink-muted dark:text-ink-muted'
              }`}
            >
              العربية (RTL)
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-line">
          <div>
            <h3 className="typo-body font-medium text-ink dark:text-ink">
              {tx(
                'Offline App Shell & Encrypted Storage',
                'وضع العمل دون إنترنت والتخزين المشفر'
              )}
            </h3>
            <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
              className="typo-btn typo-label inline-flex h-9 items-center rounded-lg border border-line bg-white px-3 text-ink hover:bg-canvas dark:border-line dark:bg-canvas dark:text-ink"
            >
              {tx('View Sync Outbox', 'عرض صندوق المزامنة')}
            </button>
          </div>
        </div>
      </section>

      {/* Owner & Operations Admin: Clinical 3D Model */}
      {isOwnerAdmin && (
        <section className="rounded-xl border border-line bg-white p-6 space-y-4 dark:border-line dark:bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Box className="h-5 w-5 text-primary dark:text-accent-text" />
              <div>
                <h2 className="typo-section-title text-ink dark:text-ink">
                  {tx(
                    'Clinic 3D Human Body Model (Admin Configuration)',
                    'نموذج الجسم البشري ثلاثي الأبعاد المعتمد'
                  )}
                </h2>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {tx(
                    'Select the standardized anatomical 3D body preset used across Registration, Patient EMR, and Sessions.',
                    'اختر النموذج التشريحي ثلاثي الأبعاد المعتمد في التسجيل والسجل الطبي وجلسات العلاج.'
                  )}
                </p>
              </div>
            </div>
            <span className="typo-helper font-mono-data text-ink-muted dark:text-ink-muted">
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
                  className={`typo-btn rounded-xl border p-4 text-start transition-colors ${
                    active
                      ? 'border-primary bg-success-bg/70 dark:border-accent-text dark:bg-success-bg'
                      : 'border-line bg-canvas hover:border-primary/60 dark:border-line dark:bg-canvas'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="typo-body font-semibold text-ink dark:text-ink">
                      {locale === 'ar' ? preset.nameAr : preset.nameEn}
                    </span>
                    {active && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-primary dark:text-accent-text" />
                    )}
                  </div>
                  <p className="typo-helper mt-1.5 text-ink-muted dark:text-ink-muted">
                    {locale === 'ar' ? preset.descriptionAr : preset.descriptionEn}
                  </p>
                </button>
              );
            })}
          </div>

          {modelMessage && (
            <p className="typo-label text-accent-text dark:text-accent-text">
              {modelMessage}
            </p>
          )}
        </section>
      )}

      {/* Intake Toggle & Super-Admin Discount Policy */}
      {isOwnerAdmin && (
        <section className="rounded-xl border border-line bg-white p-6 space-y-5 dark:border-line dark:bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4 dark:border-line">
            <div className="flex items-center gap-2">
              <Percent className="h-5 w-5 text-primary dark:text-accent-text" />
              <div>
                <h2 className="typo-section-title text-ink dark:text-ink">
                  {tx(
                    'Patient Intake & Discount Policy',
                    'سياسة تسجيل المرضى والخصومات'
                  )}
                </h2>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
                  {tx(
                    'Control optional lifestyle questions in Step 3 and enforce billing discount caps.',
                    'التحكم في أسئلة نمط الحياة الاختيارية بالخطوة 3 وضبط حدود الخصم في الفواتير.'
                  )}
                </p>
              </div>
            </div>
            <span className="typo-label rounded-lg border border-line bg-canvas px-2.5 py-1 font-mono-data text-accent-text dark:border-line dark:bg-canvas dark:text-accent-text">
              {tx('Active Currency:', 'العملة النشطة:')} {clinicSettings.activeCurrency ?? 'EGP'}
            </span>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="typo-body font-medium text-ink dark:text-ink">
                {tx(
                  'Include Lifestyle Intake Questions in Patient Registration',
                  'تضمين أسئلة نمط الحياة في نموذج تسجيل المريض'
                )}
              </h3>
              <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
                  ? 'bg-primary text-white'
                  : 'border border-line bg-canvas text-ink-muted dark:border-line dark:bg-canvas'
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
            className="rounded-xl border border-line bg-canvas p-4 space-y-4 dark:border-line dark:bg-canvas"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="typo-body font-semibold text-ink dark:text-ink">
                  {tx('Manual Discount Caps (Super Admin Only)', 'حدود الخصم اليدوي (المدير الأعلى فقط)')}
                </span>
              </div>
              {!isSuperAdmin && (
                <span
                  data-testid="discount-policy-locked-badge"
                  className="inline-flex items-center gap-1 rounded-md border border-warning-line bg-warning-bg px-2.5 py-1 typo-label text-warning dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning"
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
              <div className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 typo-helper text-danger">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{policyError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="policy-max-fixed"
                  className="typo-label block text-ink dark:text-ink"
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
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data disabled:opacity-60 dark:border-line dark:bg-surface"
                />
              </div>

              <div>
                <label
                  htmlFor="policy-max-percent"
                  className="typo-label block text-ink dark:text-ink"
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
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data disabled:opacity-60 dark:border-line dark:bg-surface"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5">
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
                  className="h-4 w-4 accent-primary"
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
                  className="h-4 w-4 accent-primary"
                />
                <span>
                  {tx('Require written reason on every discount', 'إلزام كتابة سبب الخصم')}
                </span>
              </label>
            </div>

            {isSuperAdmin && (
              <div className="flex items-center justify-between gap-3">
                <span className="typo-label text-accent-text dark:text-accent-text">
                  {policyNotice ?? ''}
                </span>
                <button
                  type="submit"
                  data-testid="save-discount-policy-btn"
                  disabled={savingPolicy}
                  className="typo-btn typo-label h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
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
        <section className="rounded-xl border border-line bg-white p-6 space-y-4 dark:border-line dark:bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Printer className="h-5 w-5 text-primary dark:text-accent-text" />
              <div>
                <h2 className="typo-section-title text-ink dark:text-ink">
                  {tx(
                    'Xprinter XP-D200N (80mm Thermal POS & Cash Drawer)',
                    'طابعة الإيصالات الحرارية Xprinter XP-D200N (80mm)'
                  )}
                </h2>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
                  className="typo-label block text-ink dark:text-ink"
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
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 dark:border-line dark:bg-canvas"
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
                  className="typo-label block text-ink dark:text-ink"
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
                  className="typo-control mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 font-mono-data dark:border-line dark:bg-canvas"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5">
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
                  className="h-4 w-4 accent-primary"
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
                  className="h-4 w-4 accent-primary"
                />
                <span>
                  {tx('Auto-Cut Paper Command (GS V 66)', 'أمر القص التلقائي للورق (GS V 66)')}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="typo-label text-accent-text dark:text-accent-text">
                {printerNotice ?? ''}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="test-escpos-btn"
                  disabled={testingPrinter}
                  onClick={() => void handleRunTestEscPos()}
                  className="typo-btn typo-label h-9 rounded-lg border border-primary px-3.5 text-primary hover:bg-success-bg dark:border-accent-text dark:text-accent-text"
                >
                  {testingPrinter
                    ? tx('Testing...', 'جارٍ الاختبار...')
                    : tx('Test ESC/POS', 'اختبار ESC/POS')}
                </button>
                <button
                  type="submit"
                  disabled={savingPrinter}
                  className="typo-btn typo-label h-9 rounded-lg bg-primary px-4 text-white hover:bg-primary-hover disabled:opacity-50"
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
              className="rounded-xl border border-line-strong bg-canvas p-4 space-y-2 dark:border-line dark:bg-canvas"
            >
              <div className="flex items-center justify-between">
                <span className="typo-label font-semibold text-accent-text dark:text-accent-text">
                  {tx(
                    'ESC/POS Test Output (Simulated Bridge)',
                    'مخرجات اختبار ESC/POS (جسر محاكى)'
                  )}
                </span>
                <span className="typo-helper font-mono-data text-ink-muted">
                  {printerTestPreview.timestamp}
                </span>
              </div>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-lg border border-line bg-white p-2.5 text-[11px] font-mono-data dark:border-line dark:bg-surface"
              >
                {printerTestPreview.textPreview}
              </pre>
              <p dir="ltr" className="truncate font-mono-data text-[11px] text-ink-muted">
                HEX: {printerTestPreview.hexPreview}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Super Admin Only: Payment Methods CRUD */}
      {isOwnerAdmin && (
        <section className="rounded-xl border border-line bg-white p-6 space-y-5 dark:border-line dark:bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-primary dark:text-accent-text" />
              <div>
                <h2 className="typo-section-title text-ink dark:text-ink">
                  {tx(
                    'Payment Methods Administration (Super Admin Only)',
                    'إدارة طرق الدفع (المدير الأعلى فقط)'
                  )}
                </h2>
                <p className="typo-helper text-ink-muted dark:text-ink-muted">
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
                className="inline-flex items-center gap-1 rounded-md border border-warning-line bg-warning-bg px-2.5 py-1 typo-label text-warning dark:border-warning-line/40 dark:bg-warning-bg dark:text-warning"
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

          <div className="overflow-x-auto rounded-lg border border-line dark:border-line">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="typo-label border-b border-line bg-canvas text-ink-muted dark:border-line dark:bg-canvas dark:text-ink-muted">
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
              <tbody className="divide-y divide-line dark:divide-line">
                {paymentMethods.map((pm) => (
                  <tr key={pm.id} className="typo-body">
                    <td className="py-2.5 px-3 font-mono-data font-semibold">{pm.code}</td>
                    <td className="py-2.5 px-3">{pm.nameEn}</td>
                    <td className="py-2.5 px-3">{pm.nameAr}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`typo-label rounded px-2 py-0.5 border ${
                          pm.isCash
                            ? 'bg-success-bg border-line-strong text-accent-text dark:bg-success-bg dark:text-accent-text'
                            : 'bg-canvas border-line-strong text-ink-muted dark:bg-canvas dark:text-ink-muted'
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
                            ? 'text-accent-text dark:text-accent-text'
                            : 'text-ink-muted'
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
                              className="typo-btn typo-label rounded border border-line px-2 py-1 hover:border-primary dark:border-line"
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
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-danger-line/60 text-danger hover:bg-danger-bg"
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
              className="rounded-xl border border-line bg-canvas p-4 space-y-3 dark:border-line dark:bg-canvas"
            >
              <h3 className="typo-label flex items-center gap-1.5 font-semibold text-ink dark:text-ink">
                <Plus className="h-3.5 w-3.5 text-primary" />
                <span>{tx('Add Custom Payment Method', 'إضافة طريقة دفع مخصصة')}</span>
              </h3>

              {pmError && (
                <p className="typo-helper text-danger dark:text-danger">{pmError}</p>
              )}
              {pmNotice && (
                <p className="typo-helper text-accent-text dark:text-accent-text">{pmNotice}</p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  data-testid="pm-code-input"
                  value={pmCode}
                  onChange={(e) => setPmCode(e.target.value)}
                  placeholder={tx('Code (e.g. VodafoneCash)', 'الكود')}
                  className="typo-control h-9 rounded-lg border border-line bg-white px-2.5 font-mono-data dark:border-line dark:bg-surface"
                />
                <input
                  type="text"
                  data-testid="pm-name-en-input"
                  value={pmNameEn}
                  onChange={(e) => setPmNameEn(e.target.value)}
                  placeholder={tx('English Name (e.g. Vodafone Cash)', 'الاسم بالإنجليزية')}
                  className="typo-control h-9 rounded-lg border border-line bg-white px-2.5 dark:border-line dark:bg-surface"
                />
                <input
                  type="text"
                  data-testid="pm-name-ar-input"
                  value={pmNameAr}
                  onChange={(e) => setPmNameAr(e.target.value)}
                  placeholder={tx('Arabic Name (فودافون كاش)', 'الاسم بالعربية')}
                  className="typo-control h-9 rounded-lg border border-line bg-white px-2.5 dark:border-line dark:bg-surface"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 typo-label cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pmIsCash}
                      onChange={(e) => setPmIsCash(e.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                    <span>{tx('Cash Drawer?', 'عهدة نقدية؟')}</span>
                  </label>
                  <button
                    type="submit"
                    data-testid="add-payment-method-btn"
                    disabled={savingPm}
                    className="typo-btn typo-label h-9 rounded-lg bg-primary px-3.5 text-white hover:bg-primary-hover disabled:opacity-50"
                  >
                    {tx('Add Method', 'إضافة')}
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Owner-only granular collection-right delegation (existing server-enforced field) */}
      {isSuperAdmin && (
        <section className="rounded-xl border border-line bg-white p-6 space-y-5 dark:border-line dark:bg-surface">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary dark:text-accent-text" />
            <div>
              <h2 className="typo-section-title text-ink dark:text-ink">
                {tx(
                  'Collection Permission Delegation',
                  'تفويض صلاحية التحصيل'
                )}
              </h2>
              <p className="typo-helper text-ink-muted dark:text-ink-muted">
                {tx(
                  'Grant or revoke the existing Admin collection permission. The server rechecks every payment request.',
                  'امنح أو اسحب صلاحية التحصيل الحالية لمدير التشغيل. يعيد الخادم التحقق من كل طلب دفع.'
                )}
              </p>
            </div>
          </div>

          {collectorError ? (
            <p role="alert" className="typo-helper text-danger dark:text-danger">
              {collectorError}
            </p>
          ) : null}
          {collectorNotice ? (
            <p className="typo-helper text-accent-text dark:text-accent-text">
              {collectorNotice}
            </p>
          ) : null}

          <div className="divide-y divide-line rounded-lg border border-line dark:border-line">
            {staffUsers.filter((u) => u.role === 'admin').length === 0 ? (
              <div className="p-3 typo-helper text-ink-muted dark:text-ink-muted">
                {tx(
                  'No admin accounts exist yet. Create an Admin in Staff & Roles first.',
                  'لا توجد حسابات لمدير التشغيل بعد. أنشئ حساب مدير تشغيل أولاً من شاشة الموظفين والصلاحيات.'
                )}
              </div>
            ) : (
              staffUsers
                .filter((u) => u.role === 'admin')
                .map((candidate) => {
                  const granted = paymentPermissions.adminPaymentCollectorUserIds.includes(
                    candidate.id
                  );
                  return (
                    <label
                      key={candidate.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3"
                    >
                      <span className="min-w-0">
                        <span className="typo-label block font-medium text-ink dark:text-ink">
                          {candidate.displayName}
                        </span>
                        <span className="font-mono-data typo-helper text-ink-muted dark:text-ink-muted">
                          {candidate.username} · {candidate.id}
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={granted}
                        disabled={savingCollector !== null}
                        onChange={(event) =>
                          void handleToggleAdminCollector(candidate.id, event.target.checked)
                        }
                        aria-label={tx(
                          `Allow ${candidate.displayName} to collect payments`,
                          `السماح لـ ${candidate.displayName} بتحصيل المدفوعات`
                        )}
                        className="h-4 w-4 accent-primary"
                      />
                    </label>
                  );
                })
            )}
          </div>
          <p className="typo-helper text-ink-muted dark:text-ink-muted">
            {tx(
              'This is the only delegation field in the approved schema. User roles, HR/IT delegation, clearance, and session revocation require separate schema approval.',
              'هذا هو حقل التفويض الوحيد في المخطط المعتمد. أدوار المستخدمين وتفويض الموارد البشرية وتقنية المعلومات وإجراءات الموافقة وإبطال الجلسات تتطلب موافقة منفصلة على المخطط.'
            )}
          </p>
        </section>
      )}

      {/* Security, SQLite WAL Persistence & Owner Monitoring */}
      <section className="rounded-xl border border-line bg-white p-6 space-y-4 dark:border-line dark:bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-ink dark:text-ink">
            <ShieldCheck className="h-4 w-4 text-primary dark:text-accent-text" />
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
              className="typo-btn typo-label inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-white hover:bg-primary-hover"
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

        <ul className="typo-helper space-y-1.5 text-ink-muted dark:text-ink-muted">
          <li>
            <strong className="font-medium text-accent-text dark:text-accent-text">
              {tx('Server Persistence:', 'حفظ الخادم الدائم:')}
            </strong>{' '}
            {tx(
              'Authoritative SQLite WAL relational persistence with salted scrypt authentication, HTTP-only sessions, server RBAC, and atomic payment/refund/custody transactions.',
              'قاعدة بيانات SQLite WAL دائمة مع مصادقة scrypt محمية، جلسات HTTP-only، صلاحيات خادم صارمة، ومعاملات مالية ذرية.'
            )}
          </li>
          <li>
            <strong className="font-medium text-accent-text dark:text-accent-text">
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
