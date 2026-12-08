import "server-only";

import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";
import type { paths } from "@/generated/openapi/v1";

export type PersistentWorkstationError = Error & {
  status: number;
  isNetworkError: boolean;
};

async function request<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${getBackendApiBaseUrl()}${path}`, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
      headers: { Accept: "application/json", ...init.headers },
    });
  } catch {
    const error = new Error("Không thể kết nối đến dịch vụ xác thực máy quét") as PersistentWorkstationError;
    error.status = 503;
    error.isNetworkError = true;
    throw error;
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const backendMessage =
      payload && typeof payload === "object" && "message" in payload
        ? String((payload as { message: unknown }).message)
        : "Yêu cầu trạm sinh trắc học thất bại";
    const error = new Error(backendMessage) as PersistentWorkstationError;
    error.status = response.status;
    error.isNetworkError = response.status >= 500;
    throw error;
  }
  return unwrapApiEnvelope<T>(payload).data;
}

export function enrollPersistentWorkstation(code: string, verifier: string) {
  return request<{ token: string; hotelId: string; workstationId: string }>("/biometric-workstations/enroll", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, verifier }),
  });
}

export function authenticatePersistentWorkstation(token: string) {
  return request<{ id: string; hotelId: string; enabledFeatures?: string[] }>("/biometric-workstations/authenticate", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
}

type StationServiceAlerts =
  paths["/biometric-workstations/service-alerts"]["get"]["responses"][200]["content"]["application/json"];

export function fetchStationServiceAlerts(token: string, searchParams: URLSearchParams) {
  return request<StationServiceAlerts>(`/biometric-workstations/service-alerts?${searchParams}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function revokeCurrentPersistentWorkstation(token: string) {
  return request<{ revoked: boolean }>("/biometric-workstations/current", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function issuePersistentPairing(hotelId: string, operatorToken: string, challenge: string) {
  return request<{ code: string; expiresAt: number }>(`/hotels/${encodeURIComponent(hotelId)}/biometric-workstations/pairing`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${operatorToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ challenge }),
  });
}

export function persistentWorkstationStatus(hotelId: string, operatorToken: string) {
  return request<{
    online: boolean;
    bound: boolean;
    linkedBy?: { email: string; roleName: string };
  }>(`/hotels/${encodeURIComponent(hotelId)}/biometric-workstations/status`, {
    method: "GET",
    headers: { Authorization: `Bearer ${operatorToken}` },
  });
}

export function disconnectPersistentWorkstations(hotelId: string, operatorToken: string) {
  return request<{ disconnected: true; revoked: number }>(`/hotels/${encodeURIComponent(hotelId)}/biometric-workstations`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${operatorToken}` },
  });
}

export type LiveCameraSessionItem = {
  sessionId: string;
  cameraCode: string;
  offerSdp: string;
  expiresAt: string;
};

export async function fetchStationLiveCameraSessions(token: string): Promise<LiveCameraSessionItem[] | null> {
  try {
    const res = await request<{ liveCameraSessions: LiveCameraSessionItem[] }>("/camera-live/station/sessions", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
    return Array.isArray(res?.liveCameraSessions) ? res.liveCameraSessions : null;
  } catch (error) {
    const status = (error as Partial<PersistentWorkstationError> | null)?.status;
    return status === 401 || status === 403 ? [] : null;
  }
}
