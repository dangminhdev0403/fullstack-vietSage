"use client";

import Image from "next/image";
import Link from "next/link";

import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { GuestStagger, GuestStaggerItem } from "../motion/guest-stagger";

const heroImage = "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1600&q=80";

type GuestHomeHeroProps = {
  greeting: string;
  title: string;
  description: string;
  primaryLabel: string;
  secondaryLabel: string;
  imageAlt: string;
};

export function GuestHomeHero(props: GuestHomeHeroProps) {
  return (
    <section className="relative min-h-[calc(100svh-8.5rem)] overflow-hidden md:min-h-[calc(100dvh-4rem)]">
      <Image src={heroImage} alt={props.imageAlt} fill priority sizes="100vw" className="object-cover" />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(24,33,29,0.88)_0%,rgba(24,33,29,0.64)_48%,rgba(24,33,29,0.22)_100%)]" />
      <div className="vs-container relative z-10 flex min-h-[calc(100svh-8.5rem)] items-center px-4 py-8 sm:py-12 md:min-h-[calc(100dvh-4rem)]">
        <GuestStagger className="max-w-2xl text-white" interval={0.07}>
          <GuestStaggerItem><p className="text-sm font-semibold text-[#f4d36f]">{props.greeting}</p></GuestStaggerItem>
          <GuestStaggerItem><h1 className="mt-3 text-[34px] font-semibold leading-[1.08] text-balance sm:mt-4 sm:text-[44px] md:text-[64px] lg:text-[72px]">{props.title}</h1></GuestStaggerItem>
          <GuestStaggerItem><p className="mt-4 max-w-xl text-base leading-7 text-pretty text-white/82 sm:mt-5 md:text-lg">{props.description}</p></GuestStaggerItem>
          <GuestStaggerItem>
            <div className="mt-7 flex flex-col gap-3 sm:mt-8 sm:flex-row">
              <Link href="/g/services" className="vs-touch-button inline-flex min-h-14 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#f4d36f] px-6 text-sm font-bold text-[#18211d] shadow-[0_18px_42px_rgba(0,0,0,0.24)] sm:px-7 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                {props.primaryLabel}<VsIcon name="arrow_forward" className="text-base" />
              </Link>
              <Link href="/g/requests" className="vs-touch-button inline-flex min-h-14 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/35 bg-white/12 px-6 text-sm font-bold text-white backdrop-blur transition-colors hover:bg-white/18 sm:px-7 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d36f]">
                {props.secondaryLabel}<VsIcon name="chevron_right" className="text-lg" />
              </Link>
            </div>
          </GuestStaggerItem>
        </GuestStagger>
      </div>
    </section>
  );
}

