/**
 * Exact integer-cent monetary utilities for Clinic OS.
 * Eliminates floating-point accumulation drift and $0.01 overpayment tolerances.
 */

export function toCents(amount: number | string): number {
  const num = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100);
}

export function fromCents(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents) / 100;
}

export function roundCurrency(amount: number): number {
  return fromCents(toCents(amount));
}

export function addCurrency(a: number, b: number): number {
  return fromCents(toCents(a) + toCents(b));
}

export function subtractCurrency(a: number, b: number): number {
  return fromCents(toCents(a) - toCents(b));
}

export function isValidPositiveAmount(amount: number | string): boolean {
  const num = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(num)) return false;
  return toCents(num) > 0;
}

import type { CurrencyCode } from '../types/clinic';

export function formatMoney(amount: number): string {
  return roundCurrency(amount).toFixed(2);
}

export function formatCurrency(
  amount: number,
  currency: CurrencyCode = 'EGP',
  locale: 'en' | 'ar' = 'en'
): string {
  const formatted = formatMoney(amount);
  if (currency === 'USD') {
    return `$${formatted}`;
  }
  return locale === 'ar' ? `${formatted} ج.م` : `${formatted} EGP`;
}

/**
 * Generates collision-resistant sequential/UUID-backed receipt and refund numbers.
 * Example: RCP-20261114-A7F3C9 or RFD-20261114-9D41B2
 */
export function generateReceiptNumber(
  kind: 'Payment' | 'Refund',
  dateStr: string
): string {
  const prefix = kind === 'Refund' ? 'RFD' : 'RCP';
  const compactDate = dateStr.replace(/[^0-9]/g, '').slice(0, 8) || '20261114';
  const rawUuid = globalThis.crypto.randomUUID().replace(/-/g, '').toUpperCase();
  return `${prefix}-${compactDate}-${rawUuid.slice(0, 6)}`;
}

export function generateInvoiceNumber(dateStr: string): string {
  const year = dateStr.slice(0, 4) || '2026';
  const rawUuid = globalThis.crypto.randomUUID().replace(/-/g, '').toUpperCase();
  return `INV-${year}-${rawUuid.slice(0, 6)}`;
}
