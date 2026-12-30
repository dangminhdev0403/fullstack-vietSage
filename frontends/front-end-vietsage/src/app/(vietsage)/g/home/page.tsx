"use client";

import { VsBottomNav } from "../../_components/vs-bottom-nav";
import { VsIcon } from "../../_components/vs-icon";
import { VsTopBar } from "../../_components/vs-top-bar";
import { GuestHomeWelcome } from "@/features/guest-os/components/home/guest-home-welcome";
import { GuestAccessRequiredState } from "@/features/guest-os/components/shared/guest-access-required-state";
import { useGuestI18n } from "@/features/guest-os/i18n/use-guest-i18n";
import { useGuestStore, useGuestStoreHydrated } from "@/features/guest-os/store/guest-store";

function normalizeVietnameseText(value: string): string {
  return value.normalize("NFC");
}

export default function GuestHomePage() {
  const { locale, t } = useGuestI18n();
  const sessionToken = useGuestStore((state) => state.sessionToken);
  const hotel = useGuestStore((state) => state.hotel);
  const room = useGuestStore((state) => state.room);
  const isHydrated = useGuestStoreHydrated();

  const hotelName = normalizeVietnameseText(hotel?.name?.trim() || "VietSage Hotel");
  const roomLabel = room?.roomNumber
    ? normalizeVietnameseText(t("common.roomNumber", { room: room.roomNumber }))
    : null;
  const topBarRoomLabel = roomLabel ?? normalizeVietnameseText(t("home.roomFallback"));

  if (!isHydrated) return <div className="min-h-screen bg-[#f8f4ea]" />;
  if (!sessionToken) return <GuestAccessRequiredState icon={<VsIcon name="qr_code" className="text-2xl" />} />;

  const popularServices = [
    {
      id: "dining" as const,
      title: t("home.serviceDiningTitle"),
      description: t("home.serviceDiningDesc"),
      href: "/g/services",
    },
    {
      id: "housekeeping" as const,
      title: t("home.serviceHousekeepingTitle"),
      description: t("home.serviceHousekeepingDesc"),
      href: "/g/services",
    },
    {
      id: "other" as const,
      title: t("home.serviceOtherTitle"),
      description: t("home.serviceOtherDesc"),
      href: "/g/services",
    },
  ];

  const quickSteps = [
    {
      step: 1,
      id: "choose" as const,
      title: t("home.step1Title"),
      description: t("home.step1Desc"),
    },
    {
      step: 2,
      id: "submit" as const,
      title: t("home.step2Title"),
      description: t("home.step2Desc"),
    },
    {
      step: 3,
      id: "wait" as const,
      title: t("home.step3Title"),
      description: t("home.step3Desc"),
    },
  ];

  return (
    <div className="vs-guest-readable vs-safe-bottom min-h-screen overflow-x-hidden bg-[#f8f4ea] text-[#18211d]">
      <VsTopBar showLeftControl={false} rightMode="icons" rightLabel={topBarRoomLabel} languageBadge={locale} />
      <main>
        <GuestHomeWelcome
          roomLabel={roomLabel}
          scanSuccessTitle={t("home.scanSuccessTitle")}
          welcomeTitle={t("home.welcomeHotel", { hotel: hotelName })}
          welcomeDescription={t("home.welcomeDesc")}
          popularServicesTitle={t("home.popularServicesTitle")}
          popularServices={popularServices}
          quickGuideTitle={t("home.quickGuideTitle")}
          quickSteps={quickSteps}
          startCtaLabel={t("home.startServicesCta")}
          supportPrompt={t("home.supportPrompt")}
        />
      </main>
      <VsBottomNav active="home" />
    </div>
  );
}
