import type { CameraPhotoFetchResult } from "./types/camera-contract";

export const PRODUCTION_CAMERA_STATION_PORT = 8765;
export const DEV_CAMERA_STATION_PORT = 18765;
export const DEFAULT_CAMERA_STATION_PORT = PRODUCTION_CAMERA_STATION_PORT;

export function isLocalDevEnvironment(): boolean {
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    return (
      host === "vietsage.localhost" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.endsWith(".localhost")
    );
  }
  return process.env.NODE_ENV !== "production";
}

export function resolveCameraStationLoopbackUrl(
  port?: number | string | null,
  options?: { isDev?: boolean },
): string {
  const isDev = options?.isDev ?? isLocalDevEnvironment();
  let resolvedPort = isDev ? DEV_CAMERA_STATION_PORT : PRODUCTION_CAMERA_STATION_PORT;

  const envPort = process.env.NEXT_PUBLIC_CAMERA_STATION_PORT || process.env.NEXT_PUBLIC_STATION_PORT;
  if (port) {
    const num = typeof port === "string" ? Number.parseInt(port, 10) : port;
    if (Number.isInteger(num) && num >= 1024 && num <= 65535) {
      resolvedPort = num;
    }
  } else if (envPort) {
    const num = Number.parseInt(envPort, 10);
    if (Number.isInteger(num) && num >= 1024 && num <= 65535) {
      resolvedPort = num;
    }
  }
  return `http://127.0.0.1:${resolvedPort}/api/camera/event-photo`;
}

export async function fetchCameraEventPhotoFromStation(
  ticket: string,
  options?: {
    port?: number | string | null;
    signal?: AbortSignal;
    isDev?: boolean;
  },
): Promise<CameraPhotoFetchResult> {
  const url = resolveCameraStationLoopbackUrl(options?.port, { isDev: options?.isDev });

  let response: Response;
  try {
    const requestInit: RequestInit & { targetAddressSpace?: string } = {
      method: "POST",
      cache: "no-store",
      headers: {
        Accept: "image/jpeg, application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ticket }),
      signal: options?.signal,
      targetAddressSpace: "loopback",
    };
    response = await fetch(url, requestInit as RequestInit);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }
    return {
      status: "STATION_UNREACHABLE",
      message:
        "Không thể kết nối đến Trạm lễ tân trên máy tính này (127.0.0.1). Vui lòng kiểm tra app Trạm lễ tân.",
    };
  }

  if (response.status === 404) {
    return {
      status: "NOT_FOUND",
      message: "Không tìm thấy ảnh sự kiện trên máy trạm (ảnh chưa được chụp hoặc đã hết hạn lưu trữ).",
    };
  }

  if (response.status === 401 || response.status === 403) {
    return {
      status: "DENIED",
      message: "Từ chối quyền truy cập ảnh hoặc vé xem ảnh không hợp lệ / đã hết hạn.",
    };
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const message =
      payload && typeof payload === "object" && "message" in payload
        ? String((payload as { message: unknown }).message)
        : "Không thể tải ảnh sự kiện từ trạm lễ tân";
    return {
      status: "ERROR",
      message,
    };
  }

  try {
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    return {
      status: "SUCCESS",
      objectUrl,
    };
  } catch {
    return {
      status: "ERROR",
      message: "Dữ liệu ảnh trả về không hợp lệ",
    };
  }
}
