import type { DashboardNavItem } from "../types/workspace-navigation";
// @ts-expect-error Node's strip-types runner requires the explicit TypeScript extension.
import { FRONTDESK_HN2N_CCCD_SCANNER, HOTEL_BREAKFAST_ORDERING, HOTEL_CHANNEL_MANAGER } from "../../hotel-features/hotel-features.ts";

import type {
  WorkspaceDefinition,
  WorkspaceNavigationDefinition,
  WorkspacePersona,
  WorkspaceRegistry,
  WorkspaceRegistryExtension,
  WorkspaceWidgetDefinition,
} from "../types/workspace-registry";

export type {
  WorkspaceDefinition,
  WorkspaceWidgetDefinition,
} from "../types/workspace-registry";

export type WorkspacePersonaId = Exclude<WorkspacePersona, "principal">;

const STAFF_PERSONAS: readonly WorkspacePersona[] = [
  "manager",
  "front_desk",
  "maintenance",
  "food_beverage",
];

const WORKSPACE_DEFINITIONS: Record<WorkspacePersonaId, WorkspaceDefinition> = {
  platform_admin: {
    persona: "platform_admin",
    eyebrow: "Hệ thống trung tâm",
    title: "Quản trị nền tảng",
    description: "Tenant, khách sạn, tài khoản và chính sách truy cập.",
    profileLabel: "Quản trị viên",
    homePath: "/admin/dashboard",
  },
  platform_finance: {
    persona: "platform_finance",
    eyebrow: "Tài chính & Công nợ",
    title: "Tài chính VietSage SaaS",
    description:
      "Quản lý hợp đồng tính phí SaaS, công nợ khách sạn và đối soát thanh toán.",
    profileLabel: "Kế toán nền tảng",
    homePath: "/finance/billing",
  },
  platform_sales: {
    persona: "platform_sales",
    eyebrow: "Kinh doanh",
    title: "Kinh doanh VietSage",
    description: "Khách sạn tiềm năng và lịch liên hệ.",
    profileLabel: "Nhân viên kinh doanh",
    homePath: "/sales/radar",
  },
  localmate_manager: {
    persona: "localmate_manager",
    eyebrow: "Mạng lưới LocalMate",
    title: "Quản trị LocalMate",
    description: "Quản lý hướng dẫn viên bản địa, thẩm định và kho tri thức AI.",
    profileLabel: "Quản trị viên LocalMate",
    homePath: "/localmate/guides",
  },
  owner: {
    persona: "owner",
    eyebrow: "Không gian chủ sở hữu",
    title: "Quản trị khách sạn",
    description: "Hiệu suất, tài chính, thiết lập và kết nối khách sạn.",
    profileLabel: "Chủ khách sạn",
    homePath: "/owner/dashboard",
  },
  manager: {
    persona: "manager",
    eyebrow: "Quản lý khách sạn",
    title: "Điều hành khách sạn",
    description:
      "Theo dõi yêu cầu, phòng, dịch vụ và công việc theo khách sạn.",
    profileLabel: "Quản lý khách sạn",
    homePath: "/staff",
  },
  front_desk: {
    persona: "front_desk",
    eyebrow: "Bộ phận lễ tân",
    title: "Quầy lễ tân",
    description: "Ưu tiên khách lưu trú, hàng đợi yêu cầu và xử lý tại quầy.",
    profileLabel: "Lễ tân",
    homePath: "/staff",
  },
  housekeeping: {
    persona: "housekeeping",
    eyebrow: "Bộ phận buồng phòng",
    title: "Vận hành buồng phòng",
    description: "Theo dõi và hoàn thành công việc buồng phòng được phân công.",
    profileLabel: "Buồng phòng",
    homePath: "/staff",
  },
  maintenance: {
    persona: "maintenance",
    eyebrow: "Bộ phận kỹ thuật",
    title: "Vận hành kỹ thuật",
    description: "Theo dõi và xử lý yêu cầu kỹ thuật theo phạm vi khách sạn.",
    profileLabel: "Kỹ thuật",
    homePath: "/staff",
  },
  food_beverage: {
    persona: "food_beverage",
    eyebrow: "Vận hành ẩm thực",
    title: "Ẩm thực khách sạn",
    description:
      "Theo dõi yêu cầu ẩm thực và danh mục dịch vụ theo phạm vi khách sạn.",
    profileLabel: "Ẩm thực",
    homePath: "/staff",
  },
  service_partner: {
    persona: "service_partner",
    eyebrow: "Đối tác dịch vụ",
    title: "Cổng đối tác dịch vụ",
    description: "Xử lý đơn dịch vụ, bảng giá và đối soát công nợ với khách sạn.",
    profileLabel: "Đối tác dịch vụ",
    homePath: "/service/orders",
  },
};

const ROLE_ALIASES: Record<string, WorkspacePersona> = {
  SUPER_ADMIN: "platform_admin",
  ADMIN: "platform_admin",
  PLATFORM_FINANCE: "platform_finance",
  PLATFORM_SALES: "platform_sales",
  TENANT_OWNER: "owner",
  HOTEL_MANAGER: "front_desk",
  HOTEL_FRONTDESK: "front_desk",
  HOUSEKEEPING: "housekeeping",
  HOTEL_HOUSEKEEPING: "housekeeping",
  MAINTENANCE: "maintenance",
  HOTEL_MAINTENANCE: "maintenance",
  HOTEL_FNB: "food_beverage",
  SERVICE_STAFF: "service_partner",
  LOCALMATE_MANAGER: "localmate_manager",
  LOCALMATE: "localmate_manager",
  LOCAL_MATE: "localmate_manager",
  LOCALMATE_GUIDE: "localmate_manager",
  LOCAL_MATE_GUIDE: "localmate_manager",
  LOCALMATE_COORDINATOR: "localmate_manager",
  LOCAL_MATE_COORDINATOR: "localmate_manager",
};

const NAVIGATION: readonly WorkspaceNavigationDefinition[] = [
  {
    key: "admin.home",
    personas: ["platform_admin"],
    href: "/admin/dashboard",
    label: "Tổng quan nền tảng",
    icon: "dashboard",
    order: 10,
    section: "OVERVIEW",
  },
  {
    key: "admin.hotels",
    personas: ["platform_admin"],
    href: "/admin/hotels",
    label: "Khách sạn",
    icon: "hotel",
    order: 20,
    section: "OPERATIONS",
    anyCapabilities: [
      "platform.hotels.view",
      "platform.hotels.manage",
      "platform.hotel-reports.view",
    ],
  },
  {
    key: "admin.channel-manager",
    personas: ["platform_admin"],
    href: "/admin/channel-manager",
    label: "Kênh bán & OTA",
    icon: "hub",
    order: 22,
    section: "OPERATIONS",
    anyCapabilities: ["platform.hotels.manage"],
  },
  {
    key: "sales.radar",
    personas: ["platform_sales", "platform_admin"],
    href: "/sales/radar",
    label: "VietRadar",
    icon: "explore",
    order: 23,
    section: "OPERATIONS",
    anyCapabilities: ["platform.radar.view", "platform.radar.manage"],
  },
  {
    key: "admin.users",
    personas: ["platform_admin"],
    href: "/admin/users",
    label: "Người dùng",
    icon: "group",
    order: 30,
    section: "ADMINISTRATION",
    anyCapabilities: ["platform.users.view", "platform.users.manage"],
  },
  {
    key: "admin.access",
    personas: ["platform_admin"],
    href: "/admin/permissions",
    label: "Vai trò & Quyền",
    icon: "verified_user",
    order: 40,
    section: "ADMINISTRATION",
    anyCapabilities: [
      "platform.roles.view",
      "platform.roles.manage",
      "platform.permissions.manage",
    ],
  },
  {
    key: "admin.billing",
    personas: ["platform_admin"],
    href: "/admin/billing",
    label: "Tài chính & đối soát",
    icon: "payments",
    order: 50,
    section: "ADMINISTRATION",
    anyCapabilities: [
      "platform.billing.view",
      "platform.billing.manage",
      "platform.roles.view",
      "platform.hotels.view",
    ],
  },
  {
    key: "admin.marketplace",
    personas: ["platform_admin"],
    href: "/admin/marketplace",
    label: "Đối tác dịch vụ",
    icon: "storefront",
    order: 25,
    section: "OPERATIONS",
    anyCapabilities: [
      "platform.marketplace.view",
      "platform.marketplace.manage",
      "platform.roles.view",
      "platform.hotels.view",
    ],
  },
  {
    key: "localmate.guides",
    personas: ["localmate_manager"],
    href: "/localmate/guides",
    label: "Hướng dẫn viên",
    icon: "handshake",
    order: 26,
    section: "OPERATIONS",
    anyCapabilities: [
      "platform.localmate.view",
      "platform.localmate.manage",
      "platform.roles.view",
      "platform.users.view",
    ],
  },
  {
    key: "localmate.knowledge",
    personas: ["localmate_manager"],
    href: "/localmate/knowledge",
    label: "Kho tri thức Tour AI",
    icon: "explore",
    order: 27,
    section: "OPERATIONS",
    anyCapabilities: [
      "platform.localmate.view",
      "platform.localmate.manage",
      "platform.roles.view",
      "platform.users.view",
    ],
  },
  {
    key: "finance.billing",
    personas: ["platform_finance"],
    href: "/finance/billing",
    label: "Hóa đơn & Công nợ",
    icon: "receipt_long",
    order: 10,
    section: "ADMINISTRATION",
    anyCapabilities: [
      "platform.billing.view",
      "platform.billing.manage",
    ],
  },
  {
    key: "finance.finalize",
    personas: ["platform_finance"],
    href: "/finance/finalize",
    label: "Chốt kỳ theo tháng",
    icon: "bolt",
    order: 20,
    section: "ADMINISTRATION",
    anyCapabilities: [
      "platform.billing.view",
      "platform.billing.manage",
    ],
  },
  {
    key: "finance.contracts",
    personas: ["platform_finance"],
    href: "/finance/contracts",
    label: "Hợp đồng & Biểu phí",
    icon: "apartment",
    order: 30,
    section: "ADMINISTRATION",
    anyCapabilities: [
      "platform.billing.view",
      "platform.billing.manage",
    ],
  },

  {
    key: "owner.home",
    personas: ["owner"],
    href: "/owner/dashboard",
    label: "Tổng quan",
    icon: "dashboard",
    order: 10,
    section: "OVERVIEW",
  },

  {
    key: "owner.hotel.reports",
    personas: ["owner"],
    href: "/owner/hotels/{hotelId}/reports",
    label: "Báo cáo & Phân tích",
    icon: "analytics",
    order: 18,
    section: "OVERVIEW",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.dashboard.view",
      "hotel.billing.view",
      "hotel.revenue-protection.view",
      "hotel.marketplace.revenue.view",
    ],
  },
  {
    key: "owner.hotel.channel-manager",
    personas: ["owner"],
    href: "/owner/hotels/{hotelId}/channel-manager",
    label: "Quỹ phòng & OTA",
    icon: "sync_alt",
    order: 26,
    section: "OPERATIONS",
    requiresHotel: true,
    requiresFeature: HOTEL_CHANNEL_MANAGER,
    anyCapabilities: [
      "hotel.channels.view",
      "hotel.channels.manage",
      "hotel.rooms.view",
      "hotel.rooms.manage",
      "hotel.profile.view",
      "hotel.profile.manage",
    ],
  },
  {
    key: "owner.hotel.profile",
    personas: ["owner"],
    href: "/owner/hotels/{hotelId}/profile",
    label: "Thông tin khách sạn",
    icon: "apartment",
    order: 75,
    section: "ADMINISTRATION",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.profile.view",
      "hotel.profile.manage",
      "hotel.rooms.view",
      "hotel.rooms.manage",
    ],
  },
  {
    key: "owner.hotel.settings",
    personas: ["owner", "front_desk"],
    href: "/owner/hotels/{hotelId}/settings",
    hrefByPersona: {
      front_desk: "/hotels/{hotelId}/settings",
    },
    label: "Thiết lập khách sạn",
    icon: "settings",
    order: 80,
    section: "ADMINISTRATION",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.profile.view",
      "hotel.profile.manage",
      "hotel.rooms.view",
      "hotel.rooms.manage",
      "hotel.rooms.qr.manage",
      "hotel.staff.view",
      "hotel.staff.manage",
      "hotel.services.view",
      "hotel.services.manage",
      "hotel.local-partners.view",
      "hotel.local-partners.manage",
      "hotel.kbtt.view",
      "hotel.kbtt.manage",
      "hotel.kbtt.declarations.view",
    ],
  },

  // Staff & Unified Receptionist / Hotel Ops Navigation
  {
    key: "staff.dashboard",
    personas: STAFF_PERSONAS,
    href: "/hotels/{hotelId}/dashboard",
    label: "Điều hành hôm nay",
    icon: "space_dashboard",
    order: 12,
    section: "OVERVIEW",
    requiresHotel: true,
    anyCapabilities: ["hotel.dashboard.view"],
  },
  {
    key: "staff.rooms",
    personas: ["owner", "manager", "front_desk", "housekeeping"],
    href: "/hotels/{hotelId}/rooms",
    hrefByPersona: {
      owner: "/owner/hotels/{hotelId}/rooms",
    },
    label: "Sơ đồ & Check-in",
    labelByPersona: {
      housekeeping: "Sơ đồ & Buồng phòng",
    },
    icon: "bed",
    order: 20,
    section: "OPERATIONS",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.rooms.view",
      "hotel.rooms.manage",
      "hotel.rooms.status.manage",
      "hotel.rooms.ready.confirm",
      "hotel.stays.check-in",
      "hotel.stays.manage",
      "hotel.reservations.view",
      "hotel.reservations.manage",
    ],
  },
  {
    key: "staff.room-plan",
    personas: ["owner", "manager", "front_desk"],
    href: "/hotels/{hotelId}/room-plan",
    hrefByPersona: {
      owner: "/owner/hotels/{hotelId}/room-plan",
    },
    label: "Kế hoạch phòng",
    icon: "calendar_view_week",
    order: 21,
    section: "OPERATIONS",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.rooms.view",
      "hotel.rooms.manage",
      "hotel.rooms.status.manage",
      "hotel.stays.check-in",
      "hotel.stays.manage",
      "hotel.reservations.view",
      "hotel.reservations.manage",
    ],
  },
  {
    key: "staff.front-desk",
    personas: ["owner", "manager", "front_desk"],
    href: "/hotels/{hotelId}/front-desk",
    hrefByPersona: {
      owner: "/owner/hotels/{hotelId}/front-desk",
    },
    label: "Khách lưu trú",
    icon: "concierge",
    order: 22,
    section: "OPERATIONS",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.reservations.view",
      "hotel.reservations.manage",
      "hotel.rooms.view",
      "hotel.rooms.manage",
      "hotel.stays.manage",
      "hotel.kbtt.declarations.view",
      "hotel.kbtt.declarations.manage",
      "hotel.kbtt.view",
      "hotel.kbtt.manage",
    ],
  },
  {
    key: "staff.channel-manager",
    personas: ["manager", "front_desk"],
    href: "/hotels/{hotelId}/channel-manager",
    label: "Quỹ phòng & OTA",
    labelByPersona: {
      front_desk: "Đơn đặt phòng OTA",
      manager: "Quỹ phòng & OTA",
    },
    icon: "concierge",
    order: 25,
    section: "OPERATIONS",
    requiresHotel: true,
    requiresFeature: HOTEL_CHANNEL_MANAGER,
    anyCapabilities: [
      "hotel.reservations.view",
      "hotel.reservations.manage",
      "hotel.channels.view",
      "hotel.channels.manage",
      "hotel.rooms.view",
      "hotel.rooms.status.manage",
      "hotel.stays.manage",
    ],
  },
  {
    key: "staff.requests",
    personas: ["owner", ...STAFF_PERSONAS],
    href: "/hotels/{hotelId}/requests",
    hrefByPersona: {
      owner: "/owner/hotels/{hotelId}/requests",
    },
    label: "Xử lý yêu cầu",
    icon: "assignment",
    order: 30,
    section: "OPERATIONS",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.requests.view",
      "hotel.requests.manage",
      "hotel.requests.execute",
    ],
  },
  {
    key: "staff.breakfast",
    personas: ["owner", "manager", "front_desk", "food_beverage"],
    href: "/hotels/{hotelId}/breakfast",
    hrefByPersona: {
      owner: "/owner/hotels/{hotelId}/breakfast",
    },
    label: "Bữa sáng đặt trước",
    icon: "restaurant",
    order: 32,
    section: "OPERATIONS",
    requiresHotel: true,
    requiresFeature: HOTEL_BREAKFAST_ORDERING,
    anyCapabilities: [
      "hotel.requests.view",
      "hotel.requests.manage",
      "hotel.requests.execute",
      "hotel.services.view",
      "hotel.services.manage",
      "hotel.stays.view",
      "hotel.stays.manage",
    ],
  },
  {
    key: "staff.messages",
    personas: ["owner", ...STAFF_PERSONAS],
    href: "/hotels/{hotelId}/messages",
    hrefByPersona: {
      owner: "/owner/hotels/{hotelId}/messages",
    },
    label: "Tin nhắn phòng",
    icon: "support_agent",
    order: 40,
    section: "OPERATIONS",
    requiresHotel: true,
    anyCapabilities: ["hotel.messages.view", "hotel.messages.manage"],
  },
  {
    key: "staff.billing",
    personas: ["owner", "manager", "front_desk"],
    href: "/hotels/{hotelId}/billing",
    hrefByPersona: {
      owner: "/owner/hotels/{hotelId}/checkout",
    },
    label: "Thanh toán & Hóa đơn",
    icon: "payments",
    order: 50,
    section: "ADMINISTRATION",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.billing.view",
      "hotel.billing.manage",
      "hotel.billing.checkout",
    ],
  },
  {
    key: "staff.reports",
    personas: ["manager", "front_desk"],
    href: "/hotels/{hotelId}/reports",
    label: "Báo cáo & Phân tích",
    icon: "analytics",
    order: 18,
    section: "OVERVIEW",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.dashboard.view",
      "hotel.billing.view",
    ],
  },
  {
    key: "staff.biometric",
    personas: ["owner", "manager", "front_desk"],
    href: "/hotels/{hotelId}/biometric",
    hrefByPersona: {
      owner: "/owner/hotels/{hotelId}/biometric",
    },
    label: "Máy quét CCCD",
    icon: "badge",
    order: 60,
    section: "ADMINISTRATION",
    requiresHotel: true,
    requiresFeature: FRONTDESK_HN2N_CCCD_SCANNER,
    anyCapabilities: ["hotel.stays.manage", "hotel.stays.check-in"],
  },
  {
    key: "staff.services",
    personas: ["manager", "food_beverage"],
    href: "/hotels/{hotelId}/services",
    label: "Quản lý dịch vụ",
    icon: "room_service",
    order: 50,
    section: "OPERATIONS",
    requiresHotel: true,
    anyCapabilities: ["hotel.services.view", "hotel.services.manage"],
  },
  {
    key: "staff.partners",
    personas: ["manager"],
    href: "/hotels/{hotelId}/partners",
    label: "Đối tác địa phương",
    icon: "handshake",
    order: 55,
    section: "OPERATIONS",
    requiresHotel: true,
    anyCapabilities: [
      "hotel.local-partners.view",
      "hotel.local-partners.manage",
    ],
  },
  {
    key: "service.orders",
    personas: ["service_partner"],
    href: "/service/orders",
    label: "Đơn hàng & Xử lý",
    icon: "assignment",
    order: 10,
    section: "OPERATIONS",
    anyCapabilities: ["service.marketplace.view", "service.marketplace.manage"],
  },
  {
    key: "service.catalog",
    personas: ["service_partner"],
    href: "/service/catalog",
    label: "Dịch vụ & Bảng giá",
    icon: "inventory_2",
    order: 20,
    section: "OPERATIONS",
    anyCapabilities: ["service.marketplace.view", "service.marketplace.manage"],
  },
  {
    key: "service.settlements",
    personas: ["service_partner"],
    href: "/service/settlements",
    label: "Đối soát công nợ",
    icon: "account_balance_wallet",
    order: 30,
    section: "ADMINISTRATION",
    anyCapabilities: ["service.marketplace.view", "service.marketplace.manage"],
  },
  {
    key: "service.settings",
    personas: ["service_partner"],
    href: "/service/settings",
    label: "Cài đặt",
    icon: "settings",
    order: 40,
    section: "ADMINISTRATION",
    anyCapabilities: ["service.marketplace.view", "service.marketplace.manage"],
  },
];

const WIDGETS: readonly WorkspaceWidgetDefinition[] = [
  {
    key: "platform.hotels",
    personas: ["platform_admin"],
    title: "Danh mục khách sạn",
    description: "Quản lý khách sạn trên toàn nền tảng.",
    icon: "hotel",
    href: "/admin/hotels",
    order: 10,
    size: "standard",
    anyCapabilities: ["platform.hotels.view", "platform.hotels.manage"],
  },
  {
    key: "platform.users",
    personas: ["platform_admin"],
    title: "Chủ sở hữu & Tenant",
    description: "Quản lý tài khoản chủ sở hữu và phạm vi tổ chức.",
    icon: "group",
    href: "/admin/users",
    order: 20,
    size: "standard",
    anyCapabilities: ["platform.users.view", "platform.users.manage"],
  },
  {
    key: "platform.access",
    personas: ["platform_admin"],
    title: "Vai trò & Quyền hạn",
    description: "Quản trị role template, capability và chính sách truy cập.",
    icon: "verified_user",
    href: "/admin/permissions",
    order: 30,
    size: "standard",
    anyCapabilities: [
      "platform.roles.view",
      "platform.roles.manage",
      "platform.permissions.manage",
    ],
  },
  {
    key: "requests.active",
    personas: ["owner", ...STAFF_PERSONAS],
    title: "Yêu cầu đang hoạt động",
    description: "Các yêu cầu cần tiếp tục xử lý.",
    icon: "assignment",
    order: 10,
    size: "compact",
    requiresHotel: true,
    anyCapabilities: ["hotel.requests.view", "hotel.requests.manage"],
  },
  {
    key: "requests.new",
    personas: ["owner", ...STAFF_PERSONAS],
    title: "Yêu cầu mới",
    description: "Các yêu cầu vừa được tạo.",
    icon: "notifications_active",
    order: 20,
    size: "compact",
    requiresHotel: true,
    anyCapabilities: ["hotel.requests.view", "hotel.requests.manage"],
  },
  {
    key: "services.categories",
    personas: ["owner", "manager", "food_beverage"],
    title: "Nhóm dịch vụ",
    description: "Số nhóm dịch vụ đang quản lý.",
    icon: "category",
    order: 30,
    size: "compact",
    requiresHotel: true,
    anyCapabilities: ["hotel.services.view", "hotel.services.manage"],
  },
  {
    key: "services.items",
    personas: ["owner", "manager", "food_beverage"],
    title: "Dịch vụ",
    description: "Số dịch vụ trong catalog.",
    icon: "room_service",
    order: 40,
    size: "compact",
    requiresHotel: true,
    anyCapabilities: ["hotel.services.view", "hotel.services.manage"],
  },
  {
    key: "requests.feed",
    personas: ["owner", ...STAFF_PERSONAS],
    title: "Yêu cầu gần đây",
    description: "Hàng đợi công việc theo khách sạn.",
    icon: "view_list",
    order: 50,
    size: "wide",
    requiresHotel: true,
    anyCapabilities: ["hotel.requests.view", "hotel.requests.manage"],
  },
];

function normalizeRoleCode(roleCode: string): string {
  return roleCode.trim().toUpperCase();
}

function mergeByKey<T extends { key: string }>(
  base: readonly T[],
  additions: readonly T[],
  replaceExisting: boolean,
  kind: string,
): T[] {
  const result = new Map(base.map((item) => [item.key, item]));
  for (const item of additions) {
    if (result.has(item.key) && !replaceExisting) {
      throw new Error(`Workspace ${kind} key already exists: ${item.key}`);
    }
    result.set(item.key, item);
  }
  return [...result.values()];
}

export function createWorkspaceRegistry(
  extensions: readonly WorkspaceRegistryExtension[] = [],
): WorkspaceRegistry {
  let roleAliases = { ...ROLE_ALIASES };
  let navigation = [...NAVIGATION];
  let widgets = [...WIDGETS];

  for (const extension of extensions) {
    const replaceExisting = extension.replaceExisting === true;
    for (const [rawRoleCode, persona] of Object.entries(
      extension.roleAliases ?? {},
    )) {
      const roleCode = normalizeRoleCode(rawRoleCode);
      if (roleAliases[roleCode] && !replaceExisting) {
        throw new Error(`Workspace role alias already exists: ${roleCode}`);
      }
      roleAliases = { ...roleAliases, [roleCode]: persona };
    }
    navigation = mergeByKey(
      navigation,
      extension.navigation ?? [],
      replaceExisting,
      "navigation",
    );
    widgets = mergeByKey(
      widgets,
      extension.widgets ?? [],
      replaceExisting,
      "widget",
    );
  }

  return Object.freeze({
    definitions: Object.freeze({
      ...WORKSPACE_DEFINITIONS,
    }) as unknown as Readonly<Record<WorkspacePersona, WorkspaceDefinition>>,
    roleAliases: Object.freeze(roleAliases),
    navigation: Object.freeze(
      navigation.map((item) => Object.freeze({ ...item })),
    ),
    widgets: Object.freeze(widgets.map((item) => Object.freeze({ ...item }))),
  });
}

export const workspaceRegistry = createWorkspaceRegistry();

function hasAnyCapability(
  permissions: readonly string[],
  required?: readonly string[],
): boolean {
  return (
    !required || required.some((capability) => permissions.includes(capability))
  );
}

function resolvePath(
  path: `/${string}`,
  hotelId: string | null,
): `/${string}` | null {
  if (!path.includes("{hotelId}")) return path;
  if (!hotelId) return null;
  return path.replace("{hotelId}", encodeURIComponent(hotelId)) as `/${string}`;
}

export function resolveWorkspacePersona(
  roleCode: string,
  registry: WorkspaceRegistry = workspaceRegistry,
): WorkspacePersona | null {
  const normalized = normalizeRoleCode(roleCode);
  const alias = registry.roleAliases[normalized];
  if (alias) return alias;
  if (normalized.includes("LOCALMATE") || normalized.includes("LOCAL_MATE")) {
    return "localmate_manager";
  }
  return null;
}

export function getWorkspaceDefinition(
  persona: WorkspacePersona,
  registry: WorkspaceRegistry = workspaceRegistry,
): WorkspaceDefinition {
  return registry.definitions[persona];
}

export function buildWorkspaceNavigation(input: {
  persona: WorkspacePersona;
  permissions: readonly string[];
  hotelId?: string | null;
  enabledFeatures?: readonly string[];
  registry?: WorkspaceRegistry;
}): DashboardNavItem[] {
  const {
    persona,
    permissions,
    hotelId = null,
    enabledFeatures = [],
    registry = workspaceRegistry,
  } = input;

  return registry.navigation
    .filter((item) => item.personas.includes(persona))
    .filter((item) => hasAnyCapability(permissions, item.anyCapabilities))
    .filter((item) => !item.requiresHotel || Boolean(hotelId))
    .filter((item) => !item.hideWhenHotelSelected || !hotelId)
    .filter(
      (item) =>
        !item.requiresFeature || enabledFeatures.includes(item.requiresFeature),
    )
    .sort((first, second) => first.order - second.order)
    .flatMap((item) => {
      const itemHref = item.hrefByPersona?.[persona] ?? item.href;
      const resolvedPath = resolvePath(itemHref, hotelId);
      if (!resolvedPath) return [];
      return [
        {
          key: item.key,
          href: resolvedPath,
          label: item.labelByPersona?.[persona] ?? item.label,
          icon: item.icon,
          section: item.section,
        },
      ];
    });
}

export function buildWorkspaceNavigationForContext(input: {
  activeRole: { code: string };
  permissions: readonly string[];
  hotelId?: string | null;
  enabledFeatures?: readonly string[];
  registry?: WorkspaceRegistry;
}): DashboardNavItem[] {
  const persona = resolveWorkspacePersona(
    input.activeRole.code,
    input.registry,
  );
  if (!persona) return [];
  return buildWorkspaceNavigation({
    persona,
    permissions: input.permissions,
    hotelId: input.hotelId,
    enabledFeatures: input.enabledFeatures,
    registry: input.registry,
  });
}

export function getWorkspaceDashboardWidgets(input: {
  persona: WorkspacePersona;
  permissions: readonly string[];
  hotelId?: string | null;
  registry?: WorkspaceRegistry;
}): WorkspaceWidgetDefinition[] {
  const {
    persona,
    permissions,
    hotelId = null,
    registry = workspaceRegistry,
  } = input;
  return registry.widgets
    .filter((widget) => widget.personas.includes(persona))
    .filter((widget) => hasAnyCapability(permissions, widget.anyCapabilities))
    .filter((widget) => !widget.requiresHotel || Boolean(hotelId))
    .sort((first, second) => first.order - second.order);
}
