"use client";
/* eslint-disable react-hooks/exhaustive-deps -- realtime handlers are bound once per workspace session. */

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import type { StaffRequestListItem } from "@/features/hotel-ops/types/hotel-ops-contract";
import { useOwnerRequestRealtime } from "@/features/request-realtime/use-owner-request-realtime";
import {
  playMessageAlertSound,
  playRequestAlertSound,
  refreshStationAudioDelegation,
} from "@/features/request-realtime/audio-notifier";
import {
  invalidateHotelHousekeepingRealtimeQueries,
  invalidateHotelMessageRealtimeQueries,
  invalidateHotelRealtimeQueries,
  invalidateHotelRequestRealtimeQueries,
} from "../utils/invalidate-hotel-realtime-queries";
import {
  confirmRealtimeNavigationIfBusy,
  detectActiveOperationalWorkflow,
} from "../utils/active-workflow-guard";
import { isOperationalResetActive } from "@/features/request-realtime/operational-reset-silence";
import { getQueryClient } from "@/app/_components/react-query-provider";

function useSafeQueryClient() {
  try {
    return useQueryClient();
  } catch {
    return null;
  }
}

export function HotelOpsRealtimeNotifier({ hotelId }: Readonly<{ hotelId: string }>) {
  const router = useRouter();
  const queryClient = useSafeQueryClient();
  const targetQueryClient = queryClient ?? getQueryClient();

  const recentHousekeepingTasksRef = useRef<Map<string, { type: string; timestamp: number }>>(new Map());
  const pendingRoomStatusTimerRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const markHousekeepingAction = useCallback((keys: Array<string | null | undefined>, type: string) => {
    const validKeys = keys.filter((k): k is string => Boolean(k && String(k).trim()));
    const now = Date.now();
    for (const key of validKeys) {
      const trimmed = String(key).trim();
      recentHousekeepingTasksRef.current.set(trimmed, { type, timestamp: now });
      const timer = pendingRoomStatusTimerRef.current.get(trimmed);
      if (timer) {
        clearTimeout(timer);
        pendingRoomStatusTimerRef.current.delete(trimmed);
      }
      toast.dismiss(`hotel-ops-room-${trimmed}`);
    }
  }, []);

  useEffect(() => {
    void refreshStationAudioDelegation(hotelId);
    const handleFocus = () => {
      void refreshStationAudioDelegation(hotelId);
    };
    window.addEventListener("focus", handleFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshStationAudioDelegation(hotelId);
      }
    }, 20_000);

    const pendingTimers = pendingRoomStatusTimerRef.current;
    return () => {
      window.removeEventListener("focus", handleFocus);
      window.clearInterval(intervalId);
      pendingTimers.forEach((timer) => clearTimeout(timer));
      pendingTimers.clear();
    };
  }, [hotelId]);

  const handlers = useMemo(
    () => ({
      onReady: () => {
        // Resync changes missed while the socket was connecting.
        void invalidateHotelRealtimeQueries(targetQueryClient, hotelId);
        toast.success("Đã kết nối", {
          id: `realtime-connection-${hotelId}`,
          duration: 1500,
        });
      },
      onCreated: (request: StaffRequestListItem) => {
        const isUrgent = request.priority === "URGENT";

        // Delegate alert sound to connected desktop station app when online to prevent overlapping chimes
        playRequestAlertSound(isUrgent, { hotelId, dedupKey: request.id });

        toast[isUrgent ? "error" : "success"](
          isUrgent ? "Yêu cầu khẩn" : "Yêu cầu mới",
          {
            id: `hotel-ops-request-${request.id}`,
            description: `P.${request.roomNumber} • ${request.displayName}`,
            duration: isUrgent ? 6000 : 4000,
            action: {
              label: isUrgent ? "Xử lý" : "Xem",
              onClick: (event) => {
                const targetUrl = `/hotels/${hotelId}/requests?requestId=${encodeURIComponent(request.id)}`;
                const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
                if (activeWorkflow) {
                  event.preventDefault();
                }
                void (async () => {
                  const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                  if (!canNavigate) return;
                  toast.dismiss(`hotel-ops-request-${request.id}`);
                  void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
                  router.refresh();
                  router.push(targetUrl);
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(
                      new CustomEvent("vietsage:open-request", {
                        detail: { requestId: request.id, hotelId },
                      }),
                    );
                  }
                })();
              },
            },
          },
        );

        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("vietsage:live-request-created", {
              detail: request,
            }),
          );
        }

        // Invalidate TanStack Query caches seamlessly without full page reload
        void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
        router.refresh();
      },
      onUpdated: (request: Partial<StaffRequestListItem> & { id: string }) => {
        const status = String(request.status ?? "");
        if (status && status !== "PENDING") {
          toast.dismiss(`hotel-ops-request-${request.id}`);
        }

        if (status === "CANCELLED") {
          toast.dismiss(`hotel-ops-request-${request.id}`);
          toast.warning(
            request.roomNumber ? `P.${request.roomNumber} hủy yêu cầu` : "Khách hủy yêu cầu",
            {
              id: `hotel-ops-request-${request.id}`,
              duration: 3500,
              action: {
                label: "Xem",
                onClick: (event) => {
                  const targetUrl = `/hotels/${hotelId}/requests?requestId=${encodeURIComponent(request.id)}`;
                  const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
                  if (activeWorkflow) {
                    event.preventDefault();
                  }
                  void (async () => {
                    const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                    if (!canNavigate) return;
                    toast.dismiss(`hotel-ops-request-${request.id}`);
                    void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
                    router.refresh();
                    router.push(targetUrl);
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(
                        new CustomEvent("vietsage:open-request", {
                          detail: { requestId: request.id, hotelId },
                        }),
                      );
                    }
                  })();
                },
              },
            },
          );
        } else if (status === "PENDING") {
          playRequestAlertSound(false, { hotelId, dedupKey: `${request.id}-pending` });
        }
        void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
        router.refresh();
      },
      onAnswered: (request?: Partial<StaffRequestListItem> & { id?: string }) => {
        if (request?.id) {
          toast.dismiss(`hotel-ops-request-${request.id}`);
        }
        void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
      },
      onGuestMessageCreated: (event: unknown) => {
        void invalidateHotelMessageRealtimeQueries(targetQueryClient, hotelId);

        const raw = event as {
          hotelId?: string;
          thread?: { roomNumber?: string };
          message?: { id?: string; senderType?: string; body?: string };
        } | null;

        if (raw?.hotelId !== hotelId) return;

        if (raw.message?.senderType === "GUEST") {
          playMessageAlertSound({ dedupKey: raw.message.id });
          const isMessagesPage =
            typeof window !== "undefined" &&
            window.location.pathname.includes(`/hotels/${hotelId}/messages`);

          if (!isMessagesPage) {
            const threadRoom = raw.thread?.roomNumber ? `P.${raw.thread.roomNumber}` : "";
            const messageKey = raw.thread?.roomNumber || raw.message.id || "guest";
            toast.info("Tin nhắn mới", {
              id: `hotel-ops-message-${messageKey}`,
              description: threadRoom ? `${threadRoom}: ${raw.message.body ?? ""}` : (raw.message.body ?? ""),
              duration: 3000,
              action: {
                label: "Xem",
                onClick: (event) => {
                  const targetUrl = `/hotels/${hotelId}/messages`;
                  const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
                  if (activeWorkflow) {
                    event.preventDefault();
                  }
                  void (async () => {
                    const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                    if (!canNavigate) return;
                    toast.dismiss(`hotel-ops-message-${messageKey}`);
                    router.push(targetUrl);
                  })();
                },
              },
            });
          }
        }
      },
      onConversationClosed: () => {
        void invalidateHotelMessageRealtimeQueries(targetQueryClient, hotelId);
      },
      onExternalOrderCreated: (event: unknown) => {
        const raw = event as {
          orderId?: string;
          roomNumber?: string;
          guestDisplayName?: string;
          serviceName?: string;
          items?: Array<{ serviceName: string; quantity?: number }>;
        } | null;

        const orderKey = raw?.orderId || "latest";
        playRequestAlertSound(false, { hotelId, dedupKey: `ext-${orderKey}` });

        const roomLabel = raw?.roomNumber ? `P.${raw.roomNumber}` : "Khách lưu trú";
        const guestName = raw?.guestDisplayName ?? "Khách hàng";
        const serviceName =
          raw?.items && raw.items.length > 1
            ? `${raw.items[0].serviceName} (+${raw.items.length - 1})`
            : (raw?.serviceName ?? "Dịch vụ đối tác");

        toast.success("Đơn dịch vụ mới", {
          id: `hotel-ops-ext-order-${orderKey}`,
          description: `${roomLabel} • ${guestName}: ${serviceName}`,
          duration: 4500,
          action: {
            label: "Xem",
            onClick: (event) => {
              const targetUrl = `/hotels/${hotelId}/requests?tab=external${raw?.orderId ? `&orderId=${encodeURIComponent(raw.orderId)}` : ""}`;
              const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
              if (activeWorkflow) {
                event.preventDefault();
              }
              void (async () => {
                const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                if (!canNavigate) return;
                toast.dismiss(`hotel-ops-ext-order-${orderKey}`);
                void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
                router.refresh();
                router.push(targetUrl);
                if (typeof window !== "undefined") {
                  window.dispatchEvent(
                    new CustomEvent("vietsage:open-external-order", {
                      detail: { orderId: raw?.orderId, hotelId },
                    }),
                  );
                }
              })();
            },
          },
        });

        void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
        router.refresh();
      },
      onExternalOrderStatusChanged: (event: unknown) => {
        const raw = event as {
          orderId?: string;
          orderNumber?: string;
          status?: string;
          serviceName?: string;
          roomNumber?: string;
        } | null;
        if (raw?.orderId) {
          toast.dismiss(`hotel-ops-ext-order-${raw.orderId}`);
        }
        if (raw?.status === "ACKNOWLEDGED") {
          const roomLabel = raw.roomNumber ? ` • P.${raw.roomNumber}` : "";
          toast.info(`Đối tác đã nhận đơn${roomLabel}`, {
            id: `hotel-ops-ext-status-${raw.orderId ?? "latest"}`,
            description: raw.serviceName ?? "Dịch vụ đối tác",
            duration: 3500,
          });
        } else if (raw?.status === "REJECTED") {
          const roomLabel = raw.roomNumber ? ` • P.${raw.roomNumber}` : "";
          toast.warning(`Đối tác từ chối đơn${roomLabel}`, {
            id: `hotel-ops-ext-status-${raw.orderId ?? "latest"}`,
            description: raw.serviceName ?? "Dịch vụ đối tác",
            duration: 4500,
          });
        }
        void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
        router.refresh();
      },
      onExternalOrderHotelAcknowledged: (event: unknown) => {
        const raw = event as { orderId?: string } | null;
        if (raw?.orderId) {
          toast.dismiss(`hotel-ops-ext-order-${raw.orderId}`);
        }
        void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
        router.refresh();
      },
      onExternalOrderVoucherIssued: () => {
        void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
        router.refresh();
      },
      onChannelBookingCreated: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          bookingId?: string;
          otaName?: string;
          roomNumber?: string | null;
          roomType?: string | null;
          guestName?: string;
          amount?: number | string | null;
          depositAmount?: number | null;
          paidAmount?: number | null;
          currency?: string | null;
          reservationCode?: string;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        playRequestAlertSound(true);

        const bookingKey = raw?.bookingId || raw?.reservationCode || "latest";
        const roomInfo = raw?.roomNumber
          ? `P.${raw.roomNumber}`
          : raw?.roomType
            ? raw.roomType
            : "Chờ xếp phòng";
        const ota = raw?.otaName || "OTA";
        const guest = raw?.guestName || "Khách hàng";
        const otaLower = ota.toLowerCase();
        const isVietSageBooking = ota === "VietSage Booking";
        const paidDeposit = Number(raw?.paidAmount ?? raw?.depositAmount ?? 0);
        const hasDeposit = Number.isFinite(paidDeposit) && paidDeposit > 0;
        const isDirect =
          !isVietSageBooking &&
          (otaLower.includes("direct") ||
            otaLower.includes("vietsage") ||
            otaLower.includes("booking engine"));

        const currency = raw?.currency || "VND";
        let amountText = "";
        if (hasDeposit) {
          const totalNum = Number(raw?.amount ?? 0);
          amountText =
            Number.isFinite(totalNum) && totalNum > 0
              ? ` • Cọc ${paidDeposit.toLocaleString("vi-VN")} / ${totalNum.toLocaleString("vi-VN")} ${currency}`
              : ` • Cọc ${paidDeposit.toLocaleString("vi-VN")} ${currency}`;
        } else if (raw?.amount) {
          const num = Number(raw.amount);
          if (!Number.isNaN(num) && num > 0) {
            amountText = ` • ${num.toLocaleString("vi-VN")} ${currency}`;
          }
        }

        const title = isDirect
          ? `Đã thanh toán • ${ota}`
          : hasDeposit
            ? `Đặt cọc mới • ${ota}`
            : `Đặt phòng mới • ${ota}`;

        toast.success(title, {
          id: `hotel-ops-channel-booking-${bookingKey}`,
          description: `${roomInfo} • ${guest}${amountText}`,
          duration: 6000,
          action: {
            label: "Xem ngay",
            onClick: (event) => {
              const searchTerm = (
                raw?.reservationCode ||
                raw?.guestName ||
                raw?.roomNumber ||
                ""
              ).trim();
              const targetUrl = `/hotels/${hotelId}/rooms${
                searchTerm ? `?prioritySearch=${encodeURIComponent(searchTerm)}` : ""
              }`;
              const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
              if (activeWorkflow) {
                event.preventDefault();
              }
              void (async () => {
                const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                if (!canNavigate) return;
                toast.dismiss(`hotel-ops-channel-booking-${bookingKey}`);
                void invalidateHotelRealtimeQueries(targetQueryClient, hotelId);
                router.refresh();
                router.push(targetUrl);
                if (typeof window !== "undefined") {
                  window.dispatchEvent(
                    new CustomEvent("vietsage:focus-priority-booking", {
                      detail: {
                        hotelId,
                        searchTerm,
                        bookingId: raw?.bookingId,
                        reservationCode: raw?.reservationCode,
                      },
                    }),
                  );
                }
              })();
            },
          },
        });

        void invalidateHotelRealtimeQueries(targetQueryClient, hotelId);
        router.refresh();
      },
      onChannelBookingCancelled: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          bookingId?: string;
          otaName?: string;
          reservationCode?: string;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        const bookingKey = raw?.bookingId || raw?.reservationCode || "latest";

        toast.warning("Đơn đặt phòng đã hủy", {
          id: `hotel-ops-channel-booking-${bookingKey}`,
          description: `${raw?.otaName || "Kênh đặt phòng"} • Đã trả phòng trống`,
          duration: 5000,
        });

        void invalidateHotelRealtimeQueries(targetQueryClient, hotelId);
      },
      onRoomStatusUpdated: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          roomId?: string;
          roomNumber?: string | null;
          status?: string;
          previousStatus?: string | null;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        void invalidateHotelRealtimeQueries(targetQueryClient, hotelId);

        if (isOperationalResetActive(hotelId)) {
          return;
        }

        const keysToCheck = [raw?.roomNumber, raw?.roomId].filter((k): k is string => Boolean(k && String(k).trim()));
        const primaryKey = keysToCheck[0] ?? "default";

        // Check if there was a recent housekeeping task event for this room in the last 3.5 seconds
        const now = Date.now();
        const hasRecentHk = keysToCheck.some((key) => {
          const entry = recentHousekeepingTasksRef.current.get(String(key).trim());
          return entry && now - entry.timestamp < 3500;
        });

        const statusUpper = (raw?.status ?? "").toUpperCase();
        // If this status change is directly accompanied by a specific housekeeping lifecycle event,
        // suppress the duplicate generic status toast.
        if (
          hasRecentHk &&
          (statusUpper === "AVAILABLE" ||
            statusUpper === "PROCESSING" ||
            statusUpper === "MAINTENANCE" ||
            statusUpper === "BLOCKED")
        ) {
          return;
        }

        // Cancel any pending generic toast for these keys
        for (const key of keysToCheck) {
          const existingTimer = pendingRoomStatusTimerRef.current.get(key);
          if (existingTimer) {
            clearTimeout(existingTimer);
            pendingRoomStatusTimerRef.current.delete(key);
          }
        }

        // Debounce generic status toast by 250ms: if a housekeeping lifecycle event arrives in this window, it cancels the timer
        const timer = setTimeout(() => {
          for (const key of keysToCheck) {
            pendingRoomStatusTimerRef.current.delete(key);
          }

          const statusLabels: Record<string, string> = {
            AVAILABLE: "Trống",
            PROCESSING: "Chờ dọn",
            MAINTENANCE: "Bảo trì",
            BLOCKED: "Đã khóa",
            OCCUPIED: "Có khách",
            RESERVED: "Đặt trước",
          };

          const roomLabel = raw?.roomNumber ? `P.${raw.roomNumber}` : "Phòng";
          const targetLabel = raw?.status ? (statusLabels[raw.status] ?? raw.status) : "Đã cập nhật";

          toast.info(`${roomLabel} • ${targetLabel}`, {
            id: `hotel-ops-room-${primaryKey}`,
            duration: 2500,
          });
        }, 250);

        for (const key of keysToCheck) {
          pendingRoomStatusTimerRef.current.set(key, timer);
        }
      },
      onHousekeepingTaskCreated: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          taskId?: string;
          roomId?: string;
          roomNumber?: string | null;
          taskType?: string | null;
          priority?: string | null;
          assignedStaffName?: string | null;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        markHousekeepingAction([raw?.roomNumber, raw?.taskId], "CREATED");

        const isUrgent = raw?.priority === "URGENT" || raw?.priority === "HIGH";
        playRequestAlertSound(isUrgent);

        const roomKey = raw?.roomNumber ? String(raw.roomNumber).trim() : (raw?.roomId ?? raw?.taskId ?? "default");
        const roomLabel = raw?.roomNumber ? `P.${raw.roomNumber}` : "Buồng phòng";
        toast.info(`${roomLabel} • Cần dọn`, {
          id: `hotel-ops-room-${roomKey}`,
          description: raw?.assignedStaffName ? `Giao: ${raw.assignedStaffName}` : undefined,
          duration: isUrgent ? 4000 : 2500,
        });

        void invalidateHotelHousekeepingRealtimeQueries(targetQueryClient, hotelId);
      },
      onHousekeepingTaskClaimed: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          taskId?: string;
          roomId?: string;
          roomNumber?: string | null;
          assignedStaffName?: string | null;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        markHousekeepingAction([raw?.roomNumber, raw?.taskId], "CLAIMED");

        const roomKey = raw?.roomNumber ? String(raw.roomNumber).trim() : (raw?.roomId ?? raw?.taskId ?? "default");
        const roomLabel = raw?.roomNumber ? `P.${raw.roomNumber}` : "Phòng";
        toast.info(`${roomLabel} • Đã nhận dọn`, {
          id: `hotel-ops-room-${roomKey}`,
          description: raw?.assignedStaffName || undefined,
          duration: 2500,
        });

        void invalidateHotelHousekeepingRealtimeQueries(targetQueryClient, hotelId);
      },
      onHousekeepingTaskStarted: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          taskId?: string;
          roomId?: string;
          roomNumber?: string | null;
          assignedStaffName?: string | null;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        markHousekeepingAction([raw?.roomNumber, raw?.taskId], "STARTED");

        const roomKey = raw?.roomNumber ? String(raw.roomNumber).trim() : (raw?.roomId ?? raw?.taskId ?? "default");
        const roomLabel = raw?.roomNumber ? `P.${raw.roomNumber}` : "Phòng";
        toast.info(`${roomLabel} • Đang dọn`, {
          id: `hotel-ops-room-${roomKey}`,
          duration: 2500,
        });

        void invalidateHotelHousekeepingRealtimeQueries(targetQueryClient, hotelId);
      },
      onHousekeepingTaskBlocked: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          taskId?: string;
          roomId?: string;
          roomNumber?: string | null;
          reason?: string | null;
          note?: string | null;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        markHousekeepingAction([raw?.roomNumber, raw?.taskId], "BLOCKED");

        playRequestAlertSound(true);

        const roomKey = raw?.roomNumber ? String(raw.roomNumber).trim() : (raw?.roomId ?? raw?.taskId ?? "default");
        const roomLabel = raw?.roomNumber ? `P.${raw.roomNumber}` : "Buồng phòng";
        const reasonText = raw?.reason || raw?.note;

        toast.warning(`${roomLabel} • Tạm hoãn dọn`, {
          id: `hotel-ops-room-${roomKey}`,
          description: reasonText || undefined,
          duration: 4500,
        });

        void invalidateHotelHousekeepingRealtimeQueries(targetQueryClient, hotelId);
      },
      onHousekeepingTaskCompleted: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          taskId?: string;
          roomId?: string;
          roomNumber?: string | null;
          assignedStaffName?: string | null;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        markHousekeepingAction([raw?.roomNumber, raw?.taskId], "COMPLETED");

        const roomKey = raw?.roomNumber ? String(raw.roomNumber).trim() : (raw?.roomId ?? raw?.taskId ?? "default");
        const roomLabel = raw?.roomNumber ? `P.${raw.roomNumber}` : "Phòng";
        toast.success(`${roomLabel} • Đã dọn xong`, {
          id: `hotel-ops-room-${roomKey}`,
          duration: 2500,
        });

        void invalidateHotelHousekeepingRealtimeQueries(targetQueryClient, hotelId);
        void invalidateHotelRealtimeQueries(targetQueryClient, hotelId);
      },
      onHousekeepingTaskReopened: (event: unknown) => {
        const raw = event as {
          hotelId?: string;
          taskId?: string;
          roomId?: string;
          roomNumber?: string | null;
          reason?: string | null;
        } | null;

        if (raw?.hotelId && raw.hotelId !== hotelId) return;

        markHousekeepingAction([raw?.roomNumber, raw?.taskId], "REOPENED");

        playRequestAlertSound(false);

        const roomKey = raw?.roomNumber ? String(raw.roomNumber).trim() : (raw?.roomId ?? raw?.taskId ?? "default");
        const roomLabel = raw?.roomNumber ? `P.${raw.roomNumber}` : "Phòng";
        toast.warning(`${roomLabel} • Cần dọn lại`, {
          id: `hotel-ops-room-${roomKey}`,
          duration: 3500,
        });

        void invalidateHotelHousekeepingRealtimeQueries(targetQueryClient, hotelId);
      },
      onReconnect: () => {
        void invalidateHotelRequestRealtimeQueries(targetQueryClient, hotelId);
        void invalidateHotelHousekeepingRealtimeQueries(targetQueryClient, hotelId);
        void invalidateHotelRealtimeQueries(targetQueryClient, hotelId);
      },
    }),
    [hotelId, router, targetQueryClient],
  );

  useOwnerRequestRealtime(hotelId, handlers, {
    showConnectionToasts: true,
  });

  return null;
}
