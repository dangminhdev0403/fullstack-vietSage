import assert from "node:assert/strict";
import test from "node:test";

// @ts-expect-error Node's strip-types runner requires explicit TypeScript extension.
import { isNavItemActive, isSubNavItemActive, parseSidebarUrl, resolveWorkspaceSubNavigation } from "./workspace-nav-active.ts";
// @ts-expect-error Node's strip-types runner requires explicit TypeScript extension.
import { buildWorkspaceNavigation } from "../config/workspace-registry.ts";
import type { DashboardNavItem } from "../types/workspace-navigation.ts";

const ownerHotelItems: readonly DashboardNavItem[] = [
  { key: "owner.home", href: "/owner/dashboard", label: "Tổng quan", icon: "dashboard" },
  { key: "owner.hotel.billing", href: "/owner/hotels/hotel-1/billing", label: "Tài chính & đối soát", icon: "payments" },
  { key: "owner.hotel.settings", href: "/owner/hotels/hotel-1", label: "Cài đặt khách sạn", icon: "settings" },
];

test("front desk navigation exposes one shared guest entry with BCA capabilities", () => {
  const items = [{ key: "staff.front-desk", href: "/owner/hotels/hotel-1/front-desk", label: "Khách lưu trú", icon: "person" }] as const;
  const nav = resolveWorkspaceSubNavigation(items, { permissions: ["hotel.rooms.view", "hotel.reservations.view", "hotel.kbtt.declarations.view"] });
  assert.deepEqual(nav[0].children?.map((item) => item.tabValue), ["in-house", "arrivals"]);
  assert.equal(nav[0].children?.[1]?.label, "Khách đặt phòng");
  const bcaNav = resolveWorkspaceSubNavigation(items, { permissions: ["hotel.kbtt.declarations.view", "hotel.reservations.view"] });
  assert.ok(bcaNav[0].children?.some((item) => item.tabValue === "in-house"));
  assert.equal(bcaNav[0].children?.some((item) => item.tabValue === "kbtt"), false);
  assert.equal(bcaNav[0].children?.some((item) => item.tabValue === "groups"), false);
});

test("isNavItemActive highlights exact match for owner dashboard", () => {
  assert.equal(isNavItemActive("/owner/dashboard", "/owner/dashboard", ownerHotelItems), true);
  assert.equal(isNavItemActive("/owner/hotels/hotel-1", "/owner/dashboard", ownerHotelItems), false);
});

test("isNavItemActive keeps owner settings active for nested setup pages", () => {
  assert.equal(isNavItemActive("/owner/hotels/hotel-1", "/owner/hotels/hotel-1/room-management", ownerHotelItems), true);
});

test("isNavItemActive highlights owner billing invoices without selecting settings", () => {
  const invoiceDetailPath = "/owner/hotels/hotel-1/billing/invoices/inv-001";
  assert.equal(isNavItemActive("/owner/hotels/hotel-1/billing", invoiceDetailPath, ownerHotelItems), true);
  assert.equal(isNavItemActive("/owner/hotels/hotel-1", invoiceDetailPath, ownerHotelItems), false);
});

test("isNavItemActive highlights admin roles and permissions navigation item correctly", () => {
  const adminItems = buildWorkspaceNavigation({
    persona: "platform_admin",
    permissions: ["platform.roles.view"],
  });
  const accessItem = adminItems.find((item) => item.label === "Vai trò & Quyền");
  assert.ok(accessItem);
  assert.equal(accessItem.href, "/admin/permissions");
  assert.equal(isNavItemActive(accessItem.href, "/admin/permissions", adminItems), true);
  assert.equal(isNavItemActive(accessItem.href, "/admin/users", adminItems), false);
});

test("buildWorkspaceNavigation produces complete owner navigation structure", () => {
  const ownerItems = buildWorkspaceNavigation({
    persona: "owner",
    permissions: [
      "hotel.dashboard.view",
      "hotel.profile.view",
      "hotel.staff.view",
      "hotel.services.view",
      "hotel.local-partners.view",
      "hotel.rooms.view",
      "hotel.requests.view",
      "hotel.billing.view",
    ],
    hotelId: "hotel-1",
  });
  assert.deepEqual(ownerItems.map((item) => item.key), [
    "owner.home",
    "owner.hotel.reports",
    "staff.rooms",
    "staff.room-plan",
    "staff.front-desk",
    "staff.requests",
    "staff.billing",
    "owner.hotel.profile",
    "owner.hotel.settings",
  ]);
});

test("buildWorkspaceNavigation produces shift, rooms, requests, messages, checkout, tools for frontdesk", () => {
  const frontdeskItems = buildWorkspaceNavigation({
    persona: "front_desk",
    permissions: [
      "hotel.dashboard.view",
      "hotel.rooms.view",
      "hotel.rooms.status.manage",
      "hotel.stays.check-in",
      "hotel.requests.execute",
      "hotel.messages.view",
      "hotel.billing.checkout",
    ],
    hotelId: "hotel-1",
  });
  assert.deepEqual(frontdeskItems.map((item) => item.key), [
    "staff.dashboard",
    "staff.reports",
    "staff.rooms",
    "staff.room-plan",
    "staff.front-desk",
    "staff.requests",
    "staff.messages",
    "staff.billing",
    "owner.hotel.settings",
  ]);
});



test("legacy BCA tab bookmark resolves to the unified in-house sidebar", () => {
  assert.equal(parseSidebarUrl("/owner/hotels/hotel-1/front-desk?tab=kbtt").searchParams.get("tab"), "in-house");
  assert.equal(parseSidebarUrl("/hotels/hotel-1/front-desk?tab=arrivals").searchParams.get("tab"), "arrivals");
});

test("owner hotel reports highlight VietSage and OTA reconciliation independently", () => {
  const reportsHref = "/owner/hotels/hotel-1/reports" as const;
  const [reportsItem] = resolveWorkspaceSubNavigation([
    {
      key: "owner.hotel.reports",
      href: reportsHref,
      label: "Báo cáo & Phân tích",
      icon: "analytics",
    },
  ]);

  const children = reportsItem.children ?? [];
  assert.deepEqual(
    children.map((item) => ({
      label: item.label,
      tabValue: item.tabValue,
      matchTabValues: item.matchTabValues,
      icon: item.icon,
    })),
    [
      {
        label: "Báo cáo lãi lỗ",
        tabValue: "overview",
        matchTabValues: ["overview", "pnl"],
        icon: "dashboard",
      },
      {
        label: "Sổ doanh thu",
        tabValue: "book",
        matchTabValues: ["book", "daily", "monthly", "staff"],
        icon: "receipt_long",
      },
      {
        label: "Sổ xuất nhập kho",
        tabValue: "inventory",
        matchTabValues: ["inventory"],
        icon: "inventory_2",
      },
      {
        label: "Kênh & Thị trường",
        tabValue: "sources",
        matchTabValues: ["sources", "demographics"],
        icon: "hub",
      },
      {
        label: "Đối soát VietSage",
        tabValue: "deposits",
        matchTabValues: ["deposits", "saas"],
        icon: "account_balance",
      },
      {
        label: "Công nợ từ OTA",
        tabValue: "ota-receivables",
        matchTabValues: ["ota-receivables"],
        icon: "receipt_long",
      },
    ],
  );

  const vietsageItem = children[4];
  const otaItem = children[5];
  const otaHref = `${reportsHref}?tab=ota-receivables`;
  assert.equal(isSubNavItemActive(otaItem, reportsHref, otaHref, children), true);
  assert.equal(isSubNavItemActive(vietsageItem, reportsHref, otaHref, children), false);
  for (const activePath of [
    `${reportsHref}?tab=deposits`,
    `${reportsHref}?tab=saas`,
    `${reportsHref}?tab=SAAS`,
  ]) {
    assert.equal(
      isSubNavItemActive(vietsageItem, reportsHref, activePath, children),
      true,
      `Expected vietsageItem active for ${activePath}`,
    );
  }
});

test("admin.billing resolves to 2 consolidated sub-nav items with multi-tab active matching", () => {
  const adminBillingHref = "/admin/billing" as const;
  const [adminBillingItem] = resolveWorkspaceSubNavigation([
    {
      key: "admin.billing",
      href: adminBillingHref,
      label: "Tài chính & đối soát",
      icon: "payments",
    },
  ]);

  const children = adminBillingItem.children ?? [];
  assert.deepEqual(
    children.map((item) => ({
      label: item.label,
      tabValue: item.tabValue,
      matchTabValues: item.matchTabValues,
      icon: item.icon,
    })),
    [
      {
        label: "Đối soát đặt phòng",
        tabValue: "deposits",
        matchTabValues: ["deposits"],
        icon: "account_balance",
      },
      {
        label: "Phí SaaS & Công nợ",
        tabValue: "invoices",
        matchTabValues: ["invoices", "finalize", "contracts", "localmate", "saas"],
        icon: "receipt_long",
      },
    ],
  );

  const [depositsTab, invoicesTab] = children;

  for (const activePath of [adminBillingHref, `${adminBillingHref}?tab=deposits`, `${adminBillingHref}?tab=unknown`]) {
    assert.equal(isSubNavItemActive(depositsTab, adminBillingHref, activePath, children), true, `Expected depositsTab active for ${activePath}`);
    assert.equal(isSubNavItemActive(invoicesTab, adminBillingHref, activePath, children), false);
  }

  for (const tab of ["invoices", "finalize", "contracts", "localmate", "saas"]) {
    const activePath = `${adminBillingHref}?tab=${tab}`;
    assert.equal(isSubNavItemActive(invoicesTab, adminBillingHref, activePath, children), true, `Expected invoicesTab active for ${activePath}`);
    assert.equal(isSubNavItemActive(depositsTab, adminBillingHref, activePath, children), false);
  }
});

test("owner hotel reports include finance tabs and staff reports keep the standard tabs", () => {
  const reportEntries: readonly DashboardNavItem[] = [
    {
      key: "owner.hotel.reports",
      href: "/owner/hotels/hotel-1/reports",
      label: "Báo cáo & Phân tích",
      icon: "analytics",
    },
    {
      key: "staff.reports",
      href: "/hotels/hotel-1/reports",
      label: "Báo cáo & Phân tích",
      icon: "analytics",
    },
  ];

  const resolved = resolveWorkspaceSubNavigation(reportEntries);

  for (const reportItem of resolved) {
    const children = reportItem.children ?? [];
    const expectedBase = [
      {
        label: "Báo cáo lãi lỗ",
        tabValue: "overview",
        matchTabValues: ["overview", "pnl"],
        icon: "dashboard",
      },
      {
        label: "Sổ doanh thu",
        tabValue: "book",
        matchTabValues: ["book", "daily", "monthly", "staff"],
        icon: "receipt_long",
      },
      {
        label: "Sổ xuất nhập kho",
        tabValue: "inventory",
        matchTabValues: ["inventory"],
        icon: "inventory_2",
      },
      {
        label: "Kênh & Thị trường",
        tabValue: "sources",
        matchTabValues: ["sources", "demographics"],
        icon: "hub",
      },
    ];
    const expected =
      reportItem.key === "owner.hotel.reports"
        ? [
            ...expectedBase,
            {
              label: "Đối soát VietSage",
              tabValue: "deposits",
              matchTabValues: ["deposits", "saas"],
              icon: "account_balance",
            },
            {
              label: "Công nợ từ OTA",
              tabValue: "ota-receivables",
              matchTabValues: ["ota-receivables"],
              icon: "receipt_long",
            },
          ]
        : expectedBase;

    assert.deepEqual(
      children.map((item) => ({
        label: item.label,
        tabValue: item.tabValue,
        matchTabValues: item.matchTabValues,
        icon: item.icon,
      })),
      expected,
    );

    const activeLabelsFor = (path: string) =>
      children
        .filter((child) => isSubNavItemActive(child, reportItem.href, path, children))
        .map((child) => child.label);

    assert.deepEqual(activeLabelsFor(reportItem.href), ["Báo cáo lãi lỗ"]);
    assert.deepEqual(activeLabelsFor(`${reportItem.href}?tab=overview`), ["Báo cáo lãi lỗ"]);
    assert.deepEqual(activeLabelsFor(`${reportItem.href}?tab=pnl`), ["Báo cáo lãi lỗ"]);

    for (const tab of ["book", "daily", "monthly", "staff"]) {
      assert.deepEqual(
        activeLabelsFor(`${reportItem.href}?tab=${tab}`),
        ["Sổ doanh thu"],
        `Expected Sổ doanh thu for ${reportItem.key}?tab=${tab}`,
      );
    }

    assert.deepEqual(activeLabelsFor(`${reportItem.href}?tab=inventory`), ["Sổ xuất nhập kho"]);

    for (const tab of ["sources", "demographics"]) {
      assert.deepEqual(
        activeLabelsFor(`${reportItem.href}?tab=${tab}`),
        ["Kênh & Thị trường"],
        `Expected Kênh & Thị trường for ${reportItem.key}?tab=${tab}`,
      );
    }
  }
});

test("front_desk settings sub-navigation exposes only rooms and services tabs", () => {
  const nav = resolveWorkspaceSubNavigation(
    [
      {
        key: "owner.hotel.settings",
        href: "/hotels/hotel-1/settings",
        label: "Thiết lập khách sạn",
        icon: "settings",
      },
    ],
    {
      persona: "front_desk",
      permissions: [
        "hotel.rooms.view",
        "hotel.rooms.manage",
        "hotel.rooms.qr.manage",
        "hotel.services.view",
        "hotel.services.manage",
        "hotel.reservations.view",
        "hotel.reservations.manage",
      ],
    },
  );

  assert.deepEqual(
    nav[0].children?.map((child) => child.tabValue),
    ["rooms", "services"],
  );
});
