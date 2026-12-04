import { requestInternalApiEnvelope } from "@/core/http/internal-api-client";
import type {
  CreateHotelRoomInput,
  HotelOpsPage,
  HotelRoomSummary,
  ListHotelRoomsQuery,
} from "@/features/hotel-ops/types/hotel-ops-contract";

export type OwnerRoomsListInput = Readonly<ListHotelRoomsQuery>;

export const ownerRoomsRepository = {
  async list(
    hotelId: string,
    input?: OwnerRoomsListInput,
    signal?: AbortSignal,
  ): Promise<HotelOpsPage<HotelRoomSummary>> {
    const params = new URLSearchParams();
    if (input?.page) params.set("page", String(input.page));
    if (input?.limit) params.set("limit", String(input.limit));
    if (input?.q?.trim()) params.set("q", input.q.trim());
    if (input?.status && input.status !== "all")
      params.set("status", input.status.toUpperCase());
    if (input?.floor && input.floor !== "all")
      params.set("floor", input.floor.trim());
    if (input?.type && input.type !== "all")
      params.set("type", input.type.trim());
    if (input?.vipOnly) params.set("vipOnly", "true");
    if (input?.roomTypeId) params.set("roomTypeId", input.roomTypeId);
    if (input?.qrStatus) params.set("qrStatus", input.qrStatus);
    if (input?.sortBy) params.set("sortBy", input.sortBy);
    if (input?.sortDirection) params.set("sortDirection", input.sortDirection);

    const qs = params.toString();
    const response = await requestInternalApiEnvelope<
      HotelOpsPage<HotelRoomSummary>
    >(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/rooms${qs ? `?${qs}` : ""}`,
      { method: "GET", signal },
    );
    return response.data;
  },

  async listAll(hotelId: string, input?: OwnerRoomsListInput, signal?: AbortSignal) {
    const limit = 100;
    const first = await ownerRoomsRepository.list(hotelId, { ...input, page: 1, limit }, signal);
    const rooms = new Map(first.items.map((room) => [room.id, room]));
    const totalPages = Math.ceil(first.total / limit);
    for (let page = 2; page <= totalPages; page++) {
      const next = await ownerRoomsRepository.list(hotelId, { ...input, page, limit }, signal);
      for (const room of next.items) rooms.set(room.id, room);
    }
    return [...rooms.values()];
  },

  async create(
    hotelId: string,
    input: CreateHotelRoomInput,
    signal?: AbortSignal,
  ): Promise<HotelRoomSummary> {
    const response = await requestInternalApiEnvelope<HotelRoomSummary>(
      `/api/owner/hotels/${encodeURIComponent(hotelId)}/rooms`,
      {
        method: "POST",
        body: input,
        signal,
      },
    );
    return response.data;
  },
};
