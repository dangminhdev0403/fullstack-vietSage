"use client";

import Image from "next/image";
import Link from "next/link";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { GuestReveal } from "../motion/guest-reveal";
import { GuestStagger, GuestStaggerItem } from "../motion/guest-stagger";

const HERO_ROOM_IMAGE =
  "https://images.unsplash.com/photo-1611892440504-42a792e24d32?auto=format&fit=crop&w=1400&q=80";

type PopularServiceItem = {
  id: "dining" | "housekeeping" | "other";
  title: string;
  description: string;
  href: string;
};

type QuickStepItem = {
  step: number;
  id: "choose" | "submit" | "wait";
  title: string;
  description: string;
};

type GuestHomeWelcomeProps = {
  roomLabel?: string | null;
  scanSuccessTitle: string;
  welcomeTitle: string;
  welcomeDescription: string;
  popularServicesTitle: string;
  popularServices: PopularServiceItem[];
  quickGuideTitle: string;
  quickSteps: QuickStepItem[];
  startCtaLabel: string;
  supportPrompt: string;
};

function ServiceBadgeIcon({ id }: { id: PopularServiceItem["id"] }) {
  if (id === "dining") {
    return <VsIcon name="restaurant" className="text-2xl text-[#7d5400]" />;
  }
  if (id === "housekeeping") {
    return <VsIcon name="cleaning_services" className="text-2xl text-[#7d5400]" />;
  }
  return <VsIcon name="support_agent" className="text-2xl text-[#7d5400]" />;
}

function StepRightIcon({ id }: { id: QuickStepItem["id"] }) {
  if (id === "choose") {
    return (
      <svg viewBox="0 0 24 24" className="size-6 shrink-0 text-[#7d5400]" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 11.5V6.75a1.75 1.75 0 1 1 3.5 0v4.25m0-1.5a1.75 1.75 0 1 1 3.5 0v2m0-1a1.75 1.75 0 1 1 3.5 0v4.25A5.25 5.25 0 0 1 14.25 20h-2.1a4.5 4.5 0 0 1-3.35-1.5l-2.6-2.9a1.65 1.65 0 0 1 2.35-2.3l.45.45V11.5Z" />
      </svg>
    );
  }
  if (id === "submit") {
    return <VsIcon name="arrow_forward" className="text-2xl shrink-0 text-[#7d5400]" />;
  }
  return <VsIcon name="check_circle" className="text-2xl shrink-0 text-[#7d5400]" />;
}

export function GuestHomeWelcome(props: GuestHomeWelcomeProps) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 pb-28 pt-20 sm:px-6 sm:pb-16 sm:pt-24">
      {/* 1. Hero Welcome Card */}
      <GuestReveal>
        <section
          aria-labelledby="guest-home-welcome-heading"
          className="relative flex min-h-[260px] flex-col justify-end overflow-hidden rounded-2xl border border-[#25483f]/15 bg-[#18211d] shadow-[0_14px_34px_rgba(24,33,29,0.14)]"
        >
          <Image
            src={HERO_ROOM_IMAGE}
            alt=""
            fill
            priority
            sizes="(min-width: 672px) 672px, 100vw"
            className="object-cover object-center"
          />
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#18211d]/95 via-[#18211d]/75 to-[#18211d]/40"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col items-start gap-2.5 p-5 sm:p-7">
            <div className="flex size-12 items-center justify-center rounded-full border border-[#feba4c]/60 bg-[#feba4c]/20 text-[#feba4c] shadow-xs">
              <VsIcon name="check_circle" className="text-3xl" />
            </div>

            <h1
              id="guest-home-welcome-heading"
              className="vs-display text-2xl font-bold leading-tight text-[#feba4c] text-balance sm:text-3xl"
            >
              {props.scanSuccessTitle}
            </h1>

            <div className="flex flex-wrap items-center gap-2">
              <p className="text-base font-semibold text-white text-balance sm:text-lg">
                {props.welcomeTitle}
              </p>
              {props.roomLabel ? (
                <span className="inline-flex items-center rounded-full border border-[#feba4c]/50 bg-[#ffddb0]/20 px-3 py-0.5 text-xs font-bold whitespace-nowrap text-[#ffddb0]">
                  {props.roomLabel}
                </span>
              ) : null}
            </div>

            <p className="max-w-lg text-sm leading-relaxed text-white/90 text-pretty sm:text-base">
              {props.welcomeDescription}
            </p>
          </div>
        </section>
      </GuestReveal>

      <GuestStagger className="flex flex-col gap-4" interval={0.05}>
        {/* 2. Popular Services Card */}
        <GuestStaggerItem>
          <section
            aria-labelledby="guest-popular-services-heading"
            className="flex flex-col gap-4 rounded-2xl border border-[#25483f]/12 bg-[#fffdfa] p-5 shadow-[0_6px_24px_rgba(24,33,29,0.05)] sm:p-6"
          >
            <h2
              id="guest-popular-services-heading"
              className="vs-display text-center text-xl font-bold text-[#18211d] text-balance"
            >
              {props.popularServicesTitle}
            </h2>

            <div className="flex flex-col gap-2.5">
              {props.popularServices.map((service) => (
                <Link
                  key={service.id}
                  href={service.href}
                  className="group flex min-h-14 items-center justify-between gap-3 rounded-xl border border-[#25483f]/10 bg-[#f7f3e9] p-3.5 transition-colors hover:bg-[#efe9da] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#ffddb0]/60">
                      <ServiceBadgeIcon id={service.id} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-[#18211d] text-balance">
                        {service.title}
                      </h3>
                      <p className="mt-0.5 text-sm leading-snug text-[#3d4a42] text-pretty">
                        {service.description}
                      </p>
                    </div>
                  </div>
                  <VsIcon
                    name="chevron_right"
                    className="shrink-0 text-xl text-[#464653] transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              ))}
            </div>
          </section>
        </GuestStaggerItem>

        {/* 3. Quick Guide Card */}
        <GuestStaggerItem>
          <section
            aria-labelledby="guest-quick-guide-heading"
            className="flex flex-col gap-4 rounded-2xl border border-[#25483f]/12 bg-[#fffdfa] p-5 shadow-[0_6px_24px_rgba(24,33,29,0.05)] sm:p-6"
          >
            <div className="flex items-center justify-center gap-2">
              <svg viewBox="0 0 24 24" className="size-6 shrink-0 text-[#9e6a00]" fill="currentColor" aria-hidden="true">
                <path d="M12 2a7 7 0 0 0-4.4 12.44c.72.59 1.19 1.43 1.32 2.35l.08.71h6l.08-.71c.13-.92.6-1.76 1.32-2.35A7 7 0 0 0 12 2Zm-2.5 17.5a.5.5 0 0 0 .5.5h4a.5.5 0 0 0 .5-.5V19h-5v.5Zm1 2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5V21h-3v.5Z" />
              </svg>
              <h2
                id="guest-quick-guide-heading"
                className="vs-display text-center text-xl font-bold text-[#18211d] text-balance"
              >
                {props.quickGuideTitle}
              </h2>
            </div>

            <ol className="flex flex-col gap-2.5">
              {props.quickSteps.map((step) => (
                <li
                  key={step.id}
                  className="flex items-center gap-3.5 rounded-xl border border-[#25483f]/10 bg-[#f7f3e9] p-3.5"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#feba4c] text-sm font-bold text-[#291800]">
                    {step.step}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-semibold text-[#18211d] text-balance">
                      {step.title}
                    </h3>
                    <p className="mt-0.5 text-sm leading-snug text-[#3d4a42] text-pretty">
                      {step.description}
                    </p>
                  </div>
                  <StepRightIcon id={step.id} />
                </li>
              ))}
            </ol>
          </section>
        </GuestStaggerItem>

        {/* 4. Primary CTA Button */}
        <GuestStaggerItem>
          <Link
            href="/g/services"
            className="flex min-h-14 w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-full bg-emerald-600 px-6 text-base font-bold text-white shadow-xs shadow-emerald-600/20 transition-colors hover:bg-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="currentColor" aria-hidden="true">
              <path d="M13.13 22.19 11.5 18.36c1.3-.57 2.47-1.41 3.43-2.46l-1.8 6.29ZM5.64 12.5l-3.83-1.63 6.29-1.8c-1.05.96-1.89 2.13-2.46 3.43Zm14.12-8.26c-4.4-.52-8.9 1.01-12.1 4.21l-.2.2c-.86.86-1.56 1.84-2.09 2.91l5.55 5.55c1.07-.53 2.05-1.23 2.91-2.09l.2-.2c3.2-3.2 4.73-7.7 4.21-12.1l-.08-.48-.4-.08Zm-4.95 5.79a1.75 1.75 0 1 1-2.47-2.47 1.75 1.75 0 0 1 2.47 2.47Z" />
            </svg>
            <span>{props.startCtaLabel}</span>
            <VsIcon name="arrow_forward" className="text-xl" />
          </Link>
        </GuestStaggerItem>
      </GuestStagger>

      {/* 5. Support Footer */}
      <footer className="flex items-center justify-center gap-2 py-2 text-center text-sm text-[#3d4a42]">
        <VsIcon name="support_agent" className="shrink-0 text-lg text-[#25483f]" />
        <p className="text-pretty">
          {props.supportPrompt}{" "}
          <Link
            href="/g/messages"
            className="font-bold text-[#006948] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            0
          </Link>
        </p>
      </footer>
    </div>
  );
}
