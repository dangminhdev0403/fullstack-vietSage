import { useEffect, useRef } from "react";
import type { StaffRequestListItem } from "@/features/hotel-ops/types/hotel-ops-contract";
import { ownerRequestRealtimeManager } from "./owner-request-realtime-manager";
import { requestRealtimeEnabled } from "./request-realtime-config";

export type HousekeepingTaskRealtimeEvent = {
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
  priority?: string | null;
  note?: string | null;
  reason?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  [key: string]: unknown;
};

type Handlers = {
  onReady?: () => void;
  onCreated?: (request: StaffRequestListItem) => void;
  onUpdated?: (request: Partial<StaffRequestListItem> & { id: string }) => void;
  onAnswered?: (request: Partial<StaffRequestListItem> & { id: string }) => void;
  onGuestMessageCreated?: (event: unknown) => void;
  onConversationClosed?: (event: unknown) => void;
  onExternalOrderCreated?: (event: unknown) => void;
  onExternalOrderStatusChanged?: (event: unknown) => void;
  onExternalOrderHotelAcknowledged?: (event: unknown) => void;
  onExternalOrderVoucherIssued?: (event: unknown) => void;
  onPartnerSettlementCreated?: (event: unknown) => void;
  onPartnerSettlementUpdated?: (event: unknown) => void;
  onChannelBookingCreated?: (event: unknown) => void;
  onChannelBookingCancelled?: (event: unknown) => void;
  onRoomStatusUpdated?: (event: unknown) => void;
  onHousekeepingTaskCreated?: (event: HousekeepingTaskRealtimeEvent) => void;
  onHousekeepingTaskClaimed?: (event: HousekeepingTaskRealtimeEvent) => void;
  onHousekeepingTaskStarted?: (event: HousekeepingTaskRealtimeEvent) => void;
  onHousekeepingTaskBlocked?: (event: HousekeepingTaskRealtimeEvent) => void;
  onHousekeepingTaskCompleted?: (event: HousekeepingTaskRealtimeEvent) => void;
  onHousekeepingTaskReopened?: (event: HousekeepingTaskRealtimeEvent) => void;
  onMobileIntakeReceived?: (event: unknown) => void;
  onReconnect?: () => void;
};

export function useOwnerRequestRealtime(hotelId: string, handlers: Handlers, options: { enabled?: boolean; showConnectionToasts?: boolean } = {}) {
  const ref = useRef(handlers);
  useEffect(() => { ref.current = handlers; }, [handlers]);
  const enabled = (options.enabled ?? true) && requestRealtimeEnabled;
  useEffect(() => {
    if (!enabled || !hotelId) return;
    return ownerRequestRealtimeManager.subscribe(hotelId, {
      onReady: () => ref.current.onReady?.(),
      onCreated: (value) => ref.current.onCreated?.(value as StaffRequestListItem),
      onUpdated: (value) => ref.current.onUpdated?.(value as Partial<StaffRequestListItem> & { id: string }),
      onAnswered: (value) => ref.current.onAnswered?.(value as Partial<StaffRequestListItem> & { id: string }),
      onGuestMessageCreated: (value) => ref.current.onGuestMessageCreated?.(value),
      onConversationClosed: (value) => ref.current.onConversationClosed?.(value),
      onExternalOrderCreated: (value) => ref.current.onExternalOrderCreated?.(value),
      onExternalOrderStatusChanged: (value) => ref.current.onExternalOrderStatusChanged?.(value),
      onExternalOrderHotelAcknowledged: (value) => ref.current.onExternalOrderHotelAcknowledged?.(value),
      onExternalOrderVoucherIssued: (value) => ref.current.onExternalOrderVoucherIssued?.(value),
      onPartnerSettlementCreated: (value) => ref.current.onPartnerSettlementCreated?.(value),
      onPartnerSettlementUpdated: (value) => ref.current.onPartnerSettlementUpdated?.(value),
      onChannelBookingCreated: (value) => ref.current.onChannelBookingCreated?.(value),
      onChannelBookingCancelled: (value) => ref.current.onChannelBookingCancelled?.(value),
      onRoomStatusUpdated: (value) => ref.current.onRoomStatusUpdated?.(value),
      onHousekeepingTaskCreated: (value) => ref.current.onHousekeepingTaskCreated?.(value as HousekeepingTaskRealtimeEvent),
      onHousekeepingTaskClaimed: (value) => ref.current.onHousekeepingTaskClaimed?.(value as HousekeepingTaskRealtimeEvent),
      onHousekeepingTaskStarted: (value) => ref.current.onHousekeepingTaskStarted?.(value as HousekeepingTaskRealtimeEvent),
      onHousekeepingTaskBlocked: (value) => ref.current.onHousekeepingTaskBlocked?.(value as HousekeepingTaskRealtimeEvent),
      onHousekeepingTaskCompleted: (value) => ref.current.onHousekeepingTaskCompleted?.(value as HousekeepingTaskRealtimeEvent),
      onHousekeepingTaskReopened: (value) => ref.current.onHousekeepingTaskReopened?.(value as HousekeepingTaskRealtimeEvent),
      onMobileIntakeReceived: (value) => ref.current.onMobileIntakeReceived?.(value),
      onReconnect: () => ref.current.onReconnect?.(),
      onError: (error) => {
        if (options.showConnectionToasts) {
          let description = "Không thể kết nối đến máy chủ thời gian thực. Đang tự động kết nối lại...";
          if (typeof error === "object" && error !== null) {
            const errObj = error as Record<string, unknown>;
            const code = typeof errObj.code === "string" ? errObj.code : "";
            if (code === "REALTIME_DISABLED") {
              description = "Tính năng cập nhật thời gian thực hiện đang tạm dừng.";
            } else if (code === "AUTH_REQUIRED") {
              description = "Cần đăng nhập lại để kết nối dữ liệu trực tiếp.";
            } else if (code === "TICKET_INVALID" || code === "TICKET_EXPIRED") {
              description = "Phiên kết nối đã hết hạn. Đang thử kết nối lại...";
            } else if (typeof errObj.message === "string" && errObj.message && !/^[A-Z0-9_ -]+$/.test(errObj.message)) {
              description = errObj.message;
            }
          }
          void import("sonner").then(({ toast }) =>
            toast.error("Realtime chưa thể kết nối", { id: `owner-realtime-error-${hotelId}`, description }),
          );
        }
      },
    });
  }, [enabled, hotelId, options.showConnectionToasts]);
}
