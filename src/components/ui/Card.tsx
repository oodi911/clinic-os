import type { HTMLAttributes, ReactNode } from 'react';

/**
 * Surface primitives for the Modern Clinical Precision visual system.
 * Presentation only — no domain data or application logic is imported.
 * All spacing and colours come from the additive token layer in index.css.
 */

function compose(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ className, children, ...rest }: CardProps) {
  return (
    <div
      {...rest}
      className={compose(
        'glass-panel rounded-card border border-line bg-surface shadow-card',
        className
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({ className, children, ...rest }: CardProps) {
  return (
    <div
      {...rest}
      className={compose(
        'flex flex-col gap-1 border-b border-line px-4 py-3.5 sm:px-5',
        className
      )}
    >
      {children}
    </div>
  );
}

export function CardTitle({ className, children, ...rest }: CardProps) {
  return (
    <h2 {...rest} className={compose('typo-section-title text-ink', className)}>
      {children}
    </h2>
  );
}

export function CardDescription({ className, children, ...rest }: CardProps) {
  return (
    <p {...rest} className={compose('typo-helper text-ink-muted', className)}>
      {children}
    </p>
  );
}

export function CardContent({ className, children, ...rest }: CardProps) {
  return (
    <div {...rest} className={compose('px-4 py-4 sm:px-5', className)}>
      {children}
    </div>
  );
}

export function CardFooter({ className, children, ...rest }: CardProps) {
  return (
    <div
      {...rest}
      className={compose(
        'flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 sm:px-5',
        className
      )}
    >
      {children}
    </div>
  );
}

export type MetricTone = 'neutral' | 'positive' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<MetricTone, string> = {
  neutral: 'text-ink',
  positive: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
};

export interface MetricCardProps {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: MetricTone;
  className?: string;
}

/** KPI tile. Value is isolated from RTL reordering; labels stay in document direction. */
export function MetricCard({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
  className,
}: MetricCardProps) {
  return (
    <Card className={compose('flex min-h-[132px] flex-col p-4', className)}>
      <div className="flex items-start justify-between gap-2">
        <span className="typo-label text-start leading-tight text-ink-muted">
          {label}
        </span>
        {icon ? (
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-selected text-accent-text"
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className={compose('typo-kpi mt-2 ltr-isolate', TONE_CLASSES[tone])}>
        {value}
      </div>
      {hint ? (
        <p className="typo-helper mt-auto pt-2 text-ink-muted">{hint}</p>
      ) : null}
    </Card>
  );
}
