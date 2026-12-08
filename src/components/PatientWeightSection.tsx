import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  History,
  Plus,
  Scale,
  X,
} from 'lucide-react';
import type { WeightMeasurement } from '../types/clinic';
import {
  buildWeightChartPoints,
  computePatientWeightSummary,
  formatWeightDelta,
  validateWeightInput,
} from '../utils/weightTracking';
import { TODAY_DATE } from '../data/clinicSeed';
import { Button } from './ui';
import { useI18n } from '../i18n/I18nContext';

interface PatientWeightSectionProps {
  patientId: string;
  measurements: WeightMeasurement[];
  canWrite: boolean;
  onRecordWeight: (input: {
    patientId: string;
    weightKg: number;
    recordedDate: string;
    notes?: string;
  }) => Promise<void>;
  onCorrectWeight: (input: {
    patientId: string;
    weightId: string;
    weightKg: number;
    recordedDate: string;
    reason: string;
    notes?: string;
  }) => Promise<void>;
}

export function PatientWeightSection({
  patientId,
  measurements,
  canWrite,
  onRecordWeight,
  onCorrectWeight,
}: PatientWeightSectionProps) {
  const { tx } = useI18n();
  const [showAddForm, setShowAddForm] = useState(false);
  const [weightKgInput, setWeightKgInput] = useState('');
  const [recordedDateInput, setRecordedDateInput] = useState(TODAY_DATE);
  const [notesInput, setNotesInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Audited correction state
  const [correctingEntry, setCorrectingEntry] =
    useState<WeightMeasurement | null>(null);
  const [corrWeightInput, setCorrWeightInput] = useState('');
  const [corrDateInput, setCorrDateInput] = useState('');
  const [corrReasonInput, setCorrReasonInput] = useState('');
  const [corrNotesInput, setCorrNotesInput] = useState('');
  const [showSuperseded, setShowSuperseded] = useState(false);

  const summary = useMemo(
    () => computePatientWeightSummary(measurements, patientId),
    [measurements, patientId]
  );

  const supersededHistory = useMemo(
    () => summary.allEntries.filter((e) => e.isSuperseded),
    [summary.allEntries]
  );

  const chartData = useMemo(
    () => buildWeightChartPoints(summary.chronological, 340, 96, 14),
    [summary.chronological]
  );

  const chartPoints = chartData.points;

  const chartPath = useMemo(() => {
    if (chartPoints.length < 2) return '';
    return chartPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
      .join(' ');
  }, [chartPoints]);

  const handleRecordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const check = validateWeightInput(Number(weightKgInput), recordedDateInput);
    if (!check.valid || check.normalizedKg === undefined) {
      setErrorMsg(
        check.error ?? tx('Please enter a valid weight and date.', 'يرجى إدخال وزن وتاريخ صحيحين.')
      );
      return;
    }
    setSubmitting(true);
    try {
      await onRecordWeight({
        patientId,
        weightKg: check.normalizedKg,
        recordedDate: recordedDateInput.trim(),
        notes: notesInput.trim() || undefined,
      });
      setWeightKgInput('');
      setNotesInput('');
      setShowAddForm(false);
      setSuccessMsg(
        tx('Weight measurement recorded.', 'تم تسجيل قياس الوزن بنجاح.')
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tx('Could not record weight measurement.', 'تعذر حفظ قياس الوزن.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openCorrection = (entry: WeightMeasurement) => {
    setCorrectingEntry(entry);
    setCorrWeightInput(String(entry.weightKg));
    setCorrDateInput(entry.recordedDate);
    setCorrReasonInput('');
    setCorrNotesInput(entry.notes ?? '');
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctingEntry) return;
    setErrorMsg('');
    setSuccessMsg('');

    const trimmedReason = corrReasonInput.trim();
    if (trimmedReason.length < 3) {
      setErrorMsg(
        tx(
          'A correction reason (at least 3 characters) is required for audit trail integrity.',
          'يجب إدخال سبب التصحيح (3 أحرف على الأقل) لحفظ سجل التدقيق.'
        )
      );
      return;
    }

    const check = validateWeightInput(Number(corrWeightInput), corrDateInput);
    if (!check.valid || check.normalizedKg === undefined) {
      setErrorMsg(
        check.error ?? tx('Please enter a valid weight and date.', 'يرجى إدخال وزن وتاريخ صحيحين.')
      );
      return;
    }

    setSubmitting(true);
    try {
      await onCorrectWeight({
        patientId,
        weightId: correctingEntry.id,
        weightKg: check.normalizedKg,
        recordedDate: corrDateInput.trim(),
        reason: trimmedReason,
        notes: corrNotesInput.trim() || undefined,
      });
      setCorrectingEntry(null);
      setSuccessMsg(
        tx(
          'Weight correction recorded with audit trail (previous entry preserved as superseded).',
          'تم تسجيل التصحيح مع حفظ القيد السابق في سجل التدقيق.'
        )
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tx('Could not record weight correction.', 'تعذر حفظ تصحيح الوزن.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const historyList = showSuperseded
    ? summary.allEntries
    : summary.activeHistory;

  return (
    <section
      data-testid="patient-weight-section"
      aria-label={tx('Patient Weight Tracking', 'متابعة وزن المريض')}
      className="rounded-xl border border-line bg-white p-5 space-y-4 shadow-xs dark:bg-surface"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div>
          <h3 className="typo-section-title flex items-center gap-2 text-ink">
            <Scale className="h-4 w-4 text-primary" />
            {tx('Weight Tracking & History', 'متابعة الوزن والسجل الزمني')}
          </h3>
          <p className="typo-helper text-ink-muted">
            {tx(
              'Factual weight measurements in kilograms (kg). Historical entries are never silently overwritten.',
              'قياسات الوزن بالكيلوجرام (كجم). يتم حفظ السجل التاريخي دون حذف أو استبدال صامت.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {supersededHistory.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSuperseded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
            >
              <History className="h-3.5 w-3.5" />
              {showSuperseded
                ? tx('Hide Superseded', 'إخفاء القيود المصححة')
                : tx(
                    `Audit Trail (${supersededHistory.length})`,
                    `سجل التصحيحات (${supersededHistory.length})`
                  )}
            </button>
          )}
          {canWrite && (
            <Button
              size="sm"
              type="button"
              data-testid="open-record-weight-button"
              onClick={() => {
                setShowAddForm((v) => !v);
                setCorrectingEntry(null);
                setErrorMsg('');
                setSuccessMsg('');
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              {tx('Record Weight', 'تسجيل وزن')}
            </Button>
          )}
        </div>
      </div>

      {/* Feedback */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-bg px-3 py-2 text-xs font-medium text-danger"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-success-line bg-success-bg px-3 py-2 text-xs font-medium text-success"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Inline Record New Weight Form */}
      {showAddForm && canWrite && (
        <form
          onSubmit={handleRecordSubmit}
          data-testid="record-weight-form"
          className="rounded-xl border border-primary/30 bg-canvas/70 p-3.5 space-y-3 dark:bg-surface-elevated/40"
        >
          <div className="flex items-center justify-between">
            <span className="typo-label font-semibold text-ink">
              {tx('Record New Weight Measurement', 'تسجيل قياس وزن جديد')}
            </span>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded p-1 text-ink-muted hover:text-ink"
              aria-label={tx('Close form', 'إغلاق النموذج')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="weight-kg-input"
                className="typo-helper mb-1 block text-ink-muted"
              >
                {tx('Weight (kg)', 'الوزن (كجم)')} *
              </label>
              <input
                id="weight-kg-input"
                type="number"
                step="0.1"
                min="2"
                max="400"
                required
                value={weightKgInput}
                onChange={(e) => setWeightKgInput(e.target.value)}
                placeholder="e.g., 74.5"
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm font-mono-data text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
            <div>
              <label
                htmlFor="weight-date-input"
                className="typo-helper mb-1 block text-ink-muted"
              >
                {tx('Measurement Date', 'تاريخ القياس')} *
              </label>
              <input
                id="weight-date-input"
                type="date"
                required
                value={recordedDateInput}
                onChange={(e) => setRecordedDateInput(e.target.value)}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm font-mono-data text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
            <div>
              <label
                htmlFor="weight-notes-input"
                className="typo-helper mb-1 block text-ink-muted"
              >
                {tx('Notes (optional)', 'ملاحظات (اختياري)')}
              </label>
              <input
                id="weight-notes-input"
                type="text"
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
                placeholder={tx('e.g., Morning clinic scale', 'مثال: ميزان العيادة')}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-primary focus:outline-none dark:bg-surface"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setShowAddForm(false)}
            >
              {tx('Cancel', 'إلغاء')}
            </Button>
            <Button
              type="submit"
              size="sm"
              data-testid="submit-weight-button"
              disabled={submitting}
            >
              {submitting ? tx('Saving…', 'جاري الحفظ…') : tx('Save Measurement', 'حفظ القياس')}
            </Button>
          </div>
        </form>
      )}

      {/* Audited Correction Form */}
      {correctingEntry && canWrite && (
        <form
          onSubmit={handleCorrectionSubmit}
          data-testid="correct-weight-form"
          className="rounded-xl border border-warning-line bg-warning-bg/40 p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="typo-label font-semibold text-ink">
              {tx(
                `Audited Correction for ${correctingEntry.weightKg.toFixed(1)} kg (${correctingEntry.recordedDate})`,
                `تصحيح موثق للقياس ${correctingEntry.weightKg.toFixed(1)} كجم (${correctingEntry.recordedDate})`
              )}
            </span>
            <button
              type="button"
              onClick={() => setCorrectingEntry(null)}
              className="rounded p-1 text-ink-muted hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="typo-helper mb-1 block text-ink-muted">
                {tx('Corrected Weight (kg)', 'الوزن المصحح (كجم)')} *
              </label>
              <input
                type="number"
                step="0.1"
                min="2"
                max="400"
                required
                data-testid="correct-weight-kg-input"
                value={corrWeightInput}
                onChange={(e) => setCorrWeightInput(e.target.value)}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm font-mono-data text-ink dark:bg-surface"
              />
            </div>
            <div>
              <label className="typo-helper mb-1 block text-ink-muted">
                {tx('Date', 'التاريخ')} *
              </label>
              <input
                type="date"
                required
                value={corrDateInput}
                onChange={(e) => setCorrDateInput(e.target.value)}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm font-mono-data text-ink dark:bg-surface"
              />
            </div>
            <div>
              <label className="typo-helper mb-1 block text-ink-muted">
                {tx('Correction Reason (required)', 'سبب التصحيح (إلزامي)')} *
              </label>
              <input
                type="text"
                required
                data-testid="correct-weight-reason-input"
                value={corrReasonInput}
                onChange={(e) => setCorrReasonInput(e.target.value)}
                placeholder={tx('e.g., Scale calibration typo', 'مثال: خطأ إدخال رقمي')}
                className="h-9 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink dark:bg-surface"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setCorrectingEntry(null)}
            >
              {tx('Cancel', 'إلغاء')}
            </Button>
            <Button
              type="submit"
              size="sm"
              data-testid="submit-weight-correction-button"
              disabled={submitting}
            >
              {tx('Record Audited Correction', 'تسجيل التصحيح الموثق')}
            </Button>
          </div>
        </form>
      )}

      {/* Main Content: Empty State OR Summary + Chart + History */}
      {!summary.latest ? (
        <div
          data-testid="weight-empty-state"
          className="rounded-xl border border-dashed border-line px-4 py-6 text-center"
        >
          <p className="typo-label font-medium text-ink">
            {tx('No weight measurements recorded yet', 'لم يتم تسجيل قياسات للوزن بعد')}
          </p>
          <p className="typo-helper mt-1 text-ink-muted">
            {tx(
              'Record the patient’s current weight in kg to start a chronological measurement history.',
              'سجل الوزن الحالي للمريض بالكيلوجرام لبدء السجل الزمني.'
            )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Latest Weight + Delta + Trend SVG */}
          <div className="space-y-3 lg:col-span-5">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-line bg-canvas/60 p-3 dark:bg-surface-elevated/30">
                <p className="typo-helper text-ink-muted">
                  {tx('Latest Weight', 'أحدث وزن')}
                </p>
                <p
                  data-testid="latest-weight-value"
                  className="mt-1 text-2xl font-bold font-mono-data text-ink"
                >
                  {summary.latest.weightKg.toFixed(1)}{' '}
                  <span className="text-xs font-medium text-ink-muted">kg</span>
                </p>
                <p className="typo-helper mt-0.5 font-mono-data text-ink-muted">
                  {summary.latest.recordedDate}
                </p>
              </div>

              <div className="rounded-xl border border-line bg-canvas/60 p-3 dark:bg-surface-elevated/30">
                <p className="typo-helper text-ink-muted">
                  {tx('Change vs Previous', 'الفرق عن القياس السابق')}
                </p>
                <p
                  data-testid="weight-delta-value"
                  className="mt-1 text-lg font-bold font-mono-data text-ink"
                >
                  {summary.differenceKg !== null
                    ? formatWeightDelta(summary.differenceKg)
                    : '—'}
                </p>
                <p className="typo-helper mt-0.5 font-mono-data text-ink-muted">
                  {summary.previous
                    ? `${tx('Prev:', 'السابق:')} ${summary.previous.weightKg.toFixed(1)} kg (${summary.previous.recordedDate})`
                    : tx('First measurement', 'أول قياس مسجل')}
                </p>
              </div>
            </div>

            {/* Inline SVG Trend Chart when >= 2 active measurements exist */}
            {chartPoints.length >= 2 && (
              <div
                data-testid="weight-trend-chart"
                className="rounded-xl border border-line bg-canvas/50 p-3 dark:bg-surface-elevated/20"
              >
                <div className="mb-1.5 flex items-center justify-between text-xs text-ink-muted">
                  <span>{tx('Weight Trend (kg)', 'اتجاه الوزن (كجم)')}</span>
                  <span className="font-mono-data">
                    {summary.chronological.length}{' '}
                    {tx('entries', 'قياسات')}
                  </span>
                </div>
                <svg
                  viewBox="0 0 340 96"
                  className="h-24 w-full overflow-visible"
                  role="img"
                  aria-label={tx('Patient weight trend chart', 'مخطط تطور وزن المريض')}
                >
                  <path
                    d={chartPath}
                    fill="none"
                    stroke="var(--recore-royal, #294F7F)"
                    strokeWidth="2.25"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {chartPoints.map((pt) => (
                    <g key={pt.id}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="3.75"
                        fill="#ffffff"
                        stroke="var(--recore-royal, #294F7F)"
                        strokeWidth="2"
                      >
                        <title>
                          {`${pt.date}: ${pt.weightKg.toFixed(1)} kg`}
                        </title>
                      </circle>
                    </g>
                  ))}
                </svg>
                <div className="mt-1 flex items-center justify-between font-mono-data text-[11px] text-ink-muted">
                  <span>
                    {chartPoints[0].date} ({chartPoints[0].weightKg.toFixed(1)} kg)
                  </span>
                  <span>
                    {chartPoints[chartPoints.length - 1].date} (
                    {chartPoints[chartPoints.length - 1].weightKg.toFixed(1)} kg)
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Right: Chronological Measurement History */}
          <div className="lg:col-span-7">
            <div className="max-h-60 divide-y divide-line overflow-y-auto rounded-xl border border-line">
              {historyList.map((entry) => (
                <div
                  key={entry.id}
                  data-testid={`weight-entry-${entry.id}`}
                  className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm ${
                    entry.isSuperseded ? 'bg-canvas/70 opacity-65' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-mono-data font-semibold text-ink ${
                          entry.isSuperseded ? 'line-through' : ''
                        }`}
                      >
                        {entry.weightKg.toFixed(1)} kg
                      </span>
                      <span className="font-mono-data text-xs text-ink-muted">
                        {entry.recordedDate}
                      </span>
                      {entry.correctedFromId && (
                        <span className="rounded bg-info-bg px-1.5 py-0.5 text-[11px] font-medium text-info">
                          {tx('Corrected', 'مصحح')}
                        </span>
                      )}
                      {entry.isSuperseded && (
                        <span className="rounded bg-warning-bg px-1.5 py-0.5 text-[11px] font-medium text-warning">
                          {tx('Superseded', 'مستبدل')}
                        </span>
                      )}
                    </div>
                    <p className="typo-helper text-ink-muted">
                      {tx('Recorded by', 'بواسطة')} {entry.recordedByName}
                      {entry.notes ? ` · ${entry.notes}` : ''}
                      {entry.correctionReason
                        ? ` · ${tx('Reason:', 'السبب:')} ${entry.correctionReason}`
                        : ''}
                    </p>
                  </div>

                  {canWrite && !entry.isSuperseded && (
                    <button
                      type="button"
                      data-testid={`correct-weight-btn-${entry.id}`}
                      onClick={() => openCorrection(entry)}
                      className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs font-medium text-ink-muted hover:border-primary hover:text-primary"
                    >
                      <Edit3 className="h-3 w-3" />
                      {tx('Correct', 'تصحيح')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
