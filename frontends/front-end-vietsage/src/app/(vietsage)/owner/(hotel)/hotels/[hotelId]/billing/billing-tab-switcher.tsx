"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { ReportsPrimaryMobileNav } from "@/features/hotel-reports/components/reports-navigation-bars";
import { OwnerBookingDepositsClient } from "./owner-booking-deposits-client";
import { OwnerSaasBillingClient } from "./owner-saas-billing-client";

type BillingTab = "deposits" | "saas";

type BillingTabOption = {
  id: BillingTab;
  label: string;
  icon: string;
};

const VIETSAGE_TABS: readonly BillingTabOption[] = [
  { id: "deposits", label: "Đối soát đặt phòng", icon: "account_balance" },
  { id: "saas", label: "Phí VietSage SaaS", icon: "analytics" },
];

type BillingTabSwitcherProps = {
  hotelId: string;
};

function resolveBillingTab(raw: string | null | undefined): BillingTab {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === "saas") {
    return "saas";
  }
  return "deposits";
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

  const activeTabLabel =
    VIETSAGE_TABS.find((tab) => tab.id === activeTab)?.label ?? "Đối soát VietSage";

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        <ReportsPrimaryMobileNav
          activeTab={activeTab}
          pathname={pathname}
        />

        <div
          role="tablist"
          aria-label="Đối soát VietSage"
          className="inline-flex max-w-full items-center gap-1.5 overflow-x-auto rounded-2xl bg-[#ece7dc]/80 p-1.5 dark:bg-slate-800/80"
        >
          {VIETSAGE_TABS.map((subTab) => {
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
        {activeTab === "saas" ? (
          <OwnerSaasBillingClient hotelId={hotelId} />
        ) : (
          <OwnerBookingDepositsClient hotelId={hotelId} />
        )}
      </div>
    </div>
  );
}
