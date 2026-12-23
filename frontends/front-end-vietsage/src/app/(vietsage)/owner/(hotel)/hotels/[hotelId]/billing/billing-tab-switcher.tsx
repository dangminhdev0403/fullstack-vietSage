"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { BillingReceivablesTableClient } from "./billing-receivables-table-client";
import { HotelExpensesClient } from "./hotel-expenses-client";
import { OwnerBookingDepositsClient } from "./owner-booking-deposits-client";
import { OwnerSaasBillingClient } from "./owner-saas-billing-client";

type BillingTab = "deposits" | "saas" | "receivables" | "expenses";
type BillingGroupId = "vietsage" | "internal";

type BillingTabOption = {
  id: BillingTab;
  label: string;
  icon: string;
};

type BillingGroupOption = {
  id: BillingGroupId;
  label: string;
  icon: string;
  defaultTab: BillingTab;
  subTabs: readonly BillingTabOption[];
};

const BILLING_GROUPS: readonly BillingGroupOption[] = [
  {
    id: "vietsage",
    label: "Đối soát VietSage",
    icon: "account_balance",
    defaultTab: "deposits",
    subTabs: [
      { id: "deposits", label: "Đối soát đặt phòng", icon: "account_balance" },
      { id: "saas", label: "Phí VietSage SaaS", icon: "analytics" },
    ],
  },
  {
    id: "internal",
    label: "Công nợ & Chi phí",
    icon: "account_balance_wallet",
    defaultTab: "receivables",
    subTabs: [
      { id: "receivables", label: "Công nợ phải thu", icon: "account_balance_wallet" },
      { id: "expenses", label: "Chi phí vận hành", icon: "payments" },
    ],
  },
];

type BillingTabSwitcherProps = {
  hotelId: string;
};

function resolveBillingTab(raw: string | null | undefined): BillingTab {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === "folios" || normalized === "receivables") {
    return "receivables";
  }
  if (
    normalized === "deposits" ||
    normalized === "saas" ||
    normalized === "expenses"
  ) {
    return normalized;
  }
  return "deposits";
}

function resolveBillingGroup(tab: BillingTab): BillingGroupOption {
  const groupId: BillingGroupId =
    tab === "receivables" || tab === "expenses" ? "internal" : "vietsage";
  return BILLING_GROUPS.find((group) => group.id === groupId) ?? BILLING_GROUPS[0];
}

export function BillingTabSwitcher({ hotelId }: BillingTabSwitcherProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlTab = resolveBillingTab(searchParams?.get("tab"));

  const [activeTab, setActiveTab] = useState<BillingTab>(urlTab);
  const [prevUrlTab, setPrevUrlTab] = useState<BillingTab>(urlTab);
  if (prevUrlTab !== urlTab) {
    setPrevUrlTab(urlTab);
    setActiveTab(urlTab);
  }

  const handleSelectTab = (nextTab: BillingTab) => {
    setActiveTab(nextTab);
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("tab", nextTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const activeGroup = resolveBillingGroup(activeTab);
  const activeTabLabel =
    activeGroup.subTabs.find((tab) => tab.id === activeTab)?.label ?? activeGroup.label;

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        {/* Mobile-only group navigation mirroring the 2 compact desktop sidebar items */}
        <div
          role="tablist"
          aria-label="Nhóm tài chính"
          className="flex items-center gap-1.5 overflow-x-auto rounded-2xl bg-[#ece7dc]/90 p-1.5 dark:bg-slate-800/90 md:hidden"
        >
          {BILLING_GROUPS.map((group) => {
            const isGroupActive = group.id === activeGroup.id;
            return (
              <button
                key={group.id}
                type="button"
                role="tab"
                aria-selected={isGroupActive}
                onClick={() => {
                  if (!isGroupActive) {
                    handleSelectTab(group.defaultTab);
                  }
                }}
                className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25483f] ${
                  isGroupActive
                    ? "bg-[#25483f] text-white shadow-xs dark:bg-emerald-700 dark:text-white"
                    : "text-[#35463e] hover:bg-white/70 hover:text-[#17201b] dark:text-slate-300 dark:hover:bg-slate-700/60 dark:hover:text-white"
                }`}
              >
                <VsIcon name={group.icon} className="text-lg shrink-0" />
                <span>{group.label}</span>
              </button>
            );
          })}
        </div>

        {/* Compact 2-tab switcher for the active group */}
        <div
          role="tablist"
          aria-label={activeGroup.label}
          className="inline-flex max-w-full items-center gap-1.5 overflow-x-auto rounded-2xl bg-[#ece7dc]/80 p-1.5 dark:bg-slate-800/80"
        >
          {activeGroup.subTabs.map((subTab) => {
            const isSubActive = activeTab === subTab.id;
            return (
              <button
                key={subTab.id}
                type="button"
                role="tab"
                aria-selected={isSubActive}
                onClick={() => handleSelectTab(subTab.id)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25483f] ${
                  isSubActive
                    ? "bg-white text-[#25483f] shadow-xs dark:bg-slate-900 dark:text-emerald-400"
                    : "text-slate-700 hover:bg-white/60 hover:text-[#17201b] dark:text-slate-300 dark:hover:bg-slate-700/60 dark:hover:text-white"
                }`}
              >
                <VsIcon
                  name={subTab.icon}
                  className={`text-lg shrink-0 ${
                    isSubActive
                      ? "text-[#25483f] dark:text-emerald-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                />
                <span>{subTab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" aria-label={activeTabLabel}>
        {activeTab === "deposits" ? (
          <OwnerBookingDepositsClient hotelId={hotelId} />
        ) : activeTab === "saas" ? (
          <OwnerSaasBillingClient hotelId={hotelId} />
        ) : activeTab === "receivables" ? (
          <BillingReceivablesTableClient hotelId={hotelId} />
        ) : (
          <HotelExpensesClient hotelId={hotelId} />
        )}
      </div>
    </div>
  );
}
