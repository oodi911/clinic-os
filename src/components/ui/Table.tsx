import type {
  HTMLAttributes,
  ReactNode,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from 'react';

/**
 * Semantic table primitives for the design system. The outer wrapper provides
 * horizontal scrolling on narrow screens; every cell uses logical text alignment
 * so the same markup works in LTR and RTL.
 */

function compose(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function Table({
  className,
  ...rest
}: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="glass-panel-strong w-full overflow-x-auto rounded-section border border-line bg-surface shadow-card">
      <table
        {...rest}
        className={compose(
          'w-full caption-bottom text-start typo-body typo-table text-ink',
          className
        )}
      />
    </div>
  );
}

export function TableHeader({
  className,
  ...rest
}: HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      {...rest}
      className={compose('bg-soft-sage/50 text-secondary-text', className)}
    />
  );
}

export function TableBody({
  className,
  ...rest
}: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...rest} className={compose('divide-y divide-line', className)} />;
}

export function TableRow({
  className,
  ...rest
}: HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      {...rest}
      className={compose('transition-colors hover:bg-canvas/60', className)}
    />
  );
}

export function TableHead({
  className,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      {...rest}
      className={compose(
        'whitespace-nowrap px-3 py-2.5 text-start typo-label font-medium',
        className
      )}
    />
  );
}

export function TableCell({
  className,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td {...rest} className={compose('px-3 py-2.5 align-middle', className)} />
  );
}

export function TableEmpty({
  colSpan,
  children,
}: {
  colSpan: number;
  children: ReactNode;
}) {
  return (
    <tr>
      <td
        colSpan={colSpan}
        className="px-3 py-6 text-center typo-helper text-ink-muted"
      >
        {children}
      </td>
    </tr>
  );
}
