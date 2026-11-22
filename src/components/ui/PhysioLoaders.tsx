import { useId, type CSSProperties } from 'react';

/**
 * Clinic OS physiotherapy motion system.
 *
 * Presentation-only components: no auth, data, permission, or financial logic.
 * Every indicator uses the same original line-art body language so loading,
 * syncing and waiting states feel clinically calm instead of generic.
 */

export type LoaderLocale = 'en' | 'ar';

export interface LoaderCopy {
  en: string;
  ar: string;
}

export const LOADER_COPY = {
  boot: {
    en: 'Preparing Clinic OS...',
    ar: 'جارٍ تجهيز النظام...',
  },
  session: {
    en: 'Verifying staff session and loading encrypted clinic records...',
    ar: 'جارٍ التحقق من الجلسة وتحميل السجلات الطبية المشفرة...',
  },
  patients: {
    en: 'Loading patient records...',
    ar: 'جارٍ تحميل بيانات المرضى...',
  },
  appointments: {
    en: 'Preparing the appointment schedule...',
    ar: 'جارٍ تجهيز جدول المواعيد...',
  },
  sync: {
    en: 'Synchronizing clinic data...',
    ar: 'جارٍ مزامنة بيانات العيادة...',
  },
} satisfies Record<string, LoaderCopy>;

function compose(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

function resolveCopy(
  copy: LoaderCopy,
  locale: LoaderLocale,
  override?: string
): string {
  return override ?? (locale === 'ar' ? copy.ar : copy.en);
}

const BODY_PATHS = [
  // Head and neck
  'M80 30a13 13 0 1 0 0 26a13 13 0 1 0 0-26',
  'M80 56v6',
  // Shoulders, rib cage and spine
  'M56 62c8-5 16-7 24-7s16 2 24 7',
  'M80 62c0 18 0 36 0 52',
  'M65 76c9 4 21 4 30 0',
  'M67 91c8 4 18 4 26 0',
  // Pelvis
  'M66 114c9 5 19 5 28 0',
] as const;

const LEFT_ARM_PATH = 'M56 62c-10 8-16 19-13 31c2 9 7 15 12 20';
const RIGHT_ARM_PATH = 'M104 62c12 7 20 17 17 29c-2 9-8 15-14 19';
const LEFT_LEG_PATH = 'M66 114c-6 16-9 32-12 49c-2 9-4 15-6 21';
const RIGHT_LEG_PATH = 'M94 114c6 16 10 31 14 47c3 10 5 16 10 23';

const JOINTS = [
  { cx: 56, cy: 62 },
  { cx: 104, cy: 62 },
  { cx: 43, cy: 93 },
  { cx: 121, cy: 91 },
  { cx: 66, cy: 114 },
  { cx: 94, cy: 114 },
  { cx: 54, cy: 163 },
  { cx: 108, cy: 161 },
  { cx: 48, cy: 184 },
  { cx: 118, cy: 184 },
] as const;

export interface PhysioFigureProps {
  className?: string;
  compact?: boolean;
}

export function PhysioFigure({ className, compact = false }: PhysioFigureProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradientId = `physio-stroke-${reactId}`;

  return (
    <svg
      viewBox="0 0 160 200"
      className={compose('physio-figure', compact && 'physio-figure-compact', className)}
      style={{ '--physio-gradient': `url(#${gradientId})` } as CSSProperties}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-clinical-teal)" />
          <stop offset="52%" stopColor="var(--color-primary)" />
          <stop offset="100%" stopColor="var(--color-violet-accent)" />
        </linearGradient>
      </defs>

      <g className="physio-figure-float">
        {BODY_PATHS.map((path, index) => (
          <g key={`body-${index}`}>
            <path className="physio-trace physio-trace-glow" d={path} />
            <path className="physio-trace" d={path} />
          </g>
        ))}

        <g className="physio-arm-left">
          <path className="physio-trace physio-trace-glow" d={LEFT_ARM_PATH} />
          <path className="physio-trace" d={LEFT_ARM_PATH} />
        </g>
        <g className="physio-arm-right">
          <path className="physio-trace physio-trace-glow" d={RIGHT_ARM_PATH} />
          <path className="physio-trace" d={RIGHT_ARM_PATH} />
        </g>
        <g className="physio-leg-left">
          <path className="physio-trace physio-trace-glow" d={LEFT_LEG_PATH} />
          <path className="physio-trace physio-trace-soft" d={LEFT_LEG_PATH} />
        </g>
        <g className="physio-leg-right">
          <path className="physio-trace physio-trace-glow" d={RIGHT_LEG_PATH} />
          <path className="physio-trace physio-trace-soft" d={RIGHT_LEG_PATH} />
        </g>

        <path className="physio-energy-line" d="M80 64v50" />
        <circle className="physio-energy" cx="80" cy="64" r="3.4" />

        {JOINTS.map((joint, index) => (
          <g key={`joint-${index}`}>
            <circle
              className="physio-joint-halo"
              cx={joint.cx}
              cy={joint.cy}
              r="5.5"
              style={{ animationDelay: `${index * 110}ms` } as CSSProperties}
            />
            <circle
              className="physio-joint"
              cx={joint.cx}
              cy={joint.cy}
              r="2.2"
              style={{ animationDelay: `${index * 110}ms` } as CSSProperties}
            />
          </g>
        ))}
      </g>
    </svg>
  );
}

export interface PhysioFullscreenLoaderProps {
  locale?: LoaderLocale;
  message?: string;
  copy?: LoaderCopy;
  showWordmark?: boolean;
  className?: string;
}

export function PhysioFullscreenLoader({
  locale = 'en',
  message,
  copy = LOADER_COPY.boot,
  showWordmark = true,
  className,
}: PhysioFullscreenLoaderProps) {
  const text = resolveCopy(copy, locale, message);

  return (
    <div
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={compose('physio-screen', className)}
    >
      <span className="physio-screen-aura physio-screen-aura-a" aria-hidden="true" />
      <span className="physio-screen-aura physio-screen-aura-b" aria-hidden="true" />

      <div className="physio-screen-card glass-panel-strong">
        <div className="physio-orbit" aria-hidden="true">
          <span className="physio-orbit-ring" />
          <PhysioFigure />
        </div>

        {showWordmark ? (
          <div className="physio-wordmark">
            <span className="physio-wordmark-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" focusable="false">
                <path d="M3 12h4l2-5 4 10 2-5h6" />
              </svg>
            </span>
            <span className="physio-wordmark-text">Clinic OS</span>
          </div>
        ) : null}

        <p className="physio-screen-message">{text}</p>
      </div>
    </div>
  );
}

export interface PhysioInlineLoaderProps {
  locale?: LoaderLocale;
  message?: string;
  copy?: LoaderCopy;
  compact?: boolean;
  className?: string;
}

export function PhysioInlineLoader({
  locale = 'en',
  message,
  copy = LOADER_COPY.boot,
  compact = false,
  className,
}: PhysioInlineLoaderProps) {
  const text = resolveCopy(copy, locale, message);

  return (
    <span
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      role="status"
      aria-live="polite"
      aria-label={text}
      className={compose('physio-inline', compact && 'physio-inline-compact', className)}
    >
      <PhysioFigure compact />
      <span className="physio-inline-label">{text}</span>
    </span>
  );
}

export interface PhysioButtonLoaderProps {
  className?: string;
}

/** Fixed 16px footprint so buttons never change dimensions while loading. */
export function PhysioButtonLoader({ className }: PhysioButtonLoaderProps) {
  return (
    <span className={compose('physio-button-loader', className)} aria-hidden="true">
      <svg viewBox="0 0 20 20" focusable="false">
        <path className="physio-mini-trace" d="M10 3.2c-.5 4-.5 9.6 0 13.6" />
        <path className="physio-mini-trace physio-mini-trace-soft" d="M5.6 7.2c2.8-1.4 6-1.4 8.8 0" />
        <circle className="physio-mini-joint" cx="5.6" cy="7.2" r="1.5" />
        <circle className="physio-mini-joint" cx="14.4" cy="7.2" r="1.5" />
        <circle className="physio-mini-joint" cx="10" cy="16.8" r="1.3" />
        <circle className="physio-mini-pulse" cx="10" cy="4" r="1.7" />
      </svg>
    </span>
  );
}

export interface PhysioSyncGlyphProps {
  active?: boolean;
  className?: string;
  style?: CSSProperties;
}

export function PhysioSyncGlyph({
  active = true,
  className,
  style,
}: PhysioSyncGlyphProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={compose('physio-sync-glyph', active && 'is-active', className)}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      <circle className="physio-sync-track" cx="12" cy="12" r="8.2" />
      <path className="physio-sync-arc" d="M4.3 12a7.7 7.7 0 0 1 13.1-5.5" />
      <path className="physio-sync-arc physio-sync-arc-muted" d="M19.7 12a7.7 7.7 0 0 1-13.1 5.5" />
      <circle className="physio-sync-node" cx="12" cy="4.1" r="1.8" />
    </svg>
  );
}

export interface PhysioSyncLoaderProps {
  locale?: LoaderLocale;
  message?: string;
  copy?: LoaderCopy;
  pendingCount?: number;
  className?: string;
}

export function PhysioSyncLoader({
  locale = 'en',
  message,
  copy = LOADER_COPY.sync,
  pendingCount,
  className,
}: PhysioSyncLoaderProps) {
  const text = resolveCopy(copy, locale, message);

  return (
    <span
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      role="status"
      aria-live="polite"
      className={compose('physio-sync-loader', className)}
    >
      <PhysioSyncGlyph active />
      <span>{text}</span>
      {typeof pendingCount === 'number' ? (
        <span className="physio-sync-count" dir="ltr">
          {pendingCount}
        </span>
      ) : null}
    </span>
  );
}
