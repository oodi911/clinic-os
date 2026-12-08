import {
  TechnicalIssue,
  TechnicalIssueCategory,
  TechnicalIssueSeverity,
} from '../types/clinic';
import { apiFetch } from './apiClient';

/**
 * Redacts PHI, tokens, passwords, bank/card numbers, and base64/data-URL image payloads
 * from error messages and technical monitoring descriptions (Part 2.7 & Part 8).
 */
export function sanitizeTelemetryText(raw: string): string {
  if (!raw) return 'Unspecified system event';
  let text = String(raw).slice(0, 500);
  // Strip base64 / data URLs
  text = text.replace(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/gi, '[REDACTED_IMAGE_DATA]');
  // Strip bearer tokens / session tokens / secret fields
  text = text.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED_TOKEN]');
  text = text.replace(/(password|passphrase|secret|token|cookie|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
  // Strip phone numbers & 12-19 digit card numbers
  text = text.replace(/\b(?:\d[ -]*?){12,19}\b/g, '[REDACTED_CARD_OR_ACCOUNT]');
  text = text.replace(/\+?\d[\d\s()-]{7,}\d/g, '[REDACTED_PHONE]');
  // Strip email addresses
  text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  return text;
}

export function buildTechnicalIssue(params: {
  category: TechnicalIssueCategory;
  severity: TechnicalIssueSeverity;
  module: string;
  description: string;
  errorCode: string;
  deviceId?: string;
}): TechnicalIssue {
  const id = `ISS-${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  return {
    id,
    timestamp: new Date().toISOString(),
    category: params.category,
    severity: params.severity,
    module: sanitizeTelemetryText(params.module).slice(0, 64),
    description: sanitizeTelemetryText(params.description),
    errorCode: sanitizeTelemetryText(params.errorCode).slice(0, 48),
    status: 'Open',
    assignee: 'Clinic Systems Admin',
    resolutionNotes: '',
    deviceId: params.deviceId,
  };
}

export async function reportIssueToServer(issue: TechnicalIssue): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const res = await apiFetch('/api/monitoring/issues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ issue }),
    });
    // 401/403 are expected RBAC/session outcomes for roles that cannot report
    // monitoring issues directly; they must not be escalated into client noise.
    if (res.status === 401 || res.status === 403) return;
  } catch {
    // Monitoring must never crash application execution.
  }
}
