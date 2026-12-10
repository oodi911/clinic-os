import test from 'node:test';
import assert from 'node:assert/strict';
import type { TreatmentSession } from '../types/clinic';
import {
  computeSessionSequenceNumber,
  createEmptyTreatmentEntry,
  deriveTreatmentDetailsSummary,
  isSessionDraftDirty,
  sanitizeTreatmentEntries,
  sessionToDraft,
  validateAndBuildSessionDocumentation,
} from './sessionDocumentation';

function makeSession(overrides?: Partial<TreatmentSession>): TreatmentSession {
  return {
    id: 'sess-1',
    appointmentId: 'appt-1',
    patientId: 'pat-1',
    therapistId: 'ther-1',
    treatmentPlanId: 'plan-1',
    date: '2026-11-14',
    startTime: '10:00',
    visitType: 'In-Clinic',
    room: 'Room 1',
    status: 'in-session',
    painScoreBefore: 6,
    treatmentDetails: '',
    therapistNotes: '',
    patientProgress: '',
    followUpRecommendation: '',
    ...overrides,
  };
}

test('draft save allows partial notes and NEVER sets completeSession=true', () => {
  const session = makeSession();
  const draft = sessionToDraft(session);
  draft.currentComplaint = 'Lumbar stiffness on flexion';
  draft.painScoreBefore = '5';

  const result = validateAndBuildSessionDocumentation(draft, false);
  assert.equal(result.valid, true);
  assert.equal(result.payload?.completeSession, false);
  assert.equal(result.payload?.painScoreBefore, 5);
  assert.equal(result.payload?.currentComplaint, 'Lumbar stiffness on flexion');
});

test('exercise follow-up reminder survives legacy session hydration and documentation save', () => {
  const draft = sessionToDraft(makeSession());
  assert.equal(draft.exerciseFollowUpAt, '');
  assert.equal(draft.exerciseFollowUpCompleted, false);
  draft.exerciseFollowUpAt = '2026-12-12T10:30';
  const result = validateAndBuildSessionDocumentation(draft, false);
  assert.equal(result.valid, true);
  assert.equal(result.payload?.exerciseFollowUpAt, '2026-12-12T10:30');
  assert.equal(result.payload?.exerciseFollowUpCompleted, false);
  draft.exerciseFollowUpCompleted = true;
  const completed = validateAndBuildSessionDocumentation(draft, false);
  assert.equal(completed.payload?.exerciseFollowUpCompleted, true);
});

test('invalid exercise follow-up date is rejected', () => {
  const draft = sessionToDraft(makeSession());
  draft.exerciseFollowUpAt = 'not-a-date';
  const result = validateAndBuildSessionDocumentation(draft, false);
  assert.equal(result.valid, false);
  assert.match(result.error ?? '', /follow-up reminder/i);
});

test('completing a session requires at least one treatment entry or summary', () => {
  const draft = sessionToDraft(makeSession());
  const blocked = validateAndBuildSessionDocumentation(draft, true);
  assert.equal(blocked.valid, false);
  assert.match(blocked.error ?? '', /treatment entry|summary/i);

  draft.treatmentEntries = [
    {
      ...createEmptyTreatmentEntry('te-1'),
      procedure: 'Manual lumbar mobilization',
      durationMinutes: 15,
    },
    {
      ...createEmptyTreatmentEntry('te-2'),
      procedure: 'Core stabilization',
      exercise: 'Bird-dog',
      sets: 3,
      reps: 12,
      intensityOrResistance: 'Bodyweight',
    },
  ];
  draft.painScoreAfter = '3';
  draft.patientTolerance = 'well_tolerated';

  const ok = validateAndBuildSessionDocumentation(draft, true);
  assert.equal(ok.valid, true);
  assert.equal(ok.payload?.completeSession, true);
  assert.equal(ok.payload?.treatmentEntries.length, 2);
  assert.equal(ok.payload?.painScoreAfter, 3);
  assert.match(ok.payload?.treatmentDetails ?? '', /Manual lumbar mobilization/);
  assert.match(ok.payload?.treatmentDetails ?? '', /3x12/);
});

test('validateAndBuildSessionDocumentation rejects out-of-range VAS scores', () => {
  const draft = sessionToDraft(makeSession());
  draft.painScoreBefore = '12';
  assert.equal(validateAndBuildSessionDocumentation(draft, false).valid, false);

  draft.painScoreBefore = '5';
  draft.painScoreAfter = '-1';
  assert.equal(validateAndBuildSessionDocumentation(draft, false).valid, false);
});

test('sanitizeTreatmentEntries strips empty rows and clamps numeric values safely', () => {
  const sanitized = sanitizeTreatmentEntries([
    createEmptyTreatmentEntry('empty-row'),
    {
      id: 'row-1',
      procedure: '  Ultrasound therapy ',
      equipmentOrModality: ' 1MHz US ',
      durationMinutes: 10,
      sets: -2,
      reps: 0,
      notes: '  Tolerated well ',
    },
  ]);

  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].procedure, 'Ultrasound therapy');
  assert.equal(sanitized[0].equipmentOrModality, '1MHz US');
  assert.equal(sanitized[0].durationMinutes, 10);
  assert.equal(sanitized[0].sets, undefined);
  assert.equal(sanitized[0].reps, undefined);
  assert.equal(sanitized[0].notes, 'Tolerated well');
});

test('deriveTreatmentDetailsSummary preserves explicit summary text when provided', () => {
  const entries = sanitizeTreatmentEntries([
    { id: 'e1', procedure: 'Dry needling', durationMinutes: 15 },
  ]);
  assert.equal(
    deriveTreatmentDetailsSummary(entries, 'Custom clinician summary'),
    'Custom clinician summary'
  );
  assert.equal(
    deriveTreatmentDetailsSummary(entries, '   '),
    'Dry needling — (15 min)'
  );
});

test('isSessionDraftDirty detects unsaved edits accurately', () => {
  const base = sessionToDraft(makeSession());
  const copy = sessionToDraft(makeSession());
  assert.equal(isSessionDraftDirty(base, copy), false);
  copy.therapistNotes = 'Patient reports easier stair descent';
  assert.equal(isSessionDraftDirty(base, copy), true);
});

test('computeSessionSequenceNumber calculates chronological session numbering within plan', () => {
  const s1 = makeSession({ id: 's1', date: '2026-11-01', startTime: '09:00' });
  const s2 = makeSession({ id: 's2', date: '2026-11-05', startTime: '11:00' });
  const s3 = makeSession({ id: 's3', date: '2026-11-10', startTime: '10:00' });
  const all = [s3, s1, s2];

  assert.deepEqual(computeSessionSequenceNumber(s1, all), { number: 1, total: 3 });
  assert.deepEqual(computeSessionSequenceNumber(s2, all), { number: 2, total: 3 });
  assert.deepEqual(computeSessionSequenceNumber(s3, all), { number: 3, total: 3 });
});
