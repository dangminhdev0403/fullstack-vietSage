import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import { ownerRoomsRepository } from "@/features/hotel-ops/repositories/owner-rooms-repository";
import type {
  AssignCameraRoomsPayload,
  AssignCameraRoomsResponse,
  CameraEventsQuery,
  CameraLiveSessionResponse,
  CameraPhotoTicketResponse,
  CameraSummaryResponse,
  CameraTelegramRouteResponse,
  ConfiguredCamera,
} from "../types/camera-contract";

export const cameraRepository = {
  async getEventsSummary(
    hotelId: string,
    query?: CameraEventsQuery,
    signal?: AbortSignal,
  ): Promise<CameraSummaryResponse> {
    const params = new URLSearchParams();
    if (query?.from) params.set("from", query.from);
    if (query?.to) params.set("to", query.to);
    if (query?.roomId) params.set("roomId", query.roomId);
    if (query?.occupancyAtEvent) params.set("occupancyAtEvent", query.occupancyAtEvent);
    if (query?.eventOccupancy) params.set("eventOccupancy", query.eventOccupancy);
    if (query?.vacantEntryOnly) params.set("vacantEntryOnly", "true");
    if (query?.q) params.set("q", query.q);
    if (query?.page) params.set("page", String(query.page));
    if (query?.limit) params.set("limit", String(query.limit));

    const qs = params.toString();
    const response = await requestInternalApiEnvelope<CameraSummaryResponse>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/camera/events${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async listCameras(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<ConfiguredCamera[]> {
    const response = await requestInternalApiEnvelope<ConfiguredCamera[]>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/cameras`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async assignRooms(
    hotelId: string,
    payload: AssignCameraRoomsPayload,
    signal?: AbortSignal,
  ): Promise<AssignCameraRoomsResponse> {
    const response = await requestInternalApiEnvelope<AssignCameraRoomsResponse>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/cameras`,
      {
        method: "PATCH",
        body: payload,
        signal,
      },
    );
    return response.data;
  },

  async listRoomsForMapping(hotelId: string, signal?: AbortSignal) {
    const limit = 200;
    const first = await ownerRoomsRepository.list(hotelId, { page: 1, limit }, signal);
    const rooms = [...first.items];
    const totalPages = first.totalPages ?? Math.ceil(first.total / (first.limit || limit));
    for (let page = 2; page <= totalPages; page += 1) {
      const next = await ownerRoomsRepository.list(hotelId, { page, limit }, signal);
      rooms.push(...next.items);
    }
    return rooms.flatMap(({ id, roomNumber }) => roomNumber ? [{ id, roomNumber }] : []);
  },

  async createLiveSession(
    hotelId: string,
    cameraId: string,
    offerSdp: string,
    signal?: AbortSignal,
  ): Promise<CameraLiveSessionResponse> {
    const response = await requestInternalApiEnvelope<CameraLiveSessionResponse>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/cameras/${encodeURIComponent(cameraId)}/live-session`,
      {
        method: "POST",
        body: { offerSdp },
        signal,
      },
    );
    return response.data;
  },

  async getLiveSession(
    hotelId: string,
    cameraId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<CameraLiveSessionResponse> {
    const response = await requestInternalApiEnvelope<CameraLiveSessionResponse>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/cameras/${encodeURIComponent(cameraId)}/live-session?sessionId=${encodeURIComponent(sessionId)}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async renewLiveSession(
    hotelId: string,
    cameraId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<CameraLiveSessionResponse> {
    const response = await requestInternalApiEnvelope<CameraLiveSessionResponse>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/cameras/${encodeURIComponent(cameraId)}/live-session`,
      {
        method: "PATCH",
        body: { sessionId },
        signal,
      },
    );
    return response.data;
  },

  async closeLiveSession(
    hotelId: string,
    cameraId: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<{ success: boolean }> {
    const response = await requestInternalApiEnvelope<{ success: boolean }>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/cameras/${encodeURIComponent(cameraId)}/live-session?sessionId=${encodeURIComponent(sessionId)}`,
      { method: "DELETE", signal },
    );
    return response.data;
  },

  async createPhotoTicket(
    hotelId: string,
    eventId: string,
    signal?: AbortSignal,
  ): Promise<CameraPhotoTicketResponse> {
    const response = await requestInternalApiEnvelope<CameraPhotoTicketResponse>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/camera/events/${encodeURIComponent(eventId)}/photo-ticket`,
      { method: "POST", signal },
    );
    return response.data;
  },

  async getTelegramRoute(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<CameraTelegramRouteResponse> {
    const response = await requestInternalApiEnvelope<CameraTelegramRouteResponse>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/camera/telegram-route`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async saveTelegramRoute(
    hotelId: string,
    payload: { telegramChatId: string; isActive: boolean },
    signal?: AbortSignal,
  ): Promise<CameraTelegramRouteResponse> {
    const response = await requestInternalApiEnvelope<CameraTelegramRouteResponse>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/camera/telegram-route`,
      { method: "PUT", body: payload, signal },
    );
    return response.data;
  },

  async testTelegramRoute(
    hotelId: string,
    signal?: AbortSignal,
  ): Promise<{ success: boolean }> {
    const response = await requestInternalApiEnvelope<{ success: boolean }>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/camera/telegram-route/test`,
      { method: "POST", signal },
    );
    return response.data;
  },
};
