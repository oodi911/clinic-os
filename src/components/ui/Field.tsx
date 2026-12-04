import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

/**
 * Form field primitives. Every native control is bound to its label and to
 * hint/error text through id + aria-* wiring. Presentation only.
 */

export const CONTROL_CLASSES = [
  'typo-control min-h-[var(--control-height-md)] w-full rounded-control border border-line bg-surface px-3 py-1.5',
  'text-ink placeholder:text-ink-faint transition-[background-color,border-color,box-shadow]',
  'hover:border-line-strong focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:ring-offset-1',
  'disabled:cursor-not-allowed disabled:opacity-50',
].join(' ');

export interface FieldA11y {
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
  'aria-required': boolean | undefined;
}

/** Spread onto any native control rendered inside a Field. */
export function fieldA11y(
  id: string,
  error?: string | null,
  hint?: string | null,
  required?: boolean
): FieldA11y {
  const describedBy = [
    hint ? `${id}-hint` : null,
    error ? `${id}-error` : null,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    id,
    'aria-invalid': Boolean(error),
    'aria-describedby': describedBy || undefined,
    'aria-required': required || undefined,
  };
}

function compose(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export interface FormErrorProps {
  id?: string;
  children: ReactNode;
  className?: string;
}

export function FormError({ id, children, className }: FormErrorProps) {
  return (
    <p id={id} role="alert" className={compose('typo-helper text-danger', className)}>
      {children}
    </p>
  );
}

export interface FieldProps {
  id: string;
  label: string;
  error?: string | null;
  hint?: string | null;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function Field({
  id,
  label,
  error,
  hint,
  required,
  children,
  className,
}: FieldProps) {
  return (
    <div className={compose('space-y-1.5', className)}>
      <label htmlFor={id} className="typo-label block text-ink">
        {label}
        {required ? (
          <span className="ms-0.5 text-danger" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="typo-helper text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? <FormError id={`${id}-error`}>{error}</FormError> : null}
    </div>
  );
}

export interface InputFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  label: string;
  error?: string | null;
  hint?: string | null;
}

export function InputField({
  id,
  label,
  error,
  hint,
  required,
  className,
  ...rest
}: InputFieldProps) {
  return (
    <Field id={id} label={label} error={error} hint={hint} required={required}>
      <input
        {...fieldA11y(id, error, hint, required)}
        {...rest}
        required={required}
        className={compose(CONTROL_CLASSES, 'h-[var(--control-height-md)]', error ? 'border-danger' : '', className)}
      />
    </Field>
  );
}

export interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  id: string;
  label: string;
  error?: string | null;
  hint?: string | null;
  children: ReactNode;
}

export function SelectField({
  id,
  label,
  error,
  hint,
  required,
  className,
  children,
  ...rest
}: SelectFieldProps) {
  return (
    <Field id={id} label={label} error={error} hint={hint} required={required}>
      <select
        {...fieldA11y(id, error, hint, required)}
        {...rest}
        required={required}
        className={compose(CONTROL_CLASSES, 'h-[var(--control-height-md)]', error ? 'border-danger' : '', className)}
      >
        {children}
      </select>
    </Field>
  );
}

export interface TextareaFieldProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  id: string;
  label: string;
  error?: string | null;
  hint?: string | null;
}

export function TextareaField({
  id,
  label,
  error,
  hint,
  required,
  className,
  rows = 3,
  ...rest
}: TextareaFieldProps) {
  return (
    <Field id={id} label={label} error={error} hint={hint} required={required}>
      <textarea
        {...fieldA11y(id, error, hint, required)}
        {...rest}
        rows={rows}
        required={required}
        className={compose(CONTROL_CLASSES, 'resize-y', error ? 'border-danger' : '', className)}
      />
    </Field>
  );
}
