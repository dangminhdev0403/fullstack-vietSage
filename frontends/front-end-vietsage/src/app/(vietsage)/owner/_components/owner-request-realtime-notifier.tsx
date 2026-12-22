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
        toast.dismiss(`owner-realtime-error-${hotelId}`);
        toast.success("Realtime đã kết nối", {
          id: "owner-realtime-ready",
          description: "Thông báo yêu cầu mới sẽ xuất hiện tự động.",
          duration: 2000,
        });
      },
      onCreated: (request: StaffRequestListItem) => {
        const isUrgent = request.priority === "URGENT";
        const href = `/owner/hotels/${hotelId}/requests?requestId=${encodeURIComponent(request.id)}${isUrgent ? "&urgentPanel=1" : ""}`;

        playRequestAlertSound(isUrgent, { hotelId, dedupKey: request.id });

        toast[isUrgent ? "error" : "success"](
          isUrgent ? "Yêu cầu khẩn cấp từ khách" : "Có yêu cầu mới từ khách",
          {
            id: `owner-request-created-${request.id}`,
            description: `Phòng ${request.roomNumber} - ${request.displayName}`,
            duration: isUrgent ? 20000 : 10_000,
            action: {
              label: isUrgent ? "Xử lý ngay" : "Xem ngay",
              onClick: (event) => {
                const activeWorkflow = detectActiveOperationalWorkflow(href);
                if (activeWorkflow) {
                  event.preventDefault();
                }
                void (async () => {
                  const canNavigate = await confirmRealtimeNavigationIfBusy(href, activeWorkflow);
                  if (!canNavigate) return;
                  toast.dismiss(`owner-request-created-${request.id}`);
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
          toast.dismiss(`owner-request-created-${request.id}`);
        }

        if (status === "CANCELLED") {
          toast.dismiss(`owner-request-created-${request.id}`);
          toast.warning(
            `Phòng ${request.roomNumber ?? ""} đã HỦY yêu cầu`,
            {
              id: `owner-request-cancelled-${request.id}`,
              description: `Khách hàng vừa hủy yêu cầu ${request.displayName ?? ""}`,
              duration: 8000,
              action: {
                label: "Xem ngay",
                onClick: (event) => {
                  const targetUrl = `/owner/hotels/${hotelId}/requests?requestId=${encodeURIComponent(request.id)}`;
                  const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
                  if (activeWorkflow) {
                    event.preventDefault();
                  }
                  void (async () => {
                    const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                    if (!canNavigate) return;
                    toast.dismiss(`owner-request-cancelled-${request.id}`);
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
          toast.dismiss(`owner-request-created-${request.id}`);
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
          const threadRoom = raw.thread?.roomNumber ? `Phòng ${raw.thread.roomNumber}` : "";
          const messageKey = raw.thread?.roomNumber || raw.message.id || "guest";
          toast.info("Có tin nhắn mới từ khách", {
            id: `owner-message-${messageKey}`,
            description: threadRoom ? `${threadRoom}: ${raw.message.body ?? ""}` : (raw.message.body ?? ""),
            duration: 8000,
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

        const roomLabel = raw?.roomNumber ? `Phòng ${raw.roomNumber}` : "Khách lưu trú";
        const guestName = raw?.guestDisplayName ?? "Khách hàng";
        const serviceName =
          raw?.items && raw.items.length > 1
            ? `${raw.items[0].serviceName} (+${raw.items.length - 1} mục khác)`
            : (raw?.serviceName ?? "Dịch vụ đối tác");

        toast.success("Có yêu cầu dịch vụ đối tác mới", {
          id: `owner-ext-order-${orderKey}`,
          description: `${roomLabel} - ${guestName}: ${serviceName}`,
          duration: 10000,
          action: {
            label: "Xem ngay",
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
          const orderNum = raw.orderNumber ? ` #${raw.orderNumber}` : "";
          const roomLabel = raw.roomNumber ? ` · Phòng ${raw.roomNumber}` : "";
          toast.info(`Đối tác đã tiếp nhận đơn${orderNum}${roomLabel}`, {
            id: `owner-ext-ack-${raw.orderId ?? "latest"}`,
            description: raw.serviceName ?? "Dịch vụ ngoài",
            duration: 5000,
          });
        } else if (raw?.status === "REJECTED") {
          const orderNum = raw.orderNumber ? ` #${raw.orderNumber}` : "";
          toast.warning(`Đối tác đã từ chối đơn${orderNum}`, {
            id: `owner-ext-rej-${raw.orderId ?? "latest"}`,
            description: raw.serviceName ?? "Dịch vụ ngoài",
            duration: 5000,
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
          ? `Phòng #${raw.roomNumber}`
          : raw?.roomType
            ? `Hạng ${raw.roomType}`
            : "Chờ phân phòng";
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
              ? ` • Đã cọc ${paidDeposit.toLocaleString("vi-VN")} / ${totalNum.toLocaleString("vi-VN")} ${currency}`
              : ` • Đã cọc ${paidDeposit.toLocaleString("vi-VN")} ${currency}`;
        } else if (raw?.amount) {
          const num = Number(raw.amount);
          if (!Number.isNaN(num) && num > 0) {
            amountText = ` • ${num.toLocaleString("vi-VN")} ${currency}`;
          }
        }

        const title = isDirect
          ? "Khách thanh toán thành công!"
          : hasDeposit
            ? `Đơn đã cọc mới từ ${ota}!`
            : `Đơn đặt phòng mới từ ${ota}!`;

        toast.success(title, {
          id: `channel-booking-${bookingKey}`,
          description: `${roomInfo} • Khách: ${guest}${amountText}`,
          duration: 12_000,
          action: {
            label: "Xem sơ đồ",
            onClick: (event) => {
              const targetUrl = `/owner/hotels/${hotelId}/rooms?flow=arrivals&range=upcoming`;
              const activeWorkflow = detectActiveOperationalWorkflow(targetUrl);
              if (activeWorkflow) {
                event.preventDefault();
              }
              void (async () => {
                const canNavigate = await confirmRealtimeNavigationIfBusy(targetUrl, activeWorkflow);
                if (!canNavigate) return;
                toast.dismiss(`channel-booking-${bookingKey}`);
                router.push(targetUrl);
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
        const codeDisplay = raw?.reservationCode ? `(${raw.reservationCode}) ` : "";

        toast.warning("Đơn đặt phòng đã HỦY", {
          id: `channel-booking-cancelled-${bookingKey}`,
          description: `Đơn từ ${raw?.otaName || "kênh đặt phòng"} ${codeDisplay}đã hủy. Đã giải phóng phòng trống trong PMS.`,
          duration: 10_000,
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
          AVAILABLE: "TRỐNG (sẵn sàng đón khách)",
          PROCESSING: "CHỜ DỌN DẸP",
          MAINTENANCE: "BẢO TRÌ",
          BLOCKED: "ĐÃ KHÓA",
          OCCUPIED: "ĐANG CÓ KHÁCH",
          RESERVED: "ĐẶT TRƯỚC",
        };

        const roomLabel = raw?.roomNumber ? `Phòng ${raw.roomNumber}` : "Phòng";
        const targetLabel = raw?.status ? (statusLabels[raw.status] ?? raw.status) : "mới";

        const roomKey = raw?.roomNumber ? String(raw.roomNumber).trim() : (raw?.roomId ?? "default");

        toast.info(`${roomLabel} đã cập nhật trạng thái`, {
          id: `owner-room-status-${roomKey}`,
          description: `Trạng thái: ${targetLabel}. Sơ đồ phòng đã đồng bộ tự động.`,
          duration: 4000,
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
