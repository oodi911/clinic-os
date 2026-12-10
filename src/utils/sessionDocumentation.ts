import type {
  SessionPatientTolerance,
  SessionProgressStatus,
  SessionTreatmentEntry,
  TreatmentSession,
} from '../types/clinic';

export interface SessionDocumentationDraft {
  // Section B — Initial Assessment
  currentComplaint: string;
  painScoreBefore: string;
  initialObservations: string;
  functionalLimitations: string;
  // Section C — Treatment Provided
  treatmentEntries: SessionTreatmentEntry[];
  treatmentDetails: string;
  therapistNotes: string;
  // Section D — Patient Response
  painScoreAfter: string;
  patientTolerance: SessionPatientTolerance | '';
  progressStatus: SessionProgressStatus | '';
  patientProgress: string;
  progressNote: string;
  adverseResponse: string;
  responseObservations: string;
  // Section E — Plan
  homeExercises: string;
  exerciseFollowUpAt: string;
  exerciseFollowUpCompleted: boolean;
  followUpRecommendation: string;
  nextSessionPlan: string;
  additionalRecommendations: string;
}

export interface SessionDocumentationPayload {
  currentComplaint?: string;
  painScoreBefore: number;
  initialObservations?: string;
  functionalLimitations?: string;
  treatmentEntries: SessionTreatmentEntry[];
  treatmentDetails: string;
  therapistNotes: string;
  painScoreAfter?: number;
  patientTolerance?: SessionPatientTolerance;
  progressStatus?: SessionProgressStatus;
  patientProgress: string;
  progressNote?: string;
  adverseResponse?: string;
  responseObservations?: string;
  homeExercises?: string;
  exerciseFollowUpAt?: string;
  exerciseFollowUpCompleted?: boolean;
  followUpRecommendation: string;
  nextSessionPlan?: string;
  additionalRecommendations?: string;
  /** Explicit flag — saving documentation alone NEVER auto-completes a session. */
  completeSession: boolean;
}

export function createEmptyTreatmentEntry(id: string): SessionTreatmentEntry {
  return {
    id,
    procedure: '',
    exercise: '',
    equipmentOrModality: '',
    durationMinutes: undefined,
    sets: undefined,
    reps: undefined,
    intensityOrResistance: '',
    notes: '',
  };
}

export function sessionToDraft(session: TreatmentSession): SessionDocumentationDraft {
  return {
    currentComplaint: session.currentComplaint ?? '',
    painScoreBefore: String(session.painScoreBefore ?? 0),
    initialObservations: session.initialObservations ?? '',
    functionalLimitations: session.functionalLimitations ?? '',
    treatmentEntries: Array.isArray(session.treatmentEntries)
      ? session.treatmentEntries.map((entry) => ({ ...entry }))
      : [],
    treatmentDetails: session.treatmentDetails ?? '',
    therapistNotes: session.therapistNotes ?? '',
    painScoreAfter:
      session.painScoreAfter !== undefined ? String(session.painScoreAfter) : '',
    patientTolerance: session.patientTolerance ?? '',
    progressStatus: session.progressStatus ?? '',
    patientProgress: session.patientProgress ?? '',
    progressNote: session.progressNote ?? '',
    adverseResponse: session.adverseResponse ?? '',
    responseObservations: session.responseObservations ?? '',
    homeExercises: session.homeExercises ?? '',
    exerciseFollowUpAt: session.exerciseFollowUpAt ?? '',
    exerciseFollowUpCompleted: session.exerciseFollowUpCompleted ?? false,
    followUpRecommendation: session.followUpRecommendation ?? '',
    nextSessionPlan: session.nextSessionPlan ?? '',
    additionalRecommendations: session.additionalRecommendations ?? '',
  };
}

export function sanitizeTreatmentEntries(
  entries: SessionTreatmentEntry[]
): SessionTreatmentEntry[] {
  const cleaned: SessionTreatmentEntry[] = [];
  for (const raw of entries) {
    const procedure = (raw.procedure ?? '').trim();
    const exercise = (raw.exercise ?? '').trim();
    const equipmentOrModality = (raw.equipmentOrModality ?? '').trim();
    const intensityOrResistance = (raw.intensityOrResistance ?? '').trim();
    const notes = (raw.notes ?? '').trim();
    const durationMinutes =
      raw.durationMinutes !== undefined && Number.isFinite(Number(raw.durationMinutes)) && Number(raw.durationMinutes) > 0
        ? Math.min(360, Math.round(Number(raw.durationMinutes)))
        : undefined;
    const sets =
      raw.sets !== undefined && Number.isFinite(Number(raw.sets)) && Number(raw.sets) > 0
        ? Math.min(100, Math.round(Number(raw.sets)))
        : undefined;
    const reps =
      raw.reps !== undefined && Number.isFinite(Number(raw.reps)) && Number(raw.reps) > 0
        ? Math.min(500, Math.round(Number(raw.reps)))
        : undefined;

    const hasContent = Boolean(
      procedure || exercise || equipmentOrModality || notes || durationMinutes || sets || reps
    );
    if (!hasContent) continue;

    cleaned.push({
      id: raw.id || `entry-${cleaned.length + 1}`,
      procedure: procedure || exercise || equipmentOrModality || 'Clinical intervention',
      ...(exercise ? { exercise } : {}),
      ...(equipmentOrModality ? { equipmentOrModality } : {}),
      ...(durationMinutes !== undefined ? { durationMinutes } : {}),
      ...(sets !== undefined ? { sets } : {}),
      ...(reps !== undefined ? { reps } : {}),
      ...(intensityOrResistance ? { intensityOrResistance } : {}),
      ...(notes ? { notes } : {}),
    });
  }
  return cleaned;
}

/**
 * Generates a concise readable treatmentDetails summary from structured entries
 * when free-text treatmentDetails is empty, preserving compatibility with EMR
 * timelines and existing views.
 */
export function deriveTreatmentDetailsSummary(
  entries: SessionTreatmentEntry[],
  existingDetails: string
): string {
  const trimmed = existingDetails.trim();
  if (trimmed) return trimmed;
  if (entries.length === 0) return '';
  return entries
    .map((entry) => {
      const parts: string[] = [entry.procedure];
      if (entry.exercise && entry.exercise !== entry.procedure) parts.push(entry.exercise);
      if (entry.equipmentOrModality && entry.equipmentOrModality !== entry.procedure) {
        parts.push(entry.equipmentOrModality);
      }
      const metrics: string[] = [];
      if (entry.durationMinutes) metrics.push(`${entry.durationMinutes} min`);
      if (entry.sets && entry.reps) metrics.push(`${entry.sets}x${entry.reps}`);
      else if (entry.sets) metrics.push(`${entry.sets} sets`);
      else if (entry.reps) metrics.push(`${entry.reps} reps`);
      if (entry.intensityOrResistance) metrics.push(entry.intensityOrResistance);
      if (metrics.length > 0) parts.push(`(${metrics.join(', ')})`);
      return parts.join(' — ');
    })
    .join('; ');
}

export function parseVasScore(raw: string): number | null {
  if (raw.trim() === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 10) return Number.NaN;
  return Math.round(num);
}

export function validateAndBuildSessionDocumentation(
  draft: SessionDocumentationDraft,
  completeSession: boolean
): {
  valid: boolean;
  error?: string;
  payload?: SessionDocumentationPayload;
} {
  const before = parseVasScore(draft.painScoreBefore);
  if (before === null || Number.isNaN(before)) {
    return {
      valid: false,
      error: 'Pain before session (VAS) must be a number between 0 and 10.',
    };
  }

  const after = parseVasScore(draft.painScoreAfter);
  if (after !== null && Number.isNaN(after)) {
    return {
      valid: false,
      error: 'Pain after session (VAS) must be a number between 0 and 10.',
    };
  }

  if (draft.exerciseFollowUpAt.trim() && !Number.isFinite(Date.parse(draft.exerciseFollowUpAt))) {
    return { valid: false, error: 'Exercise follow-up reminder must be a valid date and time.' };
  }

  const entries = sanitizeTreatmentEntries(draft.treatmentEntries);
  const derivedTreatmentDetails = deriveTreatmentDetailsSummary(
    entries,
    draft.treatmentDetails
  );

  if (completeSession && !derivedTreatmentDetails && entries.length === 0) {
    return {
      valid: false,
      error: 'Add at least one treatment entry or treatment summary before completing the session.',
    };
  }

  return {
    valid: true,
    payload: {
      currentComplaint: draft.currentComplaint.trim() || undefined,
      painScoreBefore: before,
      initialObservations: draft.initialObservations.trim() || undefined,
      functionalLimitations: draft.functionalLimitations.trim() || undefined,
      treatmentEntries: entries,
      treatmentDetails: derivedTreatmentDetails,
      therapistNotes: draft.therapistNotes.trim(),
      painScoreAfter: after === null ? undefined : after,
      patientTolerance: draft.patientTolerance || undefined,
      progressStatus: draft.progressStatus || undefined,
      patientProgress: draft.patientProgress.trim(),
      progressNote: draft.progressNote.trim() || undefined,
      adverseResponse: draft.adverseResponse.trim() || undefined,
      responseObservations: draft.responseObservations.trim() || undefined,
      homeExercises: draft.homeExercises.trim() || undefined,
      exerciseFollowUpAt: draft.exerciseFollowUpAt.trim() || undefined,
      exerciseFollowUpCompleted: Boolean(draft.exerciseFollowUpAt.trim() && draft.exerciseFollowUpCompleted),
      followUpRecommendation: draft.followUpRecommendation.trim(),
      nextSessionPlan: draft.nextSessionPlan.trim() || undefined,
      additionalRecommendations: draft.additionalRecommendations.trim() || undefined,
      completeSession,
    },
  };
}

export function isSessionDraftDirty(
  baseline: SessionDocumentationDraft,
  current: SessionDocumentationDraft
): boolean {
  return JSON.stringify(baseline) !== JSON.stringify(current);
}

/**
 * Computes the sequential session number within a patient's treatment plan
 * (or overall patient sessions if standalone) sorted chronologically.
 */
export function computeSessionSequenceNumber(
  session: TreatmentSession,
  allSessions: TreatmentSession[]
): { number: number; total: number } {
  if (session.sessionNumber && session.sessionNumber > 0) {
    const scope = session.treatmentPlanId
      ? allSessions.filter((s) => s.treatmentPlanId === session.treatmentPlanId)
      : allSessions.filter((s) => s.patientId === session.patientId);
    return { number: session.sessionNumber, total: Math.max(scope.length, session.sessionNumber) };
  }

  const scope = (
    session.treatmentPlanId
      ? allSessions.filter((s) => s.treatmentPlanId === session.treatmentPlanId)
      : allSessions.filter((s) => s.patientId === session.patientId)
  ).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));

  const idx = scope.findIndex((s) => s.id === session.id);
  return {
    number: idx >= 0 ? idx + 1 : 1,
    total: Math.max(scope.length, 1),
  };
}
