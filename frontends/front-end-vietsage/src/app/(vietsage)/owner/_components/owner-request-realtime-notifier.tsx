"use client";

import { useEffect, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import type { StaffRequestListItem } from "@/features/hotel-ops/types/hotel-ops-contract";
import { useOwnerHotelsQuery } from "@/features/owner/queries/use-owner-hotels-query";
import {
  playMessageAlertSound,
  playRequestAlertSound,
  refreshStationAudioDelegation,
} from "@/features/request-realtime/audio-notifier";
import { useOwnerRequestRealtime } from "@/features/request-realtime/use-owner-request-realtime";
import {
  invalidateHotelMessageRealtimeQueries,
  invalidateHotelRealtimeQueries,
  invalidateHotelRequestRealtimeQueries,
} from "@/features/hotel-ops/utils/invalidate-hotel-realtime-queries";
import {
  confirmRealtimeNavigationIfBusy,
  detectActiveOperationalWorkflow,
} from "@/features/hotel-ops/utils/active-workflow-guard";
import { isOperationalResetActive } from "@/features/request-realtime/operational-reset-silence";

function requestQueuePath(hotelId: string, options?: { urgentPanel?: boolean }) {
  const path = `/owner/hotels/${hotelId}/requests`;
  return options?.urgentPanel ? `${path}?urgentPanel=1` : path;
}

function OwnerHotelRequestRealtimeNotifier({ hotelId }: { hotelId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();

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
    return () => {
      window.removeEventListener("focus", handleFocus);
      window.clearInterval(intervalId);
    };
  }, [hotelId]);

  const handlers = useMemo(
    () => ({
      onReady: () => {
        toast.success("Đã kết nối", {
          id: `realtime-connection-${hotelId}`,
          duration: 1500,
        });
      },
      onCreated: (request: StaffRequestListItem) => {
        const isUrgent = request.priority === "URGENT";
        const href = `/owner/hotels/${hotelId}/requests?requestId=${encodeURIComponent(request.id)}${isUrgent ? "&urgentPanel=1" : ""}`;

        playRequestAlertSound(isUrgent, { hotelId, dedupKey: request.id });

        toast[isUrgent ? "error" : "success"](
          isUrgent ? "Yêu cầu khẩn" : "Yêu cầu mới",
          {
            id: `owner-request-${request.id}`,
            description: `P.${request.roomNumber} • ${request.displayName}`,
            duration: isUrgent ? 6000 : 4000,
            action: {
              label: isUrgent ? "Xử lý" : "Xem",
              onClick: (event) => {
                const activeWorkflow = detectActiveOperationalWorkflow(href);
                if (activeWorkflow) {
                  event.preventDefault();
                }
                void (async () => {
                  const canNavigate = await confirmRealtimeNavigationIfBusy(href, activeWorkflow);
                  if (!canNavigate) return;
                  toast.dismiss(`owner-request-${request.id}`);
                  void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
                  router.refresh();
                  router.push(href);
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

        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
        router.refresh();
      },
      onUpdated: (request: Partial<StaffRequestListItem> & { id: string }) => {
        const status = String(request.status ?? "");
        if (status && status !== "PENDING") {
          toast.dismiss(`owner-request-${request.id}`);
        }

        if (status === "CANCELLED") {
          toast.dismiss(`owner-request-${request.id}`);
          toast.warning(
            request.roomNumber ? `P.${request.roomNumber} hủy yêu cầu` : "Khách hủy yêu cầu",
            {
              id: `owner-request-${request.id}`,
              duration: 3500,
              action: {
                label: "Xem",
                onClick: (event) => {
                  const targetUrl = `/owner/hotels/${hotelId}/requests?requestId=${encodeURIComponent(request.id)}`;
                  const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
                  if (activeWorkflow) {
                    event.preventDefault();
                  }
                  void (async () => {
                    const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                    if (!canNavigate) return;
                    toast.dismiss(`owner-request-${request.id}`);
                    void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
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
        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
        router.refresh();
      },
      onAnswered: (request?: Partial<StaffRequestListItem> & { id?: string }) => {
        if (request?.id) {
          toast.dismiss(`owner-request-${request.id}`);
        }
        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
      },
      onGuestMessageCreated: (event: unknown) => {
        void invalidateHotelMessageRealtimeQueries(queryClient, hotelId);
        const raw = event as {
          hotelId?: string;
          thread?: { roomNumber?: string };
          message?: { id?: string; senderType?: string; body?: string };
        } | null;

        if (raw?.hotelId !== hotelId) return;

        if (raw.message?.senderType === "GUEST") {
          playMessageAlertSound({ dedupKey: raw.message.id });
          const threadRoom = raw.thread?.roomNumber ? `P.${raw.thread.roomNumber}` : "";
          const messageKey = raw.thread?.roomNumber || raw.message.id || "guest";
          toast.info("Tin nhắn mới", {
            id: `owner-message-${messageKey}`,
            description: threadRoom ? `${threadRoom}: ${raw.message.body ?? ""}` : (raw.message.body ?? ""),
            duration: 3000,
          });
        }
      },
      onConversationClosed: () => {
        void invalidateHotelMessageRealtimeQueries(queryClient, hotelId);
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
          id: `owner-ext-order-${orderKey}`,
          description: `${roomLabel} • ${guestName}: ${serviceName}`,
          duration: 4500,
          action: {
            label: "Xem",
            onClick: (event) => {
              const targetUrl = `/owner/hotels/${hotelId}/requests?tab=external${raw?.orderId ? `&orderId=${encodeURIComponent(raw.orderId)}` : ""}`;
              const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
              if (activeWorkflow) {
                event.preventDefault();
              }
              void (async () => {
                const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                if (!canNavigate) return;
                toast.dismiss(`owner-ext-order-${orderKey}`);
                void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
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

        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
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
          toast.dismiss(`owner-ext-order-${raw.orderId}`);
        }
        if (raw?.status === "ACKNOWLEDGED") {
          const roomLabel = raw.roomNumber ? ` • P.${raw.roomNumber}` : "";
          toast.info(`Đối tác đã nhận đơn${roomLabel}`, {
            id: `owner-ext-status-${raw.orderId ?? "latest"}`,
            description: raw.serviceName ?? "Dịch vụ đối tác",
            duration: 3500,
          });
        } else if (raw?.status === "REJECTED") {
          const roomLabel = raw.roomNumber ? ` • P.${raw.roomNumber}` : "";
          toast.warning(`Đối tác từ chối đơn${roomLabel}`, {
            id: `owner-ext-status-${raw.orderId ?? "latest"}`,
            description: raw.serviceName ?? "Dịch vụ đối tác",
            duration: 4500,
          });
        }
        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
        router.refresh();
      },
      onExternalOrderHotelAcknowledged: (event: unknown) => {
        const raw = event as { orderId?: string } | null;
        if (raw?.orderId) {
          toast.dismiss(`owner-ext-order-${raw.orderId}`);
        }
        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
        router.refresh();
      },
      onExternalOrderVoucherIssued: () => {
        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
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

        const bookingKey = raw?.bookingId || raw?.reservationCode || "latest";
        playRequestAlertSound(true, { dedupKey: `ota-${bookingKey}` });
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
          id: `channel-booking-${bookingKey}`,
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
              const targetUrl = `/owner/hotels/${hotelId}/rooms${
                searchTerm ? `?prioritySearch=${encodeURIComponent(searchTerm)}` : ""
              }`;
              const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
              if (activeWorkflow) {
                event.preventDefault();
              }
              void (async () => {
                const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                if (!canNavigate) return;
                toast.dismiss(`channel-booking-${bookingKey}`);
                void invalidateHotelRealtimeQueries(queryClient, hotelId);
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

        void invalidateHotelRealtimeQueries(queryClient, hotelId);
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
          id: `channel-booking-${bookingKey}`,
          description: `${raw?.otaName || "Kênh đặt phòng"} • Đã trả phòng trống`,
          duration: 5000,
        });

        void invalidateHotelRealtimeQueries(queryClient, hotelId);
        router.refresh();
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

        void invalidateHotelRealtimeQueries(queryClient, hotelId);

        if (isOperationalResetActive(hotelId)) {
          return;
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

        const roomKey = raw?.roomNumber ? String(raw.roomNumber).trim() : (raw?.roomId ?? "default");

        toast.info(`${roomLabel} • ${targetLabel}`, {
          id: `owner-room-${roomKey}`,
          duration: 2500,
        });
      },
      onReconnect: () => {
        void invalidateHotelRequestRealtimeQueries(queryClient, hotelId);
      },
    }),
    [hotelId, queryClient, router],
  );

  useOwnerRequestRealtime(hotelId, handlers, {
    showConnectionToasts: true,
  });

  return null;
}

export function OwnerRequestRealtimeNotifier() {
  const params = useParams<{ hotelId?: string }>();
  const hotelsQuery = useOwnerHotelsQuery();
  const hotels = hotelsQuery.data?.items ?? [];
  const activeHotelId =
    (typeof params?.hotelId === "string" && params.hotelId) || hotels[0]?.id;

  if (!activeHotelId) return null;

  return <OwnerHotelRequestRealtimeNotifier key={activeHotelId} hotelId={activeHotelId} />;
}
