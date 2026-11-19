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
        'flex flex-col items-center justify-center rounded-card border border-dashed',
        'border-line bg-surface px-6 py-10 text-center',
        className
      )}
    >
      {icon ? (
        <div
          aria-hidden="true"
          className="mb-3 flex h-10 w-10 items-center justify-center rounded-control bg-selected text-accent-text"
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

export interface SkeletonProps {
  className?: string;
  label?: string;
}

export function Skeleton({ className, label = 'Loading' }: SkeletonProps) {
  return (
    <div
      role="status"
      aria-label={label}
      className={compose('animate-pulse rounded-control bg-canvas', className)}
    />
  );
}
