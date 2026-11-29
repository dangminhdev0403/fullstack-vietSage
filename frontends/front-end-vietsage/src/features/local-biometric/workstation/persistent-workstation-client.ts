import "server-only";

import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { getBackendApiBaseUrl } from "@/core/http/backend-api-config";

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

export function pairPersistentWorkstation(code: string) {
  return request<{ token: string; hotelId: string }>("/biometric-workstations/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
}

export function enrollPersistentWorkstation(code: string, verifier: string) {
  return request<{ token: string; hotelId: string; workstationId: string }>("/biometric-workstations/enroll", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, verifier }),
  });
}

export function authenticatePersistentWorkstation(token: string) {
  return request<{ id: string; hotelId: string }>("/biometric-workstations/authenticate", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function revokeCurrentPersistentWorkstation(token: string) {
  return request<{ revoked: boolean }>("/biometric-workstations/current", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function issuePersistentPairing(hotelId: string, operatorToken: string, challenge?: string) {
  return request<{ code: string; expiresAt: number }>(`/hotels/${encodeURIComponent(hotelId)}/biometric-workstations/pairing`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${operatorToken}`,
      ...(challenge ? { "Content-Type": "application/json" } : {}),
    },
    body: challenge ? JSON.stringify({ challenge }) : undefined,
  });
}

export function persistentWorkstationStatus(hotelId: string, operatorToken: string) {
  return request<{ online: boolean; bound: boolean }>(`/hotels/${encodeURIComponent(hotelId)}/biometric-workstations/status`, {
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
