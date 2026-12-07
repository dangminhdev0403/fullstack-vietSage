import { unwrapApiEnvelope } from "@/core/http/api-envelope";
import { parseServiceCatalogSyncResponse } from "@/features/hotel-ops/service/service-catalog-sync-response";
import { HttpClient, type HttpQuery } from "@/core/http/http-client";
import type { GetHotelReportsQuery, HotelReportsData } from "@/features/hotel-reports/types/hotel-reports-contract";
import type {
  BulkReservationInput,
  BulkReservationResult,
  CreateHotelRequestEventInput,
  CreateHotelRoomInput,
  CreateHotelStayInput,
  CreateRoomBlockInput,
  CreateServiceCategoryInput,
  CreateServiceItemInput,
  HotelCheckInResult,
  HotelDashboard,
  HotelGuestRequest,
  HotelArrival,
  HotelArrivalGroup,
  HotelOpsPage,
  HotelRoomBlock,
  HotelRoomSummary,
  HotelRoomType,
  ReleaseRoomBlockResult,
  HotelRequestEvent,
  HotelReservationCheckInResult,
  HotelReservationInput,
  HotelServiceCategory,
  HotelServiceItem,
  HotelStaySummary,
  ListHotelRoomsQuery,
  ListHotelArrivalsQuery,
  ListHotelRequestsQuery,
  ListStayDeparturesQuery,
  ListServiceCategoriesQuery,
  ListServiceItemsQuery,
  StaffRequestListItem,
  StaffRequestSummaryResponse,
  StayDeparture,
  UpdateHotelRequestAssignmentInput,
  UpdateHotelRequestStatusInput,
  UpdateHotelRoomInput,
  UpdateServiceCategoryInput,
  UpdateServiceItemInput,
  GroupConfirmationData,
  ReservationConfirmationData,
  HotelConfirmationTemplateConfig,
  HotelPriorityAlertsResponse,
  RoomPlanResponse,
  UpdateReservationPlacementInput,
  UpdateReservationInput,
  BookingSourcePartnerItem,
  CreateBookingSourcePartnerInput,
  HotelStaffAssignmentItem,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import type {
  HousekeepingAssignmentScope,
  HousekeepingRoom,
  HousekeepingTask,
  HousekeepingTaskPage,
  HousekeepingTasksSummary,
} from "@/features/housekeeping/types/housekeeping-contract";

export type HotelOpsServiceOptions = {
  baseUrl: string;
  timeoutMs?: number;
};

type AuthRequestOptions = {
  accessToken?: string;
  accessTokenExpiresAt?: number | null;
};

function hotelPath(hotelId: string, suffix: string): string {
  return `/hotels/${encodeURIComponent(hotelId)}${suffix}`;
}

export class HotelOpsService {
  private readonly httpClient: HttpClient;

  constructor(options: HotelOpsServiceOptions) {
    this.httpClient = new HttpClient({
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
    });
  }

  async issueRequestRealtimeTicket(
    hotelId: string,
    accessToken?: string,
  ): Promise<{ ticket: string; expiresAt: string }> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, "/request-realtime-ticket"),
      accessToken,
    });
    return unwrapApiEnvelope<{ ticket: string; expiresAt: string }>(payload)
      .data;
  }

  async getDashboard(
    hotelId: string,
    options: AuthRequestOptions = {},
  ): Promise<HotelDashboard> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/dashboard"),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelDashboard>(payload).data;
  }

  async getReports(
    hotelId: string,
    options: { query?: GetHotelReportsQuery } & AuthRequestOptions = {},
  ): Promise<HotelReportsData> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/reports"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelReportsData>(payload).data;
  }

  async listRooms(
    hotelId: string,
    options: { query?: ListHotelRoomsQuery } & AuthRequestOptions = {},
  ): Promise<HotelOpsPage<HotelRoomSummary>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/rooms"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelOpsPage<HotelRoomSummary>>(payload).data;
  }

  async getPriorityAlerts(
    hotelId: string,
    options: AuthRequestOptions = {},
  ): Promise<HotelPriorityAlertsResponse> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/rooms/priority-alerts"),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelPriorityAlertsResponse>(payload).data;
  }

  async getHousekeepingScope(hotelId: string, options: AuthRequestOptions = {}): Promise<HousekeepingAssignmentScope> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/housekeeping/scope"),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HousekeepingAssignmentScope>(payload).data;
  }

  async getHousekeepingRoom(hotelId: string, roomId: string, options: AuthRequestOptions = {}): Promise<HousekeepingRoom> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/housekeeping/rooms/${encodeURIComponent(roomId)}`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HousekeepingRoom>(payload).data;
  }

  async getHousekeepingRoomByQr(qrCode: string, options: AuthRequestOptions = {}): Promise<HousekeepingRoom> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: `/hotels/housekeeping/rooms/by-qr/${encodeURIComponent(qrCode)}`,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HousekeepingRoom>(payload).data;
  }

  async listHousekeepingTasks(
    hotelId: string,
    options: { query?: Record<string, string | number | undefined> } & AuthRequestOptions = {},
  ): Promise<HousekeepingTaskPage> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/housekeeping/tasks"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HousekeepingTaskPage>(payload).data;
  }

  async getHousekeepingTasksSummary(
    hotelId: string,
    options: AuthRequestOptions = {},
  ): Promise<HousekeepingTasksSummary> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/housekeeping/tasks/summary"),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HousekeepingTasksSummary>(payload).data;
  }

  async getHousekeepingTask(
    hotelId: string,
    taskId: string,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HousekeepingTask> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/housekeeping/tasks/${encodeURIComponent(taskId)}`),
      accessToken,
      accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HousekeepingTask>(payload).data;
  }

  async createHousekeepingTask(
    hotelId: string,
    body: { roomId: string; priority?: "NORMAL" | "URGENT"; notes?: string },
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HousekeepingTask> {
    const payload = await this.httpClient.request<unknown, typeof body>({
      method: "POST",
      path: hotelPath(hotelId, "/housekeeping/tasks"),
      body,
      accessToken,
      accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HousekeepingTask>(payload).data;
  }

  async transitionHousekeepingTask(
    hotelId: string,
    taskId: string,
    action: "claim" | "start" | "block" | "complete" | "reopen",
    body: Record<string, unknown> = {},
    options: AuthRequestOptions = {},
  ): Promise<HousekeepingTask> {
    const payload = await this.httpClient.request<unknown, Record<string, unknown>>({
      method: "POST",
      path: hotelPath(hotelId, `/housekeeping/tasks/${encodeURIComponent(taskId)}/${action}`),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HousekeepingTask>(payload).data;
  }

  async listDepartures(hotelId: string, options: { query: ListStayDeparturesQuery } & AuthRequestOptions) {
    const payload = await this.httpClient.request<unknown>({
      method: "GET", path: hotelPath(hotelId, "/stay-departures"), query: options.query,
      accessToken: options.accessToken, accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HotelOpsPage<StayDeparture>>(payload).data;
  }

  async getDepartureRoom(hotelId: string, stayId: string, accessToken: string) {
    const payload = await this.httpClient.request<unknown>({
      method: "GET", path: hotelPath(hotelId, `/stay-departures/${encodeURIComponent(stayId)}/room`), accessToken,
    });
    return unwrapApiEnvelope<HotelRoomSummary>(payload).data;
  }

  async listArrivalGroups(
    hotelId: string,
    options: { query: Omit<ListHotelArrivalsQuery, "view" | "includeOverdue"> } & AuthRequestOptions,
  ): Promise<HotelOpsPage<HotelArrivalGroup>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/arrival-groups"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HotelOpsPage<HotelArrivalGroup>>(payload).data;
  }

  async listArrivals(
    hotelId: string,
    options: { query: ListHotelArrivalsQuery } & AuthRequestOptions,
  ): Promise<HotelOpsPage<HotelArrival>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/arrivals"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HotelOpsPage<HotelArrival>>(payload).data;
  }

  async createReservation(
    hotelId: string,
    body: HotelReservationInput,
    accessToken?: string,
  ): Promise<HotelArrival> {
    const payload = await this.httpClient.request<
      unknown,
      HotelReservationInput
    >({
      method: "POST",
      path: hotelPath(hotelId, "/reservations"),
      body,
      accessToken,
    });
    return unwrapApiEnvelope<HotelArrival>(payload).data;
  }

  async createBulkReservations(
    hotelId: string,
    body: BulkReservationInput,
    accessToken?: string,
  ): Promise<BulkReservationResult> {
    const payload = await this.httpClient.request<
      unknown,
      BulkReservationInput
    >({
      method: "POST",
      path: hotelPath(hotelId, "/reservations/bulk"),
      body,
      accessToken,
    });
    return unwrapApiEnvelope<BulkReservationResult>(payload).data;
  }

  async listBookingPartners(
    hotelId: string,
    query?: { category?: string; isActive?: boolean; q?: string },
    accessToken?: string,
  ): Promise<BookingSourcePartnerItem[]> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/booking-partners"),
      query,
      accessToken,
    });
    return unwrapApiEnvelope<BookingSourcePartnerItem[]>(payload).data;
  }

  async createBookingPartner(
    hotelId: string,
    body: CreateBookingSourcePartnerInput,
    accessToken?: string,
  ): Promise<BookingSourcePartnerItem> {
    const payload = await this.httpClient.request<
      unknown,
      CreateBookingSourcePartnerInput
    >({
      method: "POST",
      path: hotelPath(hotelId, "/booking-partners"),
      body,
      accessToken,
    });
    return unwrapApiEnvelope<BookingSourcePartnerItem>(payload).data;
  }

  async listStaffAssignments(
    hotelId: string,
    query?: { page?: number; limit?: number; status?: string },
    accessToken?: string,
  ): Promise<HotelOpsPage<HotelStaffAssignmentItem>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/staff-assignments"),
      query,
      accessToken,
    });
    return unwrapApiEnvelope<HotelOpsPage<HotelStaffAssignmentItem>>(payload).data;
  }

  async assignReservationRoom(
    hotelId: string,
    reservationId: string,
    body: {
      roomId: string;
      nightlyRateSnapshot?: number;
      expectedUpdatedAt?: string;
      expectedRoomId?: string | null;
    },
    accessToken?: string,
  ): Promise<HotelArrival> {
    const payload = await this.httpClient.request<unknown, typeof body>({
      method: "PUT",
      path: hotelPath(
        hotelId,
        `/reservations/${encodeURIComponent(reservationId)}/room`,
      ),
      body,
      accessToken,
    });
    return unwrapApiEnvelope<HotelArrival>(payload).data;
  }

  async checkInReservation(
    hotelId: string,
    reservationId: string,
    body?: unknown,
    accessToken?: string,
  ): Promise<HotelReservationCheckInResult> {
    const payload = await this.httpClient.request<unknown, unknown>({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/reservations/${encodeURIComponent(reservationId)}/check-in`,
      ),
      body: body ?? {},
      accessToken,
    });
    return unwrapApiEnvelope<HotelReservationCheckInResult>(payload).data;
  }

  async cancelReservation(
    hotelId: string,
    reservationId: string,
    body?: { reason?: string },
    accessToken?: string,
  ): Promise<HotelArrival> {
    const payload = await this.httpClient.request<unknown, unknown>({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/reservations/${encodeURIComponent(reservationId)}/cancel`,
      ),
      body: body ?? {},
      accessToken,
    });
    return unwrapApiEnvelope<HotelArrival>(payload).data;
  }

  async markNoShowReservation(
    hotelId: string,
    reservationId: string,
    body?: { reason?: string },
    accessToken?: string,
  ): Promise<HotelArrival> {
    const payload = await this.httpClient.request<unknown, unknown>({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/reservations/${encodeURIComponent(reservationId)}/no-show`,
      ),
      body: body ?? {},
      accessToken,
    });
    return unwrapApiEnvelope<HotelArrival>(payload).data;
  }

  async listRoomTypes(
    hotelId: string,
    accessToken?: string,
  ): Promise<{ items: HotelRoomType[] }> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/room-types"),
      accessToken,
    });
    return unwrapApiEnvelope<{ items: HotelRoomType[] }>(payload).data;
  }

  async createRoomType(
    hotelId: string,
    body: { name: string; basePrice: number; maxOccupancy?: number | null },
    accessToken?: string,
  ): Promise<HotelRoomType & { created: boolean }> {
    const payload = await this.httpClient.request<unknown, typeof body>({
      method: "POST",
      path: hotelPath(hotelId, "/room-types"),
      body,
      accessToken,
    });
    return unwrapApiEnvelope<HotelRoomType & { created: boolean }>(payload)
      .data;
  }

  async updateRoomTypePrice(
    hotelId: string,
    roomTypeId: string,
    body: { basePrice?: number; maxOccupancy?: number | null },
    accessToken?: string,
  ): Promise<HotelRoomType> {
    const payload = await this.httpClient.request<unknown, typeof body>({
      method: "PATCH",
      path: hotelPath(
        hotelId,
        `/room-types/${encodeURIComponent(roomTypeId)}/price`,
      ),
      body,
      accessToken,
    });
    return unwrapApiEnvelope<HotelRoomType>(payload).data;
  }

  async createRoom(
    hotelId: string,
    body: CreateHotelRoomInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelRoomSummary> {
    const payload = await this.httpClient.request<
      unknown,
      CreateHotelRoomInput
    >({
      method: "POST",
      path: hotelPath(hotelId, "/rooms"),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelRoomSummary>(payload).data;
  }

  async updateRoom(
    hotelId: string,
    roomId: string,
    body: UpdateHotelRoomInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelRoomSummary> {
    const payload = await this.httpClient.request<
      unknown,
      UpdateHotelRoomInput
    >({
      method: "PATCH",
      path: hotelPath(hotelId, `/rooms/${encodeURIComponent(roomId)}`),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelRoomSummary>(payload).data;
  }

  async updateRoomStatus(
    hotelId: string,
    roomId: string,
    status: string,
    expectedUpdatedAt: string,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelRoomSummary> {
    const payload = await this.httpClient.request<
      unknown,
      { status: string; expectedUpdatedAt: string }
    >({
      method: "PATCH",
      path: hotelPath(hotelId, `/rooms/${encodeURIComponent(roomId)}/status`),
      body: { status, expectedUpdatedAt },
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelRoomSummary>(payload).data;
  }

  async listRoomBlocks(
    hotelId: string,
    roomId: string,
    query?: { from?: string; to?: string },
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<{ items: HotelRoomBlock[] }> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/rooms/${encodeURIComponent(roomId)}/blocks`),
      query: query as HttpQuery,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<{ items: HotelRoomBlock[] }>(payload).data;
  }

  async createRoomBlock(
    hotelId: string,
    roomId: string,
    body: CreateRoomBlockInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelRoomBlock> {
    const payload = await this.httpClient.request<unknown, CreateRoomBlockInput>({
      method: "POST",
      path: hotelPath(hotelId, `/rooms/${encodeURIComponent(roomId)}/blocks`),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelRoomBlock>(payload).data;
  }

  async releaseRoomBlock(
    hotelId: string,
    roomId: string,
    blockId: string,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<ReleaseRoomBlockResult> {
    const payload = await this.httpClient.request<unknown>({
      method: "DELETE",
      path: hotelPath(
        hotelId,
        `/rooms/${encodeURIComponent(roomId)}/blocks/${encodeURIComponent(blockId)}`,
      ),
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<ReleaseRoomBlockResult>(payload).data;
  }

  async markRoomReady(
    hotelId: string,
    roomId: string,
    expectedUpdatedAt: string,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelRoomSummary> {
    const payload = await this.httpClient.request<
      unknown,
      { expectedUpdatedAt: string }
    >({
      method: "PATCH",
      path: hotelPath(hotelId, `/rooms/${encodeURIComponent(roomId)}/ready`),
      body: { expectedUpdatedAt },
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelRoomSummary>(payload).data;
  }

  async rotateRoomQr(
    hotelId: string,
    roomId: string,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelRoomSummary> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/rooms/${encodeURIComponent(roomId)}/qr/rotate`,
      ),
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelRoomSummary>(payload).data;
  }

  async setRoomQrActive(
    hotelId: string,
    roomId: string,
    active: boolean,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelRoomSummary> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/rooms/${encodeURIComponent(roomId)}/qr/${active ? "activate" : "deactivate"}`,
      ),
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelRoomSummary>(payload).data;
  }

  async createStay(
    hotelId: string,
    body: CreateHotelStayInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelStaySummary> {
    const payload = await this.httpClient.request<
      unknown,
      CreateHotelStayInput
    >({
      method: "POST",
      path: hotelPath(hotelId, "/stays"),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelStaySummary>(payload).data;
  }

  async checkInStay(
    hotelId: string,
    stayId: string,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelStaySummary> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, `/stays/${encodeURIComponent(stayId)}/check-in`),
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelStaySummary>(payload).data;
  }

  async createAndCheckInStay(
    hotelId: string,
    body: CreateHotelStayInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelCheckInResult> {
    const payload = await this.httpClient.request<
      unknown,
      CreateHotelStayInput
    >({
      method: "POST",
      path: hotelPath(hotelId, "/stays/check-in"),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelCheckInResult>(payload).data;
  }

  async checkOutStay(
    hotelId: string,
    stayId: string,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
    body?: {
      nextRoomStatus?: "PROCESSING" | "MAINTENANCE";
      cleaningPriority?: "NORMAL" | "URGENT";
      notes?: string;
      effectiveCheckOutAt?: string;
    },
  ): Promise<HotelStaySummary> {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/stays/${encodeURIComponent(stayId)}/check-out`,
      ),
      ...(body ? { body } : {}),
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelStaySummary>(payload).data;
  }

  async updateStay(
    hotelId: string,
    stayId: string,
    body: {
      plannedCheckOutAt?: string;
      guestDisplayName?: string;
      guestPhone?: string;
      nightlyRateSnapshot?: number;
      expectedUpdatedAt?: string;
    },
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelStaySummary> {
    const payload = await this.httpClient.request<unknown>({
      method: "PATCH",
      path: hotelPath(hotelId, `/stays/${encodeURIComponent(stayId)}`),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelStaySummary>(payload).data;
  }

  async syncServiceCatalogFromGoogleSheets(
    hotelId: string,
    body?: unknown,
    options: AuthRequestOptions = {},
  ) {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, "/service-catalog/sync"),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return parseServiceCatalogSyncResponse(payload);
  }

  async previewServiceCatalogImport(
    hotelId: string,
    body: { spreadsheetUrl: string; mode?: string },
    options: AuthRequestOptions = {},
  ) {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, "/service-catalog/import/preview"),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope(payload).data;
  }

  async commitServiceCatalogImport(
    hotelId: string,
    body: { spreadsheetUrl: string; expectedHash: string; mode?: string },
    options: AuthRequestOptions = {},
  ) {
    const payload = await this.httpClient.request<unknown>({
      method: "POST",
      path: hotelPath(hotelId, "/service-catalog/import/commit"),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope(payload).data;
  }

  async getHotel(
    hotelId: string,
    accessToken?: string,
  ): Promise<{ id: string; googleSheetId?: string | null }> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, ""),
      accessToken,
    });
    return unwrapApiEnvelope<{ id: string; googleSheetId?: string | null }>(
      payload,
    ).data;
  }

  async listServiceCategories(
    hotelId: string,
    options: { query?: ListServiceCategoriesQuery } & AuthRequestOptions = {},
  ): Promise<HotelOpsPage<HotelServiceCategory>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/service-categories"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelOpsPage<HotelServiceCategory>>(payload).data;
  }

  async createServiceCategory(
    hotelId: string,
    body: CreateServiceCategoryInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelServiceCategory> {
    const payload = await this.httpClient.request<
      unknown,
      CreateServiceCategoryInput
    >({
      method: "POST",
      path: hotelPath(hotelId, "/service-categories"),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelServiceCategory>(payload).data;
  }

  async updateServiceCategory(
    hotelId: string,
    categoryId: string,
    body: UpdateServiceCategoryInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelServiceCategory> {
    const payload = await this.httpClient.request<
      unknown,
      UpdateServiceCategoryInput
    >({
      method: "PATCH",
      path: hotelPath(
        hotelId,
        `/service-categories/${encodeURIComponent(categoryId)}`,
      ),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelServiceCategory>(payload).data;
  }

  async listServiceItems(
    hotelId: string,
    options: { query?: ListServiceItemsQuery } & AuthRequestOptions = {},
  ): Promise<HotelOpsPage<HotelServiceItem>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/service-items"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelOpsPage<HotelServiceItem>>(payload).data;
  }

  async createServiceItem(
    hotelId: string,
    body: CreateServiceItemInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelServiceItem> {
    const payload = await this.httpClient.request<
      unknown,
      CreateServiceItemInput
    >({
      method: "POST",
      path: hotelPath(hotelId, "/service-items"),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelServiceItem>(payload).data;
  }

  async updateServiceItem(
    hotelId: string,
    itemId: string,
    body: UpdateServiceItemInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelServiceItem> {
    const payload = await this.httpClient.request<
      unknown,
      UpdateServiceItemInput
    >({
      method: "PATCH",
      path: hotelPath(hotelId, `/service-items/${encodeURIComponent(itemId)}`),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelServiceItem>(payload).data;
  }

  async listRequests(
    hotelId: string,
    options: { query?: ListHotelRequestsQuery } & AuthRequestOptions = {},
  ): Promise<HotelOpsPage<StaffRequestListItem>> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/requests"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelOpsPage<StaffRequestListItem>>(payload).data;
  }

  async getRequestsSummary(
    hotelId: string,
    options: {
      query?: Pick<
        ListHotelRequestsQuery,
        "q" | "roomNumber" | "serviceItemId" | "priority" | "assignedToUserId"
      >;
    } & AuthRequestOptions = {},
  ): Promise<StaffRequestSummaryResponse> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/requests/summary"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<StaffRequestSummaryResponse>(payload).data;
  }

  async getRequest(
    hotelId: string,
    requestId: string,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelGuestRequest> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/requests/${encodeURIComponent(requestId)}`),
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelGuestRequest>(payload).data;
  }

  async updateRequestStatus(
    hotelId: string,
    requestId: string,
    body: UpdateHotelRequestStatusInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelGuestRequest> {
    const payload = await this.httpClient.request<
      unknown,
      UpdateHotelRequestStatusInput
    >({
      method: "PATCH",
      path: hotelPath(
        hotelId,
        `/requests/${encodeURIComponent(requestId)}/status`,
      ),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelGuestRequest>(payload).data;
  }

  async updateRequestAssignment(
    hotelId: string,
    requestId: string,
    body: UpdateHotelRequestAssignmentInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelGuestRequest> {
    const payload = await this.httpClient.request<
      unknown,
      UpdateHotelRequestAssignmentInput
    >({
      method: "PATCH",
      path: hotelPath(
        hotelId,
        `/requests/${encodeURIComponent(requestId)}/assignment`,
      ),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelGuestRequest>(payload).data;
  }

  async createRequestEvent(
    hotelId: string,
    requestId: string,
    body: CreateHotelRequestEventInput,
    accessToken?: string,
    accessTokenExpiresAt?: number | null,
  ): Promise<HotelRequestEvent> {
    const payload = await this.httpClient.request<
      unknown,
      CreateHotelRequestEventInput
    >({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/requests/${encodeURIComponent(requestId)}/events`,
      ),
      body,
      accessToken,
      accessTokenExpiresAt,
    });

    return unwrapApiEnvelope<HotelRequestEvent>(payload).data;
  }

  async listMessageThreads(
    hotelId: string,
    options: {
      query?: { cursor?: string; limit?: number; q?: string };
    } & AuthRequestOptions = {},
  ) {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/messages"),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async getMessageThread(
    hotelId: string,
    threadId: string,
    options: {
      query?: { page?: number; limit?: number; before?: string };
    } & AuthRequestOptions = {},
  ) {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/messages/${encodeURIComponent(threadId)}`),
      query: options.query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async replyMessageThread(
    hotelId: string,
    threadId: string,
    body: string,
    accessToken?: string,
  ) {
    const payload = await this.httpClient.request<unknown, { body: string }>({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/messages/${encodeURIComponent(threadId)}/reply`,
      ),
      body: { body },
      accessToken,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async markMessageThreadRead(
    hotelId: string,
    threadId: string,
    readThroughMessageId: string,
    accessToken?: string,
  ) {
    const payload = await this.httpClient.request<
      unknown,
      { readThroughMessageId: string }
    >({
      method: "POST",
      path: hotelPath(
        hotelId,
        `/messages/${encodeURIComponent(threadId)}/read`,
      ),
      body: { readThroughMessageId },
      accessToken,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async getMessageUnreadSummary(
    hotelId: string,
    options: AuthRequestOptions = {},
  ): Promise<{ unreadCount: number }> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/messages/unread-summary"),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<{ unreadCount: number }>(payload).data;
  }

  async getRoomPlan(
    hotelId: string,
    query: { from: string; to: string },
    options: AuthRequestOptions = {},
  ): Promise<RoomPlanResponse> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/room-plan"),
      query: query as HttpQuery,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<RoomPlanResponse>(payload).data;
  }

  async updateReservationPlacement(
    hotelId: string,
    reservationId: string,
    body: UpdateReservationPlacementInput,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown, UpdateReservationPlacementInput>({
      method: "PUT",
      path: hotelPath(hotelId, `/reservations/${encodeURIComponent(reservationId)}/placement`),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async updateReservationDates(
    hotelId: string,
    reservationId: string,
    body: {
      startDate?: string;
      endDate?: string;
      plannedCheckInAt?: string;
      plannedCheckOutAt?: string;
      expectedUpdatedAt: string;
    },
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown>({
      method: "PATCH",
      path: hotelPath(hotelId, `/reservations/${encodeURIComponent(reservationId)}/dates`),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async updateReservation(
    hotelId: string,
    reservationId: string,
    body: UpdateReservationInput,
    options: AuthRequestOptions = {},
  ): Promise<HotelArrival> {
    const payload = await this.httpClient.request<HotelArrival>({
      method: "PATCH",
      path: hotelPath(hotelId, `/reservations/${encodeURIComponent(reservationId)}`),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HotelArrival>(payload).data;
  }

  async getReservation(
    hotelId: string,
    reservationId: string,
    options: AuthRequestOptions = {},
  ): Promise<HotelArrival> {
    const payload = await this.httpClient.request<HotelArrival>({
      method: "GET",
      path: hotelPath(hotelId, `/reservations/${encodeURIComponent(reservationId)}`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HotelArrival>(payload).data;
  }

  async getReservationConfirmation(
    hotelId: string,
    reservationId: string,
    options: AuthRequestOptions = {},
  ): Promise<ReservationConfirmationData> {
    const payload = await this.httpClient.request<ReservationConfirmationData>({
      method: "GET",
      path: hotelPath(hotelId, `/reservations/${encodeURIComponent(reservationId)}/confirmation`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<ReservationConfirmationData>(payload).data;
  }

  async getGroupConfirmation(
    hotelId: string,
    groupCode: string,
    options: AuthRequestOptions & { lang?: string } = {},
  ): Promise<GroupConfirmationData> {
    const payload = await this.httpClient.request<GroupConfirmationData>({
      method: "GET",
      path: hotelPath(hotelId, `/reservations/groups/${encodeURIComponent(groupCode)}/confirmation`),
      query: options.lang ? { lang: options.lang } : undefined,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<GroupConfirmationData>(payload).data;
  }

  async getConfirmationTemplate(
    hotelId: string,
    options: AuthRequestOptions = {},
  ): Promise<HotelConfirmationTemplateConfig | null> {
    const payload = await this.httpClient.request<HotelConfirmationTemplateConfig | null>({
      method: "GET",
      path: hotelPath(hotelId, "/reservations/confirmation-template"),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HotelConfirmationTemplateConfig | null>(payload).data;
  }

  async upsertConfirmationTemplate(
    hotelId: string,
    body: Partial<HotelConfirmationTemplateConfig>,
    options: AuthRequestOptions = {},
  ): Promise<HotelConfirmationTemplateConfig> {
    const payload = await this.httpClient.request<HotelConfirmationTemplateConfig>({
      method: "PUT",
      path: hotelPath(hotelId, "/reservations/confirmation-template"),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<HotelConfirmationTemplateConfig>(payload).data;
  }

  async getGroupDetails(
    hotelId: string,
    groupCode: string,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/reservations/groups/${encodeURIComponent(groupCode)}`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async updateGroupSharedFields(
    hotelId: string,
    groupCode: string,
    body: Record<string, unknown>,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown, Record<string, unknown>>({
      method: "PATCH",
      path: hotelPath(hotelId, `/reservations/groups/${encodeURIComponent(groupCode)}`),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async listBookingPayments(
    hotelId: string,
    query?: Record<string, string | number | undefined>,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/billing/booking-payments"),
      query,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async recordBookingPayment(
    hotelId: string,
    body: Record<string, unknown>,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown, Record<string, unknown>>({
      method: "POST",
      path: hotelPath(hotelId, "/billing/booking-payments"),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async listReceivables(
    hotelId: string,
    query?: Record<string, string | number | undefined>,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/billing/receivables"),
      query,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async getReceivable(hotelId: string, receivableId: string, options: AuthRequestOptions = {}): Promise<unknown> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, `/billing/receivables/${encodeURIComponent(receivableId)}`),
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async getCashMovements(
    hotelId: string,
    query?: Record<string, string | number | undefined>,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown>({
      method: "GET",
      path: hotelPath(hotelId, "/billing/cash-movements"),
      query,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async transferStayToReceivable(
    hotelId: string,
    stayId: string,
    body: Record<string, unknown>,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown, Record<string, unknown>>({
      method: "POST",
      path: hotelPath(hotelId, `/billing/stays/${encodeURIComponent(stayId)}/transfer-to-receivable`),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }

  async collectReceivable(
    hotelId: string,
    receivableId: string,
    body: Record<string, unknown>,
    options: AuthRequestOptions = {},
  ): Promise<unknown> {
    const payload = await this.httpClient.request<unknown, Record<string, unknown>>({
      method: "POST",
      path: hotelPath(hotelId, `/billing/receivables/${encodeURIComponent(receivableId)}/collect`),
      body,
      accessToken: options.accessToken,
      accessTokenExpiresAt: options.accessTokenExpiresAt,
    });
    return unwrapApiEnvelope<unknown>(payload).data;
  }
}

export function createHotelOpsService(
  options: HotelOpsServiceOptions,
): HotelOpsService {
  return new HotelOpsService(options);
}
