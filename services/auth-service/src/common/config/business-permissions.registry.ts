export type BusinessPermissionKey =
  | "platform.users.view"
  | "platform.users.manage"
  | "platform.roles.view"
  | "platform.roles.manage"
  | "platform.permissions.manage"
  | "platform.hotels.view"
  | "platform.hotels.manage"
  | "platform.hotel-reports.view"
  | "platform.hotel-features.manage"
  | "platform.billing.view"
  | "platform.billing.manage"
  | "platform.radar.view"
  | "platform.radar.manage"
  | "platform.marketplace.view"
  | "platform.marketplace.manage"
  | "platform.localmate.view"
  | "platform.localmate.manage"
  | "service.marketplace.view"
  | "service.marketplace.manage"
  | "hotel.marketplace.view"
  | "hotel.marketplace.revenue.view"
  | "hotel.revenue-protection.view"
  | "hotel.profile.view"
  | "hotel.profile.manage"
  | "hotel.dashboard.view"
  | "hotel.rooms.view"
  | "hotel.rooms.manage"
  | "hotel.rooms.status.manage"
  | "hotel.rooms.ready.confirm"
  | "hotel.rooms.qr.manage"
  | "hotel.stays.view"
  | "hotel.stays.manage"
  | "hotel.stays.check-in"
  | "hotel.stays.check-out"
  | "hotel.reservations.view"
  | "hotel.reservations.manage"
  | "hotel.reservations.pricing.manage"
  | "hotel.booking-partners.manage"
  | "hotel.booking-payments.view"
  | "hotel.booking-payments.manage"
  | "hotel.receivables.view"
  | "hotel.receivables.manage"
  | "hotel.receivables.collect"
  | "hotel.staff.view"
  | "hotel.staff.manage"
  | "hotel.requests.view"
  | "hotel.requests.manage"
  | "hotel.requests.coordinate"
  | "hotel.requests.execute"
  | "hotel.messages.view"
  | "hotel.messages.manage"
  | "hotel.billing.view"
  | "hotel.billing.manage"
  | "hotel.billing.checkout"
  | "hotel.services.view"
  | "hotel.services.manage"
  | "hotel.local-partners.view"
  | "hotel.local-partners.manage"
  | "hotel.notifications.view"
  | "hotel.notifications.manage"
  | "hotel.kbtt.view"
  | "hotel.kbtt.manage"
  | "hotel.kbtt.declarations.view"
  | "hotel.kbtt.declarations.manage"
  | "hotel.channels.view"
  | "hotel.channels.manage"
  | "guest.experience.use"
  | "system.health.view";

export type BusinessPermissionRisk = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type BusinessPermissionDefinition = {
  key: BusinessPermissionKey;
  domain: string;
  moduleKey: string;
  label: string;
  description: string;
  risk: BusinessPermissionRisk;
};

function permission(
  key: BusinessPermissionKey,
  domain: string,
  label: string,
  risk: BusinessPermissionRisk = key.endsWith(".manage") ? "HIGH" : "LOW",
): BusinessPermissionDefinition {
  return { key, domain, moduleKey: domain, label, description: label, risk };
}

export const BUSINESS_PERMISSIONS: readonly BusinessPermissionDefinition[] = [
  permission("platform.users.view", "platform-users", "Xem danh sách người dùng"),
  permission("platform.users.manage", "platform-users", "Quản lý người dùng"),
  permission("platform.roles.view", "platform-roles", "Xem danh sách vai trò"),
  permission("platform.roles.manage", "platform-roles", "Quản lý vai trò"),
  permission(
    "platform.permissions.manage",
    "platform-permissions",
    "Quản lý phân quyền",
    "CRITICAL",
  ),
  permission("platform.hotels.view", "platform-hotels", "Xem danh sách khách sạn"),
  permission("platform.hotels.manage", "platform-hotels", "Quản lý khách sạn"),
  permission(
    "platform.hotel-reports.view",
    "platform-hotels",
    "Xem báo cáo vận hành khách sạn (chỉ đọc, ẩn danh)",
  ),
  permission(
    "platform.hotel-features.manage",
    "platform-hotels",
    "Quản lý tính năng mở khoá của khách sạn",
    "HIGH",
  ),
  permission("platform.billing.view", "platform-billing", "Xem thanh toán nền tảng"),
  permission(
    "platform.billing.manage",
    "platform-billing",
    "Quản lý thanh toán nền tảng",
    "CRITICAL",
  ),
  permission("platform.radar.view", "platform-radar", "Xem khách hàng tiềm năng VietRadar"),
  permission(
    "platform.radar.manage",
    "platform-radar",
    "Nhận và cập nhật khách hàng tiềm năng VietRadar",
  ),
  permission("platform.marketplace.view", "platform-marketplace", "Xem Marketplace nền tảng"),
  permission("platform.marketplace.manage", "platform-marketplace", "Quản lý Marketplace nền tảng"),
  permission("platform.localmate.view", "platform-localmate", "Xem danh sách và hồ sơ LocalMate"),
  permission(
    "platform.localmate.manage",
    "platform-localmate",
    "Quản lý LocalMate và kho tri thức",
  ),
  permission("service.marketplace.view", "service-marketplace", "Xem Marketplace nhà cung cấp"),
  permission(
    "service.marketplace.manage",
    "service-marketplace",
    "Quản lý Marketplace nhà cung cấp",
  ),
  permission("hotel.marketplace.view", "hotel-marketplace", "Xem Marketplace khách sạn"),
  permission("hotel.marketplace.revenue.view", "hotel-marketplace", "Xem doanh thu Marketplace"),
  permission(
    "hotel.revenue-protection.view",
    "hotel-revenue-protection",
    "Xem bảo vệ doanh thu",
    "MEDIUM",
  ),
  permission("hotel.profile.view", "hotel-profile", "Xem hồ sơ khách sạn"),
  permission("hotel.profile.manage", "hotel-profile", "Quản lý hồ sơ khách sạn"),
  permission("hotel.dashboard.view", "hotel-dashboard", "Xem tổng quan khách sạn"),
  permission("hotel.rooms.view", "hotel-rooms", "Xem danh sách phòng"),
  permission("hotel.rooms.manage", "hotel-rooms", "Quản lý phòng"),
  permission("hotel.rooms.status.manage", "hotel-rooms", "Quản lý trạng thái buồng phòng", "HIGH"),
  permission(
    "hotel.rooms.ready.confirm",
    "hotel-rooms",
    "Xác nhận phòng sẵn sàng đón khách",
    "MEDIUM",
  ),
  permission("hotel.rooms.qr.manage", "hotel-room-qr", "Quản lý mã QR", "HIGH"),
  permission("hotel.stays.view", "hotel-stays", "Xem danh sách khách lưu trú"),
  permission("hotel.stays.manage", "hotel-stays", "Quản lý khách lưu trú"),
  permission("hotel.stays.check-in", "hotel-stays", "Thực hiện check-in và nhận phòng", "HIGH"),
  permission("hotel.stays.check-out", "hotel-stays", "Thực hiện check-out và trả phòng", "HIGH"),
  permission(
    "hotel.reservations.view",
    "hotel-reservations",
    "Xem đặt phòng và danh sách khách đặt trước",
  ),
  permission(
    "hotel.reservations.manage",
    "hotel-reservations",
    "Quản lý đặt phòng, gán phòng và check-in",
  ),
  permission(
    "hotel.reservations.pricing.manage",
    "hotel-reservations",
    "Quản lý giá từng đêm và phụ phí đặt trước",
    "HIGH",
  ),
  permission(
    "hotel.booking-partners.manage",
    "hotel-reservations",
    "Quản lý đối tác và nguồn đặt phòng",
    "HIGH",
  ),
  permission(
    "hotel.booking-payments.view",
    "hotel-billing",
    "Xem thanh toán đặt cọc và tiền phòng trả trước",
  ),
  permission(
    "hotel.booking-payments.manage",
    "hotel-billing",
    "Ghi nhận và phân bổ tiền đặt cọc",
    "HIGH",
  ),
  permission("hotel.receivables.view", "hotel-billing", "Xem danh sách công nợ phải thu"),
  permission(
    "hotel.receivables.manage",
    "hotel-billing",
    "Quản lý chuyển giao và theo dõi công nợ",
    "HIGH",
  ),
  permission(
    "hotel.receivables.collect",
    "hotel-billing",
    "Ghi nhận thu hồi nợ công nợ",
    "CRITICAL",
  ),
  permission("hotel.staff.view", "hotel-staff", "Xem nhân viên và phân công khách sạn"),
  permission(
    "hotel.staff.manage",
    "hotel-staff",
    "Quản lý nhân viên, vai trò và phân công khách sạn",
  ),
  permission("hotel.requests.view", "hotel-requests", "Xem danh sách yêu cầu khách"),
  permission("hotel.requests.manage", "hotel-requests", "Quản lý yêu cầu khách"),
  permission(
    "hotel.requests.coordinate",
    "hotel-requests",
    "Điều phối và phân công yêu cầu khách",
    "HIGH",
  ),
  permission("hotel.requests.execute", "hotel-requests", "Xử lý thực thi yêu cầu khách", "HIGH"),
  permission("hotel.messages.view", "hotel-messages", "Xem tin nhắn phòng"),
  permission("hotel.messages.manage", "hotel-messages", "Quản lý tin nhắn phòng"),
  permission("hotel.billing.view", "hotel-billing", "Xem danh sách thanh toán"),
  permission("hotel.billing.manage", "hotel-billing", "Quản lý thanh toán", "CRITICAL"),
  permission(
    "hotel.billing.checkout",
    "hotel-billing",
    "Quyết toán và hoàn tất thanh toán trả phòng",
    "CRITICAL",
  ),
  permission("hotel.services.view", "hotel-services", "Xem danh mục và dịch vụ"),
  permission("hotel.services.manage", "hotel-services", "Quản lý danh mục và dịch vụ"),
  permission("hotel.local-partners.view", "hotel-local-partners", "Xem đối tác địa phương"),
  permission("hotel.local-partners.manage", "hotel-local-partners", "Quản lý đối tác địa phương"),
  permission("hotel.notifications.view", "hotel-notifications", "Xem cấu hình thông báo khách sạn"),
  permission(
    "hotel.notifications.manage",
    "hotel-notifications",
    "Quản lý cấu hình thông báo khách sạn",
  ),
  permission("hotel.kbtt.view", "hotel-kbtt", "Xem kết nối khai báo tạm trú"),
  permission("hotel.kbtt.manage", "hotel-kbtt", "Quản lý kết nối khai báo tạm trú"),
  permission("hotel.kbtt.declarations.view", "hotel-kbtt", "Xem danh sách khai báo tạm trú"),
  permission(
    "hotel.kbtt.declarations.manage",
    "hotel-kbtt",
    "Quản lý và lập hồ sơ khai báo tạm trú",
  ),
  permission("hotel.channels.view", "hotel-channels", "Xem cấu hình và trạng thái kênh phân phối"),
  permission(
    "hotel.channels.manage",
    "hotel-channels",
    "Quản lý kết nối và đồng bộ kênh phân phối",
  ),
  permission("guest.experience.use", "guest-experience", "Sử dụng GuestOS", "MEDIUM"),
  permission("system.health.view", "system-health", "Xem trạng thái hệ thống"),
];

const BUSINESS_PERMISSION_KEYS = new Set(BUSINESS_PERMISSIONS.map(({ key }) => key));

export function isBusinessPermissionKey(value: string): value is BusinessPermissionKey {
  return BUSINESS_PERMISSION_KEYS.has(value as BusinessPermissionKey);
}
