"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useServiceTenantRealtime } from "@/features/request-realtime/use-service-tenant-request-realtime";
import { playRequestAlertSound } from "@/features/request-realtime/audio-notifier";

export function ServiceTenantRealtimeNotifier() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const handlers = useMemo(
    () => ({
      onReady: () => {
        toast.success("Đã kết nối", {
          id: "service-tenant-realtime-ready",
          duration: 1500,
        });
      },
      onExternalOrderCreated: (event: unknown) => {
        playRequestAlertSound(false);

        const raw = event as {
          orderId?: string;
          orderNumber?: string;
          serviceName?: string;
          items?: Array<{ serviceName: string; quantity?: number }>;
          roomNumber?: string;
          guestDisplayName?: string;
        } | null;

        const room = raw?.roomNumber ? ` • P.${raw.roomNumber}` : "";
        const service =
          raw?.items && raw.items.length > 1
            ? `${raw.items[0].serviceName} (+${raw.items.length - 1})`
            : (raw?.serviceName ?? "Dịch vụ đối tác");

        toast.info(`Đơn dịch vụ mới${room}`, {
          id: `service-tenant-order-${raw?.orderId ?? Date.now()}`,
          description: `${service}${raw?.guestDisplayName ? ` • ${raw.guestDisplayName}` : ""}`,
          duration: 6000,
          action: {
            label: "Xem",
            onClick: () => {
              void queryClient.invalidateQueries({ queryKey: ["vietsage", "service-portal"] });
              router.refresh();
              router.push("/service/orders");
            },
          },
        });

        void queryClient.invalidateQueries({ queryKey: ["vietsage", "service-portal"] });
        router.refresh();
      },
      onExternalOrderStatusChanged: (event: unknown) => {
        const raw = event as { orderId?: string; status?: string } | null;
        if (raw?.orderId) {
          toast.info("Đơn dịch vụ đã cập nhật", {
            id: `service-tenant-order-${raw.orderId}`,
            duration: 3500,
          });
        }
        void queryClient.invalidateQueries({ queryKey: ["vietsage", "service-portal"] });
      },
      onExternalOrderHotelAcknowledged: (event: unknown) => {
        const raw = event as { orderNumber?: string } | null;
        toast.success("Khách sạn đã tiếp nhận đơn", {
          id: `service-tenant-order-ack-${raw?.orderNumber ?? "latest"}`,
          duration: 4000,
        });
        void queryClient.invalidateQueries({ queryKey: ["vietsage", "service-portal"] });
      },
      onExternalOrderVoucherIssued: (event: unknown) => {
        const raw = event as { orderNumber?: string; voucherNumber?: string } | null;
        const code = raw?.voucherNumber ? `: ${raw.voucherNumber}` : "";
        toast.success(`Đã cấp mã phiếu${code}`, {
          id: `service-tenant-voucher-issued-${raw?.voucherNumber ?? "latest"}`,
          duration: 5000,
        });
        void queryClient.invalidateQueries({ queryKey: ["vietsage", "service-portal"] });
      },
      onPartnerSettlementCreated: () => {
        toast.success("Có khoản quyết toán mới", {
          id: "service-tenant-settlement-latest",
          duration: 5000,
          action: {
            label: "Xem",
            onClick: () => router.push("/service/settlements"),
          },
        });
        void queryClient.invalidateQueries({ queryKey: ["vietsage", "service-portal"] });
      },
      onPartnerSettlementUpdated: () => {
        toast.info("Đã cập nhật quyết toán", {
          id: "service-tenant-settlement-latest",
          duration: 3500,
        });
        void queryClient.invalidateQueries({ queryKey: ["vietsage", "service-portal"] });
      },
      onReconnect: () => {
        void queryClient.invalidateQueries({ queryKey: ["vietsage", "service-portal"] });
      },
    }),
    [queryClient, router],
  );

  useServiceTenantRealtime(handlers);

  return null;
}
