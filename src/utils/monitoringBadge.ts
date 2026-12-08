import type { TechnicalIssue, TechnicalIssueSeverity, UserRole } from '../types/clinic';
import { canAccessTechnicalMonitoring } from './clinicLogic';

export interface MonitoringHeaderSummary {
  visible: boolean;
  openCount: number;
  highestSeverity: TechnicalIssueSeverity | null;
  tone: 'none' | 'low' | 'medium' | 'high' | 'critical';
}

const SEVERITY_RANK: Record<TechnicalIssueSeverity, number> = {
  Critical: 4,
  High: 3,
  Medium: 2,
  Low: 1,
};

export function computeMonitoringHeaderSummary(
  role: UserRole,
  issues: TechnicalIssue[]
): MonitoringHeaderSummary {
  if (!canAccessTechnicalMonitoring(role)) {
    return {
      visible: false,
      openCount: 0,
      highestSeverity: null,
      tone: 'none',
    };
  }

  const actionable = issues.filter(
    (issue) => issue.status === 'Open' || issue.status === 'Investigating'
  );

  if (actionable.length === 0) {
    return {
      visible: true,
      openCount: 0,
      highestSeverity: null,
      tone: 'none',
    };
  }

  let highest: TechnicalIssueSeverity = 'Low';
  for (const issue of actionable) {
    if (SEVERITY_RANK[issue.severity] > SEVERITY_RANK[highest]) {
      highest = issue.severity;
    }
  }

  const tone: MonitoringHeaderSummary['tone'] =
    highest === 'Critical'
      ? 'critical'
      : highest === 'High'
        ? 'high'
        : highest === 'Medium'
          ? 'medium'
          : 'low';

  return {
    visible: true,
    openCount: actionable.length,
    highestSeverity: highest,
    tone,
  };
}
