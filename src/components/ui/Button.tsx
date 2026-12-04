import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { PhysioButtonLoader } from './PhysioLoaders';

/**
 * Foundation button primitives for Modern Clinical Precision.
 * Presentation only — no application or domain logic is imported.
 * `typo-btn` keeps the existing mobile 44px minimum-height rule (index.css:81-88).
 */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-ink enabled:hover:bg-primary-hover',
  secondary:
    'border border-line bg-surface text-ink enabled:hover:border-line-strong enabled:hover:bg-canvas',
  ghost: 'text-accent-text enabled:hover:bg-selected',
  danger: 'border border-danger-line bg-danger-bg text-danger enabled:hover:bg-danger/10',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-[var(--control-height-sm)] gap-1.5 px-2.5 typo-label',
  md: 'h-[var(--control-height-md)] gap-2 px-4 typo-control',
  lg: 'h-[var(--control-height-touch)] gap-2 px-5 typo-control',
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-[var(--control-height-sm)] w-[var(--control-height-sm)]',
  md: 'h-[var(--control-height-md)] w-[var(--control-height-md)]',
  lg: 'h-[var(--control-height-touch)] w-[var(--control-height-touch)]',
};

const BASE_CLASSES = [
  'typo-btn inline-flex shrink-0 items-center justify-center rounded-control',
  'font-medium transition-[background-color,border-color,color,box-shadow] duration-150',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-1',
  'disabled:cursor-not-allowed disabled:opacity-50',
].join(' ');

function compose(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  iconLeft,
  iconRight,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={compose(
        BASE_CLASSES,
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
    >
      {loading ? (
        <PhysioButtonLoader />
      ) : (
        iconLeft
      )}
      {children}
      {iconRight}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'iconLeft' | 'iconRight'> {
  /** Required accessible name for an icon-only control. */
  label: string;
  children: ReactNode;
}

export function IconButton({
  label,
  size = 'md',
  variant = 'ghost',
  className,
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      type="button"
      aria-label={label}
      className={compose(
        BASE_CLASSES,
        VARIANT_CLASSES[variant],
        ICON_SIZE_CLASSES[size],
        className
      )}
    >
      {children}
    </button>
  );
}

export interface TabButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  active: boolean;
  children: ReactNode;
}

/** Use inside an element with role="tablist". */
export function TabButton({ active, className, children, ...rest }: TabButtonProps) {
  return (
    <button
      {...rest}
      type="button"
      role="tab"
      aria-selected={active}
      className={compose(
        'typo-btn typo-control h-9 rounded-control px-3.5 transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
        active
          ? 'bg-primary text-primary-ink'
          : 'text-ink-muted enabled:hover:bg-canvas enabled:hover:text-ink',
        className
      )}
    >
      {children}
    </button>
  );
}
