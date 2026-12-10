import type { ReactNode } from "react";
import Image from "next/image";

import Link from "next/link";

import { VietSageBrand } from "@/components/brand/vietsage-brand";
import { VsIcon } from "./vs-icon";
import { VsLogoutButton } from "./vs-logout-button";
import { ChangePasswordDialog } from "@/features/account/security/change-password-dialog";

type VsTopBarProps = {
  title?: string;
  leftLabel?: string;
  rightLabel?: string;
  subtitle?: string;
  hotelName?: string | null;
  showRightInfo?: boolean;
  titleClassName?: string;
  menuAsButton?: boolean;
  showLeftControl?: boolean;
  rightMode?: "profile" | "icons" | "none";
  brandSize?: "regular" | "large";
  brandLockup?: boolean | "mobile";
  languageBadge?: string;
  headerClassName?: string;
  extraRightControls?: ReactNode;
};

const profileImage = "/brand/vietsage-logo.jpg";

function TopBarLeftControl({
  showLeftControl,
  shouldUseButton,
  icon,
}: {
  showLeftControl: boolean;
  shouldUseButton: boolean;
  icon: string;
}) {
  if (!showLeftControl) return null;
  if (shouldUseButton) {
    return (
      <button
        type="button"
        aria-label={icon === "arrow_back" ? "Quay lai" : "Mo menu"}
        className="flex size-11 items-center justify-center rounded-full text-[#24473d] transition-colors hover:bg-[#24473d]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b18b26]"
      >
        <VsIcon name={icon} className="text-[24px]" />
      </button>
    );
  }
  return <VsIcon name={icon} className="text-[24px] text-[#24473d]" />;
}

function TopBarRightControls({
  rightMode,
  rightLabel,
  subtitle,
  hotelName,
  showRightInfo,
  languageBadge,
  compactOnMobile,
  extraRightControls,
}: {
  rightMode: "profile" | "icons" | "none";
  rightLabel: string;
  subtitle?: string;
  hotelName?: string | null;
  showRightInfo: boolean;
  languageBadge: string;
  compactOnMobile: boolean;
  extraRightControls?: ReactNode;
}) {
  if (rightMode === "none") return null;

  if (rightMode === "icons") {
    return (
      <div className="flex shrink-0 items-center gap-2 text-[#5f6b63]">
        <Link
          href="/g/language"
          aria-label="Change language"
          className="flex size-11 items-center justify-center rounded-full bg-[#e8e5dc] text-sm font-black uppercase tracking-[0.08em] text-[#24473d] shadow-[inset_0_0_0_1px_rgba(36,71,61,0.04)] transition-colors hover:bg-[#ded9cc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b18b26]"
        >
          {languageBadge}
        </Link>
        <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#24473d]/15 bg-white p-0.5 shadow-sm">
          <Image
            src={profileImage}
            alt="Logo VietSage"
            width={44}
            height={44}
            className="h-full w-full object-cover rounded-full"
          />
        </div>
      </div>
    );
  }

  const isDuplicateSubtitle = Boolean(
    subtitle &&
    rightLabel &&
    subtitle.trim().toLowerCase() === rightLabel.trim().toLowerCase(),
  );
  const displaySubtitle = isDuplicateSubtitle ? null : subtitle;

  return (
    <div className="flex min-w-0 items-center gap-2 sm:gap-3">
      {extraRightControls}
      {showRightInfo ? (
        <div className="hidden min-w-0 max-w-[11rem] lg:max-w-[20rem] flex-col justify-center text-right leading-tight md:flex">
          <span className="truncate text-sm font-semibold text-[#17201b]">
            {rightLabel}
          </span>
          {hotelName || displaySubtitle ? (
            <span className="mt-0.5 truncate text-sm font-semibold text-[#215744]">
              {hotelName || displaySubtitle}
            </span>
          ) : null}
        </div>
      ) : null}

      <ChangePasswordDialog />
      <VsLogoutButton
        compactOnMobile={compactOnMobile}
        className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-[#24473d]/15 bg-white/50 py-2 text-base font-semibold text-[#24473d] transition-colors hover:bg-[#f8f1e6] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24473d] ${compactOnMobile ? "w-11 px-0 sm:w-auto sm:px-3.5" : "px-3.5"}`}
      />

      <div className="hidden size-10 shrink-0 lg:flex items-center justify-center overflow-hidden rounded-full border border-[#24473d]/15 bg-white p-0.5 shadow-[0_10px_24px_rgba(31,61,53,0.12)]">
        <Image
          src={profileImage}
          alt={`Logo VietSage (${rightLabel})`}
          width={40}
          height={40}
          className="h-full w-full object-cover rounded-full"
        />
      </div>
    </div>
  );
}

export function VsTopBar({
  title = "VietSage",
  leftLabel = "menu",
  rightLabel = "Khach",
  subtitle,
  hotelName,
  showRightInfo = true,
  titleClassName,
  menuAsButton = true,
  showLeftControl = true,
  rightMode = "profile",
  brandSize = "regular",
  brandLockup = true,
  languageBadge = "VI",
  headerClassName,
  extraRightControls,
}: VsTopBarProps) {
  const icon = leftLabel.toLowerCase() === "back" ? "arrow_back" : "menu";
  const shouldUseButton = icon === "arrow_back" || menuAsButton;
  const shouldRenderBrandLockup =
    brandLockup && title.trim().toLowerCase() === "vietsage";

  const brandMarkClass =
    brandSize === "large" ? "h-12 w-12" : "h-8 w-8 md:h-10 md:w-10";
  const brandWordmarkClass =
    brandSize === "large" ? "h-8 w-auto" : "h-5 w-auto md:h-7";

  return (
    <header
      className={`fixed top-0 z-40 flex h-16 w-full items-center justify-between gap-2 border-b border-[#dfe3e1] bg-white px-4 shadow-[0_1px_2px_rgba(23,32,27,0.04)] md:px-8 ${headerClassName ?? ""}`}
    >
      <div className="flex min-w-0 items-center gap-3 md:gap-4">
        <TopBarLeftControl
          showLeftControl={showLeftControl}
          shouldUseButton={shouldUseButton}
          icon={icon}
        />

        {shouldRenderBrandLockup && brandLockup === "mobile" ? (
          <div className="flex shrink-0 items-center gap-2 text-primary md:hidden">
            <span aria-hidden="true">
              <VietSageBrand
                variant="mark"
                priority
                className="size-11 rounded-2xl p-1.5"
                markClassName="h-full w-full"
              />
            </span>
            <span className="font-serif text-2xl font-bold leading-none tracking-[-0.03em]">
              VietSage
            </span>
          </div>
        ) : shouldRenderBrandLockup ? (
          <VietSageBrand
            priority
            className="gap-2 rounded-xl px-2 py-1 shadow-[0_8px_22px_rgba(31,61,53,0.07)]"
            markClassName={brandMarkClass}
            wordmarkClassName={brandWordmarkClass}
          />
        ) : (
          <p
            className={`vs-display tracking-tight text-[24px] text-[#17201b] text-balance ${
              titleClassName ?? "md:text-[48px] md:leading-[1.2]"
            }`}
          >
            {title}
          </p>
        )}
      </div>

      <TopBarRightControls
        rightMode={rightMode}
        rightLabel={rightLabel}
        subtitle={subtitle}
        hotelName={hotelName}
        showRightInfo={showRightInfo}
        languageBadge={languageBadge}
        compactOnMobile={brandLockup === "mobile"}
        extraRightControls={extraRightControls}
      />
    </header>
  );
}
