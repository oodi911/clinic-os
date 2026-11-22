import type { ReactNode } from 'react';

/** Shared empty and loading states for tables, lists, and panels. */

function compose(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={compose(
        'flex flex-col items-center justify-center rounded-section border border-dashed',
        'border-line bg-canvas/60 px-6 py-10 text-center',
        className
      )}
    >
      {icon ? (
        <div
          aria-hidden="true"
          className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-soft-sage text-deep-teal"
        >
          {icon}
        </div>
      ) : null}
      <p className="typo-section-title text-ink">{title}</p>
      {description ? (
        <p className="typo-helper mt-1 max-w-sm text-ink-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export type SkeletonPreset =
  | 'text'
  | 'card'
  | 'table'
  | 'patient'
  | 'metric';

export interface SkeletonProps {
  className?: string;
  label?: string;
  preset?: SkeletonPreset;
  /** Used for child blocks inside a labelled skeleton group. */
  decorative?: boolean;
}

export function Skeleton({
  className,
  label = 'Loading',
  preset = 'text',
  decorative = false,
}: SkeletonProps) {
  const a11y = decorative
    ? { 'aria-hidden': true as const }
    : { role: 'status' as const, 'aria-label': label };

  return (
    <div
      {...a11y}
      className={compose('physio-skeleton', `physio-skeleton-${preset}`, className)}
    />
  );
}

interface SkeletonGroupProps {
  label: string;
  className?: string;
  children: ReactNode;
}

function SkeletonGroup({ label, className, children }: SkeletonGroupProps) {
  return (
    <div aria-busy="true" aria-label={label} className={className}>
      {children}
    </div>
  );
}

export interface SkeletonTextProps {
  lines?: number;
  label?: string;
  className?: string;
}

/** Glassmorphism placeholder for copy blocks. */
export function SkeletonText({ lines = 3, label = 'Loading text', className }: SkeletonTextProps) {
  return (
    <SkeletonGroup label={label} className={compose('physio-skeleton-stack', className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          decorative
          preset="text"
          className={compose(
            'w-full',
            index === lines - 1 && lines > 1 ? 'w-2/3' : undefined
          )}
        />
      ))}
    </SkeletonGroup>
  );
}

export interface SkeletonCardProps {
  label?: string;
  className?: string;
}

/** Glassmorphism placeholder for dashboard and module cards. */
export function SkeletonCard({ label = 'Loading card', className }: SkeletonCardProps) {
  return (
    <SkeletonGroup label={label} className={compose('space-y-3 rounded-card p-4', className)}>
      <Skeleton preset="card" decorative className="w-full" />
      <SkeletonText lines={2} label="Loading card text" />
    </SkeletonGroup>
  );
}

export interface SkeletonTableProps {
  rows?: number;
  columns?: number;
  label?: string;
  className?: string;
}

/** Glassmorphism placeholder for dense clinical tables. */
export function SkeletonTable({
  rows = 5,
  columns = 4,
  label = 'Loading table',
  className,
}: SkeletonTableProps) {
  return (
    <SkeletonGroup label={label} className={compose('physio-skeleton-stack rounded-card p-4', className)}>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={`head-${index}`} decorative preset="text" className="w-full" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <div
          key={`row-${rowIndex}`}
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }, (_, colIndex) => (
            <Skeleton key={`cell-${rowIndex}-${colIndex}`} decorative preset="text" className="w-full" />
          ))}
        </div>
      ))}
    </SkeletonGroup>
  );
}

/** Glassmorphism placeholder for a patient record detail panel. */
export function SkeletonPatientRecord({
  label = 'Loading patient record',
  className,
}: SkeletonCardProps) {
  return (
    <SkeletonGroup label={label} className={compose('grid gap-4 md:grid-cols-[180px_1fr]', className)}>
      <Skeleton preset="patient" decorative className="w-full" />
      <div className="physio-skeleton-stack">
        <Skeleton preset="text" decorative className="h-5 w-1/2" />
        <SkeletonText lines={4} label="Loading patient details" />
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton preset="metric" decorative />
          <Skeleton preset="metric" decorative />
          <Skeleton preset="metric" decorative />
        </div>
      </div>
    </SkeletonGroup>
  );
}

/** Glassmorphism placeholder for an overview/dashboard layout. */
export function SkeletonDashboard({
  label = 'Loading dashboard',
  className,
}: SkeletonCardProps) {
  return (
    <SkeletonGroup label={label} className={compose('physio-skeleton-stack', className)}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={`metric-${index}`} preset="metric" decorative />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Skeleton preset="card" decorative className="min-h-[280px]" />
        <Skeleton preset="patient" decorative className="min-h-[280px]" />
      </div>
    </SkeletonGroup>
  );
}
