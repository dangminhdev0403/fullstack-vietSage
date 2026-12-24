import type {
  DashboardNavItem,
  DashboardNavSubItem,
} from "../types/workspace-navigation";

export function parseSidebarUrl(rawPath: string) {
  try {
    const parsed = new URL(rawPath, "https://vietsage.local");
    const pathname =
      parsed.pathname.length > 1 && parsed.pathname.endsWith("/")
        ? parsed.pathname.slice(0, -1)
        : parsed.pathname;
    const searchParams = parsed.searchParams;
    const tab = searchParams.get("tab")?.trim().toLowerCase();

    if (/^\/(?:owner\/)?hotels\/[^/]+\/front-desk$/.test(pathname) && tab === "kbtt") {
      searchParams.set("tab", "in-house");
    } else if (/^\/(?:owner\/)?hotels\/[^/]+\/front-desk$/.test(pathname) && tab === "groups") {
      searchParams.set("tab", "arrivals");
    }

    if (pathname === "/admin/dashboard" && tab === "permissions") {
      return { pathname: "/admin/permissions", searchParams: new URLSearchParams() };
    }

    return { pathname, searchParams };
  } catch {
    return { pathname: rawPath, searchParams: new URLSearchParams() };
  }
}

export function isNavItemActive(
  itemHref: string,
  activePath: string,
  allItems: readonly DashboardNavItem[] = []
): boolean {
  const item = parseSidebarUrl(itemHref);
  const active = parseSidebarUrl(activePath);

  if (item.pathname === active.pathname) {
    const itemParamEntries = Array.from(item.searchParams.entries());
    if (itemParamEntries.length > 0) {
      return itemParamEntries.every(
        ([key, val]) => active.searchParams.get(key) === val
      );
    }

    const hasSpecificMatchInItems = allItems.some((other) => {
      if (other.href === itemHref) return false;
      const otherParsed = parseSidebarUrl(other.href);
      if (otherParsed.pathname !== active.pathname) return false;
      const otherParamEntries = Array.from(otherParsed.searchParams.entries());
      if (otherParamEntries.length === 0) return false;
      return otherParamEntries.every(
        ([key, val]) => active.searchParams.get(key) === val
      );
    });

    return !hasSpecificMatchInItems;
  }

  if (Array.from(item.searchParams.keys()).length > 0) {
    return false;
  }

  if (active.pathname.startsWith(`${item.pathname}/`)) {
    const hasMoreSpecificMatch = allItems.some((other) => {
      if (other.href === itemHref) return false;
      const otherParsed = parseSidebarUrl(other.href);
      if (Array.from(otherParsed.searchParams.keys()).length > 0) return false;
      return (
        otherParsed.pathname.length > item.pathname.length &&
        (active.pathname === otherParsed.pathname ||
          active.pathname.startsWith(`${otherParsed.pathname}/`))
      );
    });

    return !hasMoreSpecificMatch;
  }

  return false;
}

function matchesSubNavTabValue(
  subItem: DashboardNavSubItem,
  rawActiveVal: string,
): boolean {
  if (subItem.tabValue.trim().toLowerCase() === rawActiveVal) {
    return true;
  }
  return Boolean(
    subItem.matchTabValues?.some((v) => v.trim().toLowerCase() === rawActiveVal),
  );
}

export function isSubNavItemActive(
  subItem: DashboardNavSubItem,
  parentHref: string,
  activePath: string,
  siblings: readonly DashboardNavSubItem[] = [],
): boolean {
  const parent = parseSidebarUrl(parentHref);
  const active = parseSidebarUrl(activePath);

  if (parent.pathname !== active.pathname) {
    return false;
  }

  const paramName = subItem.paramName ?? "tab";
  const rawActiveVal = active.searchParams.get(paramName)?.trim().toLowerCase() ?? "";

  if (rawActiveVal) {
    if (matchesSubNavTabValue(subItem, rawActiveVal)) {
      return true;
    }
    const anySiblingMatches = siblings.some(
      (sibling) =>
        (sibling.paramName ?? "tab") === paramName &&
        matchesSubNavTabValue(sibling, rawActiveVal),
    );
    if (!anySiblingMatches) {
      return Boolean(subItem.isDefault);
    }
    return false;
  }

  return Boolean(subItem.isDefault);
}

type SubNavCandidate = {
  key: string;
  label: string;
  tabValue: string;
  matchTabValues?: readonly string[];
  icon?: string;
  anyCapabilities?: readonly string[];
};

function getSubNavCandidatesForItem(
  item: DashboardNavItem,
  persona?: string,
): readonly SubNavCandidate[] {
  const basePath = parseSidebarUrl(item.href).pathname;

  if (
    item.key === "owner.hotel.reports" ||
    item.key === "staff.reports" ||
    /^\/(?:owner\/)?hotels\/[^/]+\/reports$/.test(basePath)
  ) {
    const baseReportTabs: SubNavCandidate[] = [
      {
        key: "overview",
        label: "Kết quả kinh doanh",
        tabValue: "overview",
        matchTabValues: ["overview", "pnl"],
        icon: "dashboard",
      },
      {
        key: "book",
        label: "Sổ doanh thu",
        tabValue: "book",
        matchTabValues: ["book", "daily", "monthly", "staff"],
        icon: "receipt_long",
      },
      {
        key: "inventory",
        label: "Sổ xuất nhập kho",
        tabValue: "inventory",
        matchTabValues: ["inventory"],
        icon: "inventory_2",
      },
      {
        key: "sources",
        label: "Kênh & Thị trường",
        tabValue: "sources",
        matchTabValues: ["sources", "demographics"],
        icon: "hub",
      },
    ];
    if (
      item.key === "owner.hotel.reports" ||
      basePath.startsWith("/owner/")
    ) {
      return [
        ...baseReportTabs,
        {
          key: "vietsage",
          label: "Đối soát VietSage",
          tabValue: "deposits",
          matchTabValues: ["deposits", "saas"],
          icon: "account_balance",
        },
        {
          key: "ota-receivables",
          label: "Công nợ từ OTA",
          tabValue: "ota-receivables",
          matchTabValues: ["ota-receivables"],
          icon: "receipt_long",
        },
      ];
    }
    return baseReportTabs;
  }

  if (
    item.key === "owner.hotel.settings" ||
    /^\/(?:owner\/)?hotels\/[^/]+\/settings$/.test(basePath)
  ) {
    const settingsTabs: SubNavCandidate[] = [
      {
        key: "rooms",
        label: "Cấu hình phòng",
        tabValue: "rooms",
        icon: "meeting_room",
        anyCapabilities: ["hotel.rooms.view", "hotel.rooms.manage", "hotel.rooms.qr.manage"],
      },
      {
        key: "services",
        label: "Danh mục dịch vụ",
        tabValue: "services",
        icon: "room_service",
        anyCapabilities: ["hotel.services.view", "hotel.services.manage"],
      },
    ];
    if (persona === "front_desk" || basePath.startsWith("/hotels/")) {
      return settingsTabs;
    }
    return [
      settingsTabs[0],
      {
        key: "staff",
        label: "Nhân viên & Phân công",
        tabValue: "staff",
        icon: "badge",
        anyCapabilities: ["hotel.staff.view", "hotel.staff.manage"],
      },
      settingsTabs[1],
      {
        key: "partners",
        label: "Đối tác liên kết",
        tabValue: "partners",
        icon: "handshake",
        anyCapabilities: ["hotel.local-partners.view", "hotel.local-partners.manage"],
      },
      {
        key: "integrations",
        label: "Tích hợp hệ thống",
        tabValue: "integrations",
        icon: "hub",
        anyCapabilities: [
          "hotel.kbtt.view",
          "hotel.kbtt.manage",
          "hotel.channels.view",
          "hotel.channels.manage",
        ],
      },
      {
        key: "confirmation-template",
        label: "Mẫu phiếu xác nhận",
        tabValue: "confirmation-template",
        icon: "receipt_long",
        anyCapabilities: ["hotel.reservations.view", "hotel.reservations.manage"],
      },
    ];
  }

  if (
    item.key === "owner.hotel.channel-manager" ||
    item.key === "staff.channel-manager" ||
    /^\/(?:owner\/)?hotels\/[^/]+\/channel-manager$/.test(basePath)
  ) {
    if (persona === "receptionist") {
      return [];
    }
    return [
      {
        key: "ari",
        label: "Giá & Quỹ phòng",
        tabValue: "ARI",
        icon: "bed",
        anyCapabilities: [
          "hotel.inventory.view",
          "hotel.inventory.manage",
          "hotel.channels.view",
          "hotel.channels.manage",
        ],
      },
      {
        key: "bookings",
        label: "Đơn đặt phòng OTA",
        tabValue: "BOOKINGS",
        icon: "concierge",
        anyCapabilities: [
          "hotel.reservations.view",
          "hotel.reservations.manage",
          "hotel.inventory.view",
          "hotel.inventory.manage",
          "hotel.channels.view",
          "hotel.channels.manage",
        ],
      },
      {
        key: "channels",
        label: "Kênh bán & Ánh xạ OTA",
        tabValue: "CHANNELS",
        icon: "hub",
        anyCapabilities: [
          "hotel.inventory.view",
          "hotel.inventory.manage",
          "hotel.channels.view",
          "hotel.channels.manage",
        ],
      },
    ];
  }

  if (
    item.key === "staff.front-desk" ||
    /^\/(?:owner\/)?hotels\/[^/]+\/front-desk$/.test(basePath)
  ) {
    return [
      {
        key: "in-house",
        label: "Khách đang lưu trú",
        tabValue: "in-house",
        icon: "person",
        anyCapabilities: ["hotel.rooms.view", "hotel.kbtt.declarations.view", "hotel.kbtt.declarations.manage"],
      },
      {
        key: "arrivals",
        label: "Khách hàng đặt phòng",
        tabValue: "arrivals",
        icon: "calendar_today",
        anyCapabilities: ["hotel.reservations.view"],
      },
    ];
  }

  if (
    item.key === "staff.services" ||
    /^\/hotels\/[^/]+\/services$/.test(basePath)
  ) {
    return [
      { key: "categories", label: "Nhóm dịch vụ", tabValue: "categories", icon: "category" },
      { key: "items", label: "Dịch vụ", tabValue: "items", icon: "room_service" },
    ];
  }

  if (
    item.key === "staff.partners" ||
    /^\/hotels\/[^/]+\/partners$/.test(basePath)
  ) {
    return [
      { key: "partners", label: "Mạng lưới đối tác", tabValue: "partners", icon: "handshake" },
      {
        key: "settlements",
        label: "Quyết toán công nợ",
        tabValue: "settlements",
        icon: "account_balance_wallet",
        anyCapabilities: ["hotel.local-partners.manage"],
      },
    ];
  }

  if (item.key === "admin.access" || basePath === "/admin/permissions") {
    return [
      { key: "roles", label: "Phân quyền vai trò", tabValue: "roles", icon: "admin_panel_settings" },
      { key: "catalog", label: "Danh mục quyền hệ thống", tabValue: "catalog", icon: "menu_book" },
    ];
  }

  if (item.key === "admin.billing" || basePath === "/admin/billing") {
    return [
      {
        key: "deposits",
        label: "Đối soát đặt phòng",
        tabValue: "deposits",
        matchTabValues: ["deposits"],
        icon: "account_balance",
      },
      {
        key: "invoices",
        label: "Phí SaaS & Công nợ",
        tabValue: "invoices",
        matchTabValues: ["invoices", "finalize", "contracts", "localmate", "saas"],
        icon: "receipt_long",
      },
    ];
  }

  if (item.key === "admin.marketplace" || basePath === "/admin/marketplace") {
    return [
      { key: "partners", label: "Đối tác dịch vụ", tabValue: "partners", icon: "domain" },
      { key: "categories", label: "Danh mục dịch vụ", tabValue: "categories", icon: "storefront" },
    ];
  }

  if (item.key === "admin.users" || basePath === "/admin/users") {
    return [
      { key: "owners", label: "Chủ đơn vị", tabValue: "owners", icon: "group" },
      {
        key: "staff",
        label: "Nhân viên khách sạn",
        tabValue: "staff",
        icon: "badge",
        anyCapabilities: ["hotel.staff.view", "hotel.staff.manage"],
      },
    ];
  }

  return [];
}

export function resolveWorkspaceSubNavigation(
  items: readonly DashboardNavItem[],
  options?: {
    persona?: string;
    permissions?: readonly string[];
  },
): DashboardNavItem[] {
  const permissionList = options?.permissions ?? [];
  const hasPermissionFilter = permissionList.length > 0;
  const permissionSet = new Set(permissionList);

  return items.map((item) => {
    if (item.children && item.children.length > 0) {
      return item;
    }

    const candidates = getSubNavCandidatesForItem(item, options?.persona);
    if (candidates.length === 0) {
      return item;
    }

    const visibleCandidates = hasPermissionFilter
      ? candidates.filter(
          (candidate) =>
            !candidate.anyCapabilities ||
            candidate.anyCapabilities.length === 0 ||
            candidate.anyCapabilities.some((cap) => permissionSet.has(cap)),
        )
      : candidates;

    if (visibleCandidates.length <= 1) {
      return item;
    }

    const basePath = parseSidebarUrl(item.href).pathname;
    const children: DashboardNavSubItem[] = visibleCandidates.map(
      (candidate, index) => ({
        key: `${item.key}.${candidate.key}`,
        label: candidate.label,
        href: `${basePath}?tab=${encodeURIComponent(candidate.tabValue)}` as `/${string}`,
        icon: candidate.icon,
        tabValue: candidate.tabValue,
        ...(candidate.matchTabValues ? { matchTabValues: candidate.matchTabValues } : {}),
        paramName: "tab",
        isDefault: index === 0,
      }),
    );

    return {
      ...item,
      children,
    };
  });
}

