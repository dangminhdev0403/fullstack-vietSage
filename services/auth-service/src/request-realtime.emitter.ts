import { randomUUID } from "node:crypto";
import type { Server } from "socket.io";

const OWNER_ROOM_PREFIX = "owner:hotel:";
const GUEST_SESSION_ROOM_PREFIX = "guest-session:";
const GUEST_STAY_ROOM_PREFIX = "guest-stay:";

const SERVICE_TENANT_ROOM_PREFIX = "service-tenant:";

export type ExternalServiceOrderItemPayload = {
  serviceId: string;
  serviceName: string;
  quantity: number;
  unitPrice: number | string;
  partnerSubtotal?: number | string;
  hotelServiceFeeAmount?: number | string;
  customerTotalAmount?: number | string;
};

export type HousekeepingTaskPayload = {
  eventId?: string;
  hotelId: string;
  taskId: string;
  roomId?: string | null;
  roomNumber?: string | null;
  taskType?: string | null;
  status?: string;
  previousStatus?: string | null;
  assignedStaffId?: string | null;
  assignedStaffName?: string | null;
  assignedToStaffId?: string | null;
  assignedToStaffName?: string | null;
  priority?: string | null;
  note?: string | null;
  notes?: string | null;
  reason?: string | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
  metadata?: Record<string, unknown> | null;
  [key: string]: unknown;
};

export type ExternalServiceOrderPayload = {
  eventId?: string;
  orderId: string;
  orderNumber: string;
  hotelId: string;
  stayId: string;
  roomId?: string | null;
  roomNumber?: string | null;
  guestDisplayName?: string | null;
  serviceTenantId: string;
  serviceTenantName?: string | null;
  serviceId: string;
  serviceName: string;
  status?: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  actorType?: string | null;
  note?: string | null;
  hotelStatus?: string | null;
  voucherNumber?: string | null;
  quantity?: number;
  unitPrice?: number | string;
  pricingUnit?: string | null;
  partnerSubtotal?: number | string;
  hotelServiceFeeAmount?: number | string;
  customerTotalAmount?: number | string;
  totalAmount?: number | string;
  currency?: string;
  guestNote?: string | null;
  serviceMode?: string;
  createdAt?: string;
  updatedAt?: string;
  version?: number;
  items?: ExternalServiceOrderItemPayload[];
};

export type MobileIntakeGuestItem = {
  displayName?: string;
  identityNumber?: string;
  dateOfBirth?: string;
  gender?: string;
  nationality?: string;
  residencePlace?: string;
  identityIssueDate?: string;
  identityExpiryDate?: string;
  race?: string;
  documentKind?: "cccd" | "cmnd" | "passport" | "visa" | "other";
  missingBcaFields: Array<"displayName" | "identityNumber" | "dateOfBirth">;
};

export type MobileIntakeReceivedEvent = {
  eventId: string;
  transferId: string;
  hotelId: string;
  senderUserId: string;
  senderEmail?: string;
  deviceName?: string | null;
  scope: "SELF" | "HOTEL_DESK";
  capturedAt: string;
  guests: MobileIntakeGuestItem[];
};

type MobileIntakeTargetRecord = {
  socketId: string;
  hotelId: string;
  userId: string;
  targetLabel: string | null;
  targetContext: string | null;
  updatedAt: number;
};

export class RequestRealtimeEmitter {
  private static serverRef: Server | null = null;
  private static readonly mobileIntakeTargets = new Map<string, MobileIntakeTargetRecord>();
  private static lastMobileIntakeTimestamp = 0;

  static bind(server: Server) {
    this.serverRef = server;
    this.clearMobileIntakeTargets();
  }

  static emitGuestRequestCreated(input: {
    hotelId: string;
    sessionId: string;
    roomId?: string;
    ownerRequest: unknown;
    guestRequest: unknown;
  }) {
    this.serverRef?.to(this.ownerHotelRoom(input.hotelId)).emit("guest_request.created", {
      request: input.ownerRequest,
    });
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("guest_request.created", {
          request: input.ownerRequest,
        });
    }
    this.serverRef?.to(this.guestSessionRoom(input.sessionId)).emit("guest_request.created", {
      request: input.guestRequest,
    });
  }

  static emitGuestRequestUpdated(input: {
    hotelId: string;
    sessionId?: string | null;
    roomId?: string;
    ownerRequest: unknown;
    guestRequest?: unknown;
  }) {
    this.serverRef?.to(this.ownerHotelRoom(input.hotelId)).emit("guest_request.updated", {
      request: input.ownerRequest,
    });
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("guest_request.updated", {
          request: input.ownerRequest,
        });
    }
    if (input.sessionId && input.guestRequest !== undefined) {
      this.serverRef?.to(this.guestSessionRoom(input.sessionId)).emit("guest_request.updated", {
        request: input.guestRequest,
      });
    }
  }

  static emitGuestMessageCreated(input: {
    eventId: string;
    messageId: string;
    hotelId: string;
    stayId: string;
    roomId?: string;
    threadId: string;
    thread: unknown;
    message: unknown;
  }) {
    const payload = {
      eventId: input.eventId,
      messageId: input.messageId,
      hotelId: input.hotelId,
      stayId: input.stayId,
      roomId: input.roomId,
      threadId: input.threadId,
      thread: input.thread,
      message: input.message,
    };
    this.serverRef?.to(this.ownerHotelRoom(input.hotelId)).emit("guest_message.created", payload);
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("guest_message.created", payload);
    }
    this.serverRef?.to(this.guestStayRoom(input.stayId)).emit("guest_message.created", payload);
  }

  static emitConversationClosed(input: {
    eventId?: string;
    hotelId: string;
    stayId: string;
    roomId?: string;
    threadId?: string;
  }) {
    const payload = {
      eventId: input.eventId ?? randomUUID(),
      hotelId: input.hotelId,
      stayId: input.stayId,
      roomId: input.roomId,
      threadId: input.threadId,
    };
    this.serverRef?.to(this.ownerHotelRoom(input.hotelId)).emit("conversation.closed", payload);
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("conversation.closed", payload);
    }
    this.serverRef?.to(this.guestStayRoom(input.stayId)).emit("conversation.closed", payload);
  }

  static emitMarketplaceConversationMessageCreated(input: {
    eventId?: string;
    hotelId: string;
    stayId: string;
    sessionId?: string;
    orderId: string;
    message: {
      id: string;
      orderId: string;
      senderType: string;
      body: string;
      deliveryStatus: string;
      createdAt: string;
    };
  }) {
    const eventId = input.eventId ?? randomUUID();
    const payload = {
      eventId,
      orderId: input.orderId,
      message: input.message,
    };
    let recipients = this.serverRef?.to(this.guestStayRoom(input.stayId));
    if (input.sessionId) {
      recipients = recipients?.to(this.guestSessionRoom(input.sessionId));
    }
    recipients?.emit("marketplace_conversation.message_created", payload);
  }

  static emitExternalServiceOrderCreated(
    input: ExternalServiceOrderPayload & { sessionId?: string | null },
  ) {
    const eventId = input.eventId ?? randomUUID();
    const payload = { ...input, eventId };

    this.serverRef
      ?.to(this.ownerHotelRoom(input.hotelId))
      .emit("external_service_order.created", payload);
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("external_service_order.created", payload);
    }
    this.serverRef
      ?.to(this.serviceTenantRoom(input.serviceTenantId))
      .emit("external_service_order.created", payload);
    if (input.sessionId) {
      this.serverRef
        ?.to(this.guestSessionRoom(input.sessionId))
        .emit("external_service_order.created", payload);
    }
    if (input.stayId) {
      this.serverRef
        ?.to(this.guestStayRoom(input.stayId))
        .emit("external_service_order.created", payload);
    }
  }

  static emitExternalServiceOrderStatusChanged(
    input: ExternalServiceOrderPayload & { sessionId?: string | null },
  ) {
    const eventId = input.eventId ?? randomUUID();
    const payload = { ...input, eventId };

    this.serverRef
      ?.to(this.ownerHotelRoom(input.hotelId))
      .emit("external_service_order.status_changed", payload);
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("external_service_order.status_changed", payload);
    }
    this.serverRef
      ?.to(this.serviceTenantRoom(input.serviceTenantId))
      .emit("external_service_order.status_changed", payload);
    if (input.sessionId) {
      this.serverRef
        ?.to(this.guestSessionRoom(input.sessionId))
        .emit("external_service_order.status_changed", payload);
    }
    if (input.stayId) {
      this.serverRef
        ?.to(this.guestStayRoom(input.stayId))
        .emit("external_service_order.status_changed", payload);
    }
  }

  static emitExternalServiceOrderHotelAcknowledged(
    input: ExternalServiceOrderPayload & { sessionId?: string | null },
  ) {
    const eventId = input.eventId ?? randomUUID();
    const payload = { ...input, eventId };

    this.serverRef
      ?.to(this.ownerHotelRoom(input.hotelId))
      .emit("external_service_order.hotel_acknowledged", payload);
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("external_service_order.hotel_acknowledged", payload);
    }
    this.serverRef
      ?.to(this.serviceTenantRoom(input.serviceTenantId))
      .emit("external_service_order.hotel_acknowledged", payload);
    if (input.sessionId) {
      this.serverRef
        ?.to(this.guestSessionRoom(input.sessionId))
        .emit("external_service_order.hotel_acknowledged", payload);
    }
    if (input.stayId) {
      this.serverRef
        ?.to(this.guestStayRoom(input.stayId))
        .emit("external_service_order.hotel_acknowledged", payload);
    }
  }

  static emitExternalServiceOrderVoucherIssued(
    input: ExternalServiceOrderPayload & { sessionId?: string | null },
  ) {
    const eventId = input.eventId ?? randomUUID();
    const payload = { ...input, eventId };

    this.serverRef
      ?.to(this.ownerHotelRoom(input.hotelId))
      .emit("external_service_order.voucher_issued", payload);
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("external_service_order.voucher_issued", payload);
    }
    this.serverRef
      ?.to(this.serviceTenantRoom(input.serviceTenantId))
      .emit("external_service_order.voucher_issued", payload);
    if (input.sessionId) {
      this.serverRef
        ?.to(this.guestSessionRoom(input.sessionId))
        .emit("external_service_order.voucher_issued", payload);
    }
    if (input.stayId) {
      this.serverRef
        ?.to(this.guestStayRoom(input.stayId))
        .emit("external_service_order.voucher_issued", payload);
    }
  }

  static emitPartnerSettlementCreated(input: {
    eventId?: string;
    settlement: unknown;
    hotelId: string;
    serviceTenantId: string;
  }) {
    const eventId = input.eventId ?? randomUUID();
    const payload = {
      eventId,
      settlement: input.settlement,
      hotelId: input.hotelId,
      serviceTenantId: input.serviceTenantId,
    };

    this.serverRef
      ?.to(this.ownerHotelRoom(input.hotelId))
      .emit("partner_settlement.created", payload);
    this.serverRef
      ?.to(this.serviceTenantRoom(input.serviceTenantId))
      .emit("partner_settlement.created", payload);
  }

  static emitPartnerSettlementUpdated(input: {
    eventId?: string;
    settlement: unknown;
    hotelId: string;
    serviceTenantId: string;
  }) {
    const eventId = input.eventId ?? randomUUID();
    const payload = {
      eventId,
      settlement: input.settlement,
      hotelId: input.hotelId,
      serviceTenantId: input.serviceTenantId,
    };

    this.serverRef
      ?.to(this.ownerHotelRoom(input.hotelId))
      .emit("partner_settlement.updated", payload);
    this.serverRef
      ?.to(this.serviceTenantRoom(input.serviceTenantId))
      .emit("partner_settlement.updated", payload);
  }

  static emitChannelBookingCreated(input: {
    hotelId: string;
    bookingId: string;
    reservationId?: string;
    otaName: string;
    reservationCode: string;
    guestName: string;
    roomNumber?: string | null;
    roomType?: string | null;
    checkInDate?: string | null;
    checkOutDate?: string | null;
    amount?: number | string | null;
    depositAmount?: number | null;
    paidAmount?: number | null;
    currency?: string | null;
  }) {
    const eventId = randomUUID();
    const payload = { ...input, eventId };

    this.serverRef?.to(this.ownerHotelRoom(input.hotelId)).emit("channel_booking.created", payload);
  }

  static emitChannelBookingCancelled(input: {
    hotelId: string;
    bookingId: string;
    reservationId?: string;
    otaName?: string;
    reservationCode?: string;
  }) {
    const eventId = randomUUID();
    const payload = { ...input, eventId };

    this.serverRef
      ?.to(this.ownerHotelRoom(input.hotelId))
      .emit("channel_booking.cancelled", payload);
  }

  static emitRoomStatusUpdated(input: {
    hotelId: string;
    roomId: string;
    roomNumber?: string | null;
    status: string;
    previousStatus?: string | null;
    updatedAt?: string | Date | null;
  }) {
    const eventId = randomUUID();
    let formattedUpdatedAt: string;
    if (input.updatedAt instanceof Date) {
      formattedUpdatedAt = input.updatedAt.toISOString();
    } else if (typeof input.updatedAt === "string" && input.updatedAt) {
      formattedUpdatedAt = input.updatedAt;
    } else {
      formattedUpdatedAt = new Date().toISOString();
    }

    const payload = {
      eventId,
      hotelId: input.hotelId,
      roomId: input.roomId,
      roomNumber: input.roomNumber ?? null,
      status: input.status,
      previousStatus: input.previousStatus ?? null,
      updatedAt: formattedUpdatedAt,
    };

    this.serverRef?.to(this.ownerHotelRoom(input.hotelId)).emit("room_status.updated", payload);
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit("room_status.updated", payload);
    }
  }

  private static formatIsoTimestamp(value?: string | Date | null): string {
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (typeof value === "string" && value) {
      return value;
    }
    return new Date().toISOString();
  }

  private static emitHousekeepingTaskEvent(
    eventName: string,
    defaultStatus: string,
    input: HousekeepingTaskPayload,
  ) {
    const eventId = input.eventId ?? randomUUID();
    const taskId = input.taskId || (input as { id?: string }).id || randomUUID();
    const payload = {
      ...input,
      eventId,
      taskId,
      status: input.status ?? defaultStatus,
      assignedStaffId: input.assignedStaffId ?? input.assignedToStaffId ?? null,
      assignedStaffName: input.assignedStaffName ?? input.assignedToStaffName ?? null,
      createdAt: this.formatIsoTimestamp(input.createdAt),
      updatedAt: this.formatIsoTimestamp(input.updatedAt),
    };

    this.serverRef?.to(this.ownerHotelRoom(input.hotelId)).emit(eventName, payload);
    if (input.roomId) {
      this.serverRef
        ?.to(this.ownerRoomChannel(input.hotelId, input.roomId))
        .emit(eventName, payload);
    }
    return payload;
  }

  static emitHousekeepingTaskCreated(input: HousekeepingTaskPayload) {
    return this.emitHousekeepingTaskEvent("housekeeping_task.created", "CREATED", input);
  }

  static emitHousekeepingTaskClaimed(input: HousekeepingTaskPayload) {
    return this.emitHousekeepingTaskEvent("housekeeping_task.claimed", "CLAIMED", input);
  }

  static emitHousekeepingTaskStarted(input: HousekeepingTaskPayload) {
    return this.emitHousekeepingTaskEvent("housekeeping_task.started", "IN_PROGRESS", input);
  }

  static emitHousekeepingTaskBlocked(input: HousekeepingTaskPayload) {
    return this.emitHousekeepingTaskEvent("housekeeping_task.blocked", "BLOCKED", input);
  }

  static emitHousekeepingTaskCompleted(input: HousekeepingTaskPayload) {
    return this.emitHousekeepingTaskEvent("housekeeping_task.completed", "COMPLETED", input);
  }

  static emitHousekeepingTaskReopened(input: HousekeepingTaskPayload) {
    return this.emitHousekeepingTaskEvent("housekeeping_task.reopened", "REOPENED", input);
  }

  static async emitAfterTransaction<T>(
    transactionPromise: Promise<T>,
    emitAction: (result: T) => void,
  ): Promise<T> {
    const result = await transactionPromise;
    try {
      emitAction(result);
    } catch {
      // realtime emit failure must not fail the completed transaction
    }
    return result;
  }

  static ownerHotelRoom(hotelId: string): string {
    return `${OWNER_ROOM_PREFIX}${hotelId}:requests`;
  }

  static ownerUserHotelRoom(hotelId: string, userId: string): string {
    return `${OWNER_ROOM_PREFIX}${hotelId}:user:${userId}:scope`;
  }

  static ownerUserCheckInRoom(hotelId: string, userId: string): string {
    return `${OWNER_ROOM_PREFIX}${hotelId}:user:${userId}:checkin`;
  }

  static ownerHotelCheckInRoom(hotelId: string): string {
    return `${OWNER_ROOM_PREFIX}${hotelId}:checkin`;
  }

  private static nextMobileIntakeTimestamp(): number {
    const now = Date.now();
    const next = now > this.lastMobileIntakeTimestamp ? now : this.lastMobileIntakeTimestamp + 1;
    this.lastMobileIntakeTimestamp = next;
    return next;
  }

  private static getConnectedSocketsMap(): Map<string, unknown> | null {
    const ref = this.serverRef as unknown as {
      sockets?: Map<string, unknown> | { sockets?: Map<string, unknown> };
    } | null;
    if (!ref || !ref.sockets) return null;
    if (ref.sockets instanceof Map) {
      return ref.sockets;
    }
    if (
      typeof ref.sockets === "object" &&
      "sockets" in ref.sockets &&
      ref.sockets.sockets instanceof Map
    ) {
      return ref.sockets.sockets;
    }
    return null;
  }

  private static pruneDisconnectedMobileIntakeTargets(): void {
    const liveSockets = this.getConnectedSocketsMap();
    if (!liveSockets) return;
    for (const socketId of this.mobileIntakeTargets.keys()) {
      if (!liveSockets.has(socketId)) {
        this.mobileIntakeTargets.delete(socketId);
      }
    }
  }

  static registerMobileIntakeTarget(input: {
    socketId: string;
    hotelId: string;
    userId: string;
    targetLabel?: string | null;
    targetContext?: string | null;
  }): void {
    const socketId = input.socketId?.trim();
    const hotelId = input.hotelId?.trim();
    const userId = input.userId?.trim();
    if (!socketId || !hotelId || !userId) return;

    this.mobileIntakeTargets.set(socketId, {
      socketId,
      hotelId,
      userId,
      targetLabel: input.targetLabel?.trim() || null,
      targetContext: input.targetContext?.trim() || null,
      updatedAt: this.nextMobileIntakeTimestamp(),
    });
  }

  static unregisterMobileIntakeTarget(socketId: string): void {
    if (!socketId) return;
    this.mobileIntakeTargets.delete(socketId);
  }

  static clearMobileIntakeTargets(): void {
    this.mobileIntakeTargets.clear();
    this.lastMobileIntakeTimestamp = 0;
  }

  static getMobileIntakeStatus(
    hotelId: string,
    userId: string,
  ): {
    activeCheckInBoxes: number;
    selfActiveCheckInBoxes: number;
    activeTargets: Array<{
      targetLabel: string | null;
      targetContext: string | null;
      ownSession: boolean;
    }>;
  } {
    this.pruneDisconnectedMobileIntakeTargets();
    const hotelTargets = Array.from(this.mobileIntakeTargets.values())
      .filter((target) => target.hotelId === hotelId)
      .sort((a, b) => b.updatedAt - a.updatedAt);

    const selfActiveCheckInBoxes = hotelTargets.filter((target) => target.userId === userId).length;
    return {
      activeCheckInBoxes: hotelTargets.length,
      selfActiveCheckInBoxes,
      activeTargets: hotelTargets.map((target) => ({
        targetLabel: target.targetLabel,
        targetContext: target.targetContext,
        ownSession: target.userId === userId,
      })),
    };
  }

  static emitMobileIntakePush(input: {
    hotelId: string;
    userId: string;
    scope: "SELF" | "HOTEL_DESK";
    payload: MobileIntakeReceivedEvent;
  }): {
    delivered: boolean;
    deliveredCount: number;
    targetLabel: string | null;
    targetContext: string | null;
  } {
    this.pruneDisconnectedMobileIntakeTargets();
    const hotelTargets = Array.from(this.mobileIntakeTargets.values()).filter(
      (target) => target.hotelId === input.hotelId,
    );
    const ownTargets = hotelTargets.filter((target) => target.userId === input.userId);
    const candidates =
      input.scope === "SELF" ? ownTargets : ownTargets.length > 0 ? ownTargets : hotelTargets;

    candidates.sort((a, b) => b.updatedAt - a.updatedAt);
    const target = candidates[0];
    if (!target) {
      return {
        delivered: false,
        deliveredCount: 0,
        targetLabel: null,
        targetContext: null,
      };
    }

    this.serverRef?.to(target.socketId).emit("mobile_intake.received", input.payload);
    return {
      delivered: true,
      deliveredCount: 1,
      targetLabel: target.targetLabel,
      targetContext: target.targetContext,
    };
  }

  static invalidateOwnerScope(hotelId: string, userId: string): void {
    const room = this.ownerUserHotelRoom(hotelId, userId);
    this.serverRef
      ?.to(room)
      .emit("request_realtime.error", { code: "SCOPE_CHANGED", retryable: true });
    this.serverRef?.in(room).disconnectSockets(true);
  }

  static ownerRoomChannel(hotelId: string, roomId: string): string {
    return `${OWNER_ROOM_PREFIX}${hotelId}:room:${roomId}:requests`;
  }

  static serviceTenantRoom(tenantId: string): string {
    return `${SERVICE_TENANT_ROOM_PREFIX}${tenantId}`;
  }

  static guestSessionRoom(sessionId: string): string {
    return `${GUEST_SESSION_ROOM_PREFIX}${sessionId}`;
  }

  static guestStayRoom(stayId: string): string {
    return `${GUEST_STAY_ROOM_PREFIX}${stayId}`;
  }
}
