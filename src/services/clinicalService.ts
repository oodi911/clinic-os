import type {
  Appointment,
  TreatmentPlan,
  TreatmentSession,
  WeightMeasurement,
} from '../types/clinic';
import type { SessionDocumentationPayload } from '../utils/sessionDocumentation';
import { apiFetch } from './apiClient';

export async function fetchPatientWeights(
  patientId: string
): Promise<WeightMeasurement[]> {
  const response = await apiFetch(
    `/api/patients/${encodeURIComponent(patientId)}/weights`
  );
  const data = (await response.json()) as {
    ok?: boolean;
    weights?: WeightMeasurement[];
    errorCode?: string;
    message?: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(
      data.message || data.errorCode || `Failed to load weight history (HTTP ${response.status})`
    );
  }
  return data.weights ?? [];
}

export async function createPatientWeight(
  patientId: string,
  payload: {
    weightKg: number;
    recordedDate: string;
    notes?: string;
    deviceId?: string;
  }
): Promise<WeightMeasurement> {
  const response = await apiFetch(
    `/api/patients/${encodeURIComponent(patientId)}/weights`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  const data = (await response.json()) as {
    ok?: boolean;
    measurement?: WeightMeasurement;
    errorCode?: string;
    message?: string;
  };
  if (!response.ok || !data.ok || !data.measurement) {
    throw new Error(
      data.message || data.errorCode || `Failed to record weight (HTTP ${response.status})`
    );
  }
  return data.measurement;
}

export async function correctPatientWeight(
  patientId: string,
  weightId: string,
  payload: {
    weightKg: number;
    recordedDate: string;
    reason: string;
    notes?: string;
    deviceId?: string;
  }
): Promise<{ corrected: WeightMeasurement; superseded: WeightMeasurement }> {
  const response = await apiFetch(
    `/api/patients/${encodeURIComponent(patientId)}/weights/${encodeURIComponent(weightId)}/correct`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  const data = (await response.json()) as {
    ok?: boolean;
    corrected?: WeightMeasurement;
    superseded?: WeightMeasurement;
    errorCode?: string;
    message?: string;
  };
  if (!response.ok || !data.ok || !data.corrected || !data.superseded) {
    throw new Error(
      data.message || data.errorCode || `Failed to correct weight (HTTP ${response.status})`
    );
  }
  return { corrected: data.corrected, superseded: data.superseded };
}

export async function saveSessionDocumentation(
  sessionId: string,
  payload: SessionDocumentationPayload & { deviceId?: string }
): Promise<{
  session: TreatmentSession;
  appointment: Appointment | null;
  plan: TreatmentPlan | null;
}> {
  const { deviceId, ...documentation } = payload;
  const response = await apiFetch(
    `/api/sessions/${encodeURIComponent(sessionId)}/documentation`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentation, deviceId }),
    }
  );
  const data = (await response.json()) as {
    ok?: boolean;
    session?: TreatmentSession;
    appointment?: Appointment | null;
    plan?: TreatmentPlan | null;
    errorCode?: string;
    message?: string;
  };
  if (!response.ok || !data.ok || !data.session) {
    throw new Error(
      data.message ||
        data.errorCode ||
        `Failed to save session documentation (HTTP ${response.status})`
    );
  }
  return {
    session: data.session,
    appointment: data.appointment ?? null,
    plan: data.plan ?? null,
  };
}
