"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useUrlTabState } from "@/core/navigation/use-url-tab-state";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import type { Hotel } from "@/features/admin/types/admin-contract";
import type {
  HotelRoomSummary,
  HotelServiceCategory,
  HotelServiceItem,
} from "@/features/hotel-ops/types/hotel-ops-contract";
import { OwnerRoomsClient } from "../room-management/owner-rooms-client";
import { StaffManagementClient } from "@/features/staff-management/components/staff-management-client";
import { OwnerServiceCatalogClient } from "../services/owner-service-catalog-client";
import { OwnerNearbyProvidersClient } from "@/features/local-partners/components/staff-local-partners-client";
import { KbttConnectionPage } from "@/features/kbtt/components/kbtt-connection-page";
import { ChannexHubTab } from "@/features/channel-manager/components/channex-hub-tab";
import { CameraIntegrationTab } from "@/features/camera/components/camera-integration-tab";
import { HotelConfirmationTemplateForm } from "@/features/hotel-ops/components/booking-confirmation-modal";

import type { OwnerSettingsTab } from "@/features/owner/utils/owner-settings";
export type { OwnerSettingsTab } from "@/features/owner/utils/owner-settings";

type Props = {
  availableTabs: OwnerSettingsTab[];
  activeTab: OwnerSettingsTab;
  canManageTemplate: boolean;
  canManageServices: boolean;
  canViewKbtt: boolean;
  canViewChannels: boolean;
  canViewCamera: boolean;
  canManageCamera: boolean;
  hotelId: string;
  hotel: Readonly<Hotel> | null;
  tenantId: string | null;
  initialRooms: HotelRoomSummary[];
  initialRoomTotal: number;
  initialCategories: HotelServiceCategory[];
  initialItems: HotelServiceItem[];
  canManageStaff: boolean;
  canManagePartners: boolean;
  canManageKbtt: boolean;
  canManageChannels: boolean;
  settingsBasePath?: string;
  eyebrow?: string;
  qrExportPath?: string;
};

const SETTINGS_TABS: Array<{
  id: OwnerSettingsTab;
  label: string;
  icon: string;
  description: string;
}> = [
  {
    id: "rooms",
    label: "Cấu hình phòng",
    icon: "meeting_room",
    description: "Quản lý danh mục hạng phòng, giá niêm yết và số lượng phòng vật lý.",
  },
  {
    id: "staff",
    label: "Nhân viên & Phân công",
    icon: "badge",
    description: "Thêm nhân viên, cấp tài khoản và phân quyền quản trị vận hành.",
  },
  {
    id: "services",
    label: "Danh mục dịch vụ",
    icon: "room_service",
    description: "Cấu hình menu tiện ích, đồ uống, dịch vụ kèm giá bán cho khách.",
  },
  {
    id: "partners",
    label: "Đối tác liên kết",
    icon: "handshake",
    description: "Kết nối nhà cung cấp tour, xe, giặt là và các dịch vụ địa phương.",
  },
  {
    id: "integrations",
    label: "Tích hợp hệ thống",
    icon: "hub",
    description: "Cấu hình khai báo lưu trú và phân phối đa kênh OTA.",
  },
  {
    id: "confirmation-template",
    label: "Mẫu phiếu xác nhận",
    icon: "receipt_long",
    description: "Cấu hình mẫu phiếu xác nhận đặt phòng của khách sạn: tiêu đề, chính sách nhận/trả phòng, logo và ghi chú.",
  },
];

type IntegrationSubTab = "kbtt" | "channels" | "camera";
const INTEGRATION_SUB_TABS: readonly IntegrationSubTab[] = ["kbtt", "channels", "camera"];
// Query param của các tab con nhúng trong trang cài đặt (xem từng component con).
const SETTINGS_SUB_TAB_PARAMS = ["integration", "catalogTab", "roomLayout", "partnerTab"] as const;

export function OwnerHotelSettingsClient({
  availableTabs, activeTab, canManageTemplate, canManageServices, canViewKbtt, canViewChannels,
  hotelId,
  hotel,
  tenantId,
  initialRooms,
  initialRoomTotal,
  initialCategories,
  initialItems,
  canManageStaff,
  canManagePartners,
  canManageKbtt,
  canManageChannels,
  canViewCamera,
  canManageCamera,
  settingsBasePath,
  eyebrow = "CÀI ĐẶT CHỦ KHÁCH SẠN",
  qrExportPath,
}: Props) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const integrationTabs = INTEGRATION_SUB_TABS.filter((tab) =>
    tab === "kbtt" ? canViewKbtt : tab === "channels" ? canViewChannels : true,
  );
  const [integrationsSubTab, setIntegrationsSubTab] = useUrlTabState<IntegrationSubTab>({
    param: "integration",
    values: integrationTabs,
    defaultValue: integrationTabs[0] ?? "camera",
  });

  const resolvedSettingsBasePath = settingsBasePath ?? `/owner/hotels/${encodeURIComponent(hotelId)}/settings`;

  const handleTabChange = (tab: OwnerSettingsTab) => {
    const query = new URLSearchParams(searchParams.toString());
    query.set("tab", tab);
    // Tab con thuộc tab cũ không mang sang tab mới.
    for (const subParam of SETTINGS_SUB_TAB_PARAMS) query.delete(subParam);
    router.replace(`${resolvedSettingsBasePath}?${query.toString()}`, { scroll: false });
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Header */}
      <header>
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[var(--secondary)]">
          {eyebrow}
        </p>
        <h1 className="vs-display mt-2 text-4xl font-semibold text-[var(--primary)] text-balance">
          Thiết lập khách sạn
        </h1>
      </header>

      {/* Tabs Bar */}
      <nav
        role="tablist"
        aria-label="Cài đặt khách sạn"
        className="flex gap-1.5 overflow-x-auto border-b border-[#e5ddcd] pb-px scrollbar-thin md:hidden"
      >
        {SETTINGS_TABS.filter((tab) => availableTabs.includes(tab.id)).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => handleTabChange(tab.id)}
              className={`min-h-11 shrink-0 flex items-center gap-2 rounded-t-xl border-b-2 px-4 py-2.5 text-base font-bold transition-all focus:outline-none focus:ring-2 focus:ring-[#735c00]/30 cursor-pointer whitespace-nowrap ${
                isActive
                  ? "border-[#735c00] bg-white text-[#735c00] shadow-2xs font-black"
                  : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <VsIcon name={tab.icon} className="text-base" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Tab Panels */}
      <div className="space-y-6">
        {activeTab === "rooms" && (
          <section className="space-y-4">
            <OwnerRoomsClient
              key={hotelId}
              hotelId={hotelId}
              initialRooms={initialRooms}
              initialTotal={initialRoomTotal}
              surfaceMode="settings"
              qrExportPath={qrExportPath}
            />
          </section>
        )}

        {activeTab === "staff" && (
          <section className="space-y-4">
            {tenantId ? (
              <StaffManagementClient
                scope={{ surface: "owner", tenantId }}
                canManage={canManageStaff}
                initialHotelId={hotelId}
                onHotelPath={`/owner/hotels/${encodeURIComponent(hotelId)}/settings?tab=staff`}
              />
            ) : (
              <div className="rounded-xl bg-[var(--surface-container-low)] p-8 text-center text-sm text-[var(--on-surface-variant)]">
                Không tìm thấy thông tin đơn vị quản lý khách sạn này.
              </div>
            )}
          </section>
        )}

        {activeTab === "services" && (
          <section className="space-y-4">
            <OwnerServiceCatalogClient
              key={hotelId}
              hotelId={hotelId}
              canManage={canManageServices}
              hasGoogleSheetConfig={Boolean(hotel?.googleSheetId)}
              initialCategories={initialCategories}
              initialItems={initialItems}
            />
          </section>
        )}

        {activeTab === "partners" && (
          <section className="space-y-4">
            <OwnerNearbyProvidersClient
              hotelId={hotelId}
              canManage={canManagePartners}
              canSettle={false}
            />
          </section>
        )}

        {activeTab === "integrations" && (
          <section className="space-y-6">
            <div className="flex gap-2 border-b border-slate-200 pb-2">
              <button
                type="button"
                disabled={!canViewKbtt}
                onClick={() => setIntegrationsSubTab("kbtt")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                  integrationsSubTab === "kbtt"
                    ? "bg-[#123d2a] text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                <VsIcon name="security" className="text-base" />
                <span>Khai báo lưu trú</span>
              </button>
              <button
                type="button"
                disabled={!canViewChannels}
                onClick={() => setIntegrationsSubTab("channels")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                  integrationsSubTab === "channels"
                    ? "bg-[#123d2a] text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                <VsIcon name="hub" className="text-base" />
                <span>Kênh bán phòng OTA</span>
              </button>
              {canViewCamera ? <button
                type="button"
                onClick={() => setIntegrationsSubTab("camera")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer whitespace-nowrap ${
                  integrationsSubTab === "camera"
                    ? "bg-[#123d2a] text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                <VsIcon name="videocam" className="text-base" />
                <span>Camera giám sát</span>
              </button> : null}
            </div>

            {integrationsSubTab === "kbtt" ? (
              <KbttConnectionPage
                hotelId={hotelId}
                canManage={canManageKbtt}
                canManageAutoSubmit={canManageKbtt}
              />
            ) : integrationsSubTab === "channels" ? (
              <ChannexHubTab
                hotelId={hotelId}
                roleScope="owner"
                canManage={canManageChannels}
              />
            ) : canViewCamera ? (
              <CameraIntegrationTab
                hotelId={hotelId}
                canManage={canManageCamera}
                timezone={hotel?.timezone}
              />
            ) : null}
          </section>
        )}

        {activeTab === "confirmation-template" && hotel && (
          <section className="space-y-4">
            <HotelConfirmationTemplateForm
              hotelId={hotelId}
              canManage={canManageTemplate}
              hotel={hotel}
              variant="full"
            />
          </section>
        )}
      </div>
    </div>
  );
}
