import Image from "next/image";
import Link from "next/link";
import { VietSageBrand } from "@/components/brand/vietsage-brand";
import { MarketingFooter } from "@/components/marketing/marketing-shell";

export function LaunchHold() {
  return (
    <div className="min-h-screen bg-[#F8F5EC]">
      <main className="relative grid min-h-screen place-items-center overflow-hidden bg-[#F8F5EC] px-4 py-10 sm:px-6 sm:py-14">
      {/* Full-bleed botanical cream-ivory, emerald & gold silk backdrop */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <Image
          src="/brand/vietsage-botanical-bg.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-center opacity-95"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 50% 48%, rgba(248, 245, 236, 0.28) 0%, rgba(248, 245, 236, 0.14) 55%, rgba(13, 72, 53, 0.12) 100%)",
          }}
        />
      </div>

      {/* Subtle corner ambient light accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -top-28 size-80 rounded-full bg-[#A8B9A5]/30 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-24 size-96 rounded-full bg-[#E8D5A7]/45 blur-3xl"
      />

      {/* Centered horizontal luxury ivory-gold card */}
      <section className="launch-card launch-border relative z-10 w-full max-w-4xl overflow-hidden rounded-[2rem] bg-[#F8F5EC]/92 px-6 py-11 text-center shadow-[0_28px_80px_rgba(13,72,53,0.16),0_0_28px_rgba(232,213,167,0.45)] backdrop-blur-md sm:px-12 sm:py-14">
        {/* Subtle inner silk sheen & gold-emerald bottom-right corner wave */}
        <svg
          aria-hidden="true"
          viewBox="0 0 820 480"
          fill="none"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full select-none"
        >
          <defs>
            <linearGradient id="vs-card-sheen" x1="0" y1="0" x2="820" y2="480" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
              <stop offset="48%" stopColor="#F8F5EC" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#E8D5A7" stopOpacity="0.28" />
            </linearGradient>
            <linearGradient id="vs-corner-emerald" x1="590" y1="320" x2="820" y2="480" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#145C43" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#0D4835" stopOpacity="0.96" />
            </linearGradient>
            <linearGradient id="vs-corner-sage" x1="560" y1="260" x2="820" y2="440" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#A8B9A5" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#145C43" stopOpacity="0.48" />
            </linearGradient>
            <linearGradient id="vs-corner-gold" x1="570" y1="350" x2="820" y2="470" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#E8D5A7" stopOpacity="0.25" />
              <stop offset="55%" stopColor="#C7A45B" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#E8D5A7" stopOpacity="0.95" />
            </linearGradient>
          </defs>
          <rect width="820" height="480" fill="url(#vs-card-sheen)" />
          {/* Delicate diagonal pale silk arc on left */}
          <path
            d="M-30 220 C120 155, 220 85, 310 -15"
            stroke="#E8D5A7"
            strokeOpacity="0.55"
            strokeWidth="1.5"
          />
          <path
            d="M-40 310 C110 235, 225 140, 365 -20"
            stroke="#C7A45B"
            strokeOpacity="0.2"
            strokeWidth="1"
          />
          {/* Bottom-right layered silk wave matching mockup */}
          <path
            d="M610 480 C665 405, 730 330, 820 268 L820 480 Z"
            fill="url(#vs-corner-sage)"
          />
          <path
            d="M640 480 C705 420, 755 375, 820 338 L820 480 Z"
            fill="url(#vs-corner-emerald)"
          />
          <path
            d="M636 480 C702 418, 754 373, 820 336"
            stroke="url(#vs-corner-gold)"
            strokeWidth="2.2"
          />
          <path
            d="M608 480 C664 404, 728 329, 820 266"
            stroke="#C7A45B"
            strokeOpacity="0.45"
            strokeWidth="1.2"
          />
        </svg>

        <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-col items-center">
          {/* Logo Mark inside gold-framed white rounded badge */}
          <VietSageBrand
            variant="mark"
            priority
            className="size-20 rounded-[1.25rem] border border-[#C7A45B]/75 bg-white p-2.5 shadow-[0_12px_28px_rgba(20,92,67,0.12),0_0_0_1px_rgba(232,213,167,0.6)] sm:size-[5.5rem]"
            markClassName="h-full w-full"
          />

          {/* VIETSAGE Wordmark blended smoothly onto Cream Ivory */}
          <VietSageBrand
            variant="wordmark"
            priority
            className="mt-4 bg-transparent! px-3 py-1"
            wordmarkClassName="h-6 w-auto mix-blend-multiply sm:h-7"
          />

          {/* Status Pill Badge */}
          <p className="mt-4 inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-[#C7A45B]/35 bg-[#E8D5A7]/65 px-4 py-1.5 text-xs font-semibold text-[#193B30] shadow-xs sm:text-sm">
            <span
              className="size-2 shrink-0 rounded-full bg-[#2E7D5B]"
              aria-hidden="true"
            />
            <span>Trải nghiệm mới đang được hoàn thiện</span>
          </p>

          {/* Main Display Heading */}
          <h1
            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
            className="launch-hero-title mt-5 text-balance text-[clamp(1.6rem,3.8vw,2.75rem)] leading-[1.16] sm:whitespace-nowrap"
          >
            <span className="font-bold not-italic">VietSage</span>{" "}
            <span className="font-semibold italic">đã sẵn sàng</span>{" "}
            <span className="launch-hero-highlight relative inline-block pr-1.5">
              <span>bứt phá.</span>
              <svg
                aria-hidden="true"
                viewBox="0 0 200 18"
                fill="none"
                preserveAspectRatio="none"
                className="pointer-events-none absolute -bottom-2.5 -left-1 h-3.5 w-[104%] select-none"
              >
                <defs>
                  <linearGradient id="vs-breakthrough-arc" x1="0" y1="9" x2="200" y2="9" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#E8D5A7" stopOpacity="0.25" />
                    <stop offset="22%" stopColor="#C7A45B" stopOpacity="0.95" />
                    <stop offset="55%" stopColor="#B88945" stopOpacity="1" />
                    <stop offset="85%" stopColor="#C7A45B" stopOpacity="0.85" />
                    <stop offset="100%" stopColor="#E8D5A7" stopOpacity="0.15" />
                  </linearGradient>
                </defs>
                <path
                  d="M2 14.5C56 3.5 138 2.5 198 13.5C140 7.2 58 8.2 2 14.5Z"
                  fill="url(#vs-breakthrough-arc)"
                />
              </svg>
            </span>
          </h1>

          {/* Supporting Description */}
          <p className="mt-4 max-w-xl text-pretty text-base leading-7 text-[#65736A] sm:text-[1.0625rem]">
            Chúng tôi trợ giúp các khách hàng vận hành nền tảng quản trị khách sạn thông minh. Sự thành công của Quý khách hàng là niềm vui và đích đến trong công việc của chúng tôi.
          </p>

          {/* Corporate Contact Block: Tên -> Địa chỉ -> SĐT -> Email */}
          <div
            aria-hidden="true"
            className="mt-5 h-px w-24 bg-gradient-to-r from-transparent via-[#C7A45B]/70 to-transparent"
          />

          <div className="mt-4 flex w-full max-w-3xl flex-col items-center text-center">
            <p className="text-base font-bold tracking-tight text-[#193B30] sm:text-lg">
              Công ty TNHH Lingopia
            </p>
            <p className="mt-1.5 text-pretty text-base leading-7 text-[#55645B]">
              Tầng 11, Tòa nhà đa năng số 169 Nguyễn Ngọc Vũ, Phường Yên Hòa, Hà Nội
            </p>
            <p className="mt-2 inline-flex flex-wrap items-center justify-center gap-1.5 text-base leading-7 text-[#55645B]">
              <svg
                className="size-[1.125rem] shrink-0 text-[#145C43]"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.85}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 0 0 2.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 0 1-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 0 0-1.091-.852H4.5A2.25 2.25 0 0 0 2.25 4.5v2.25Z"
                />
              </svg>
              <span>Điện thoại:</span>
              <a
                href="tel:0912345363"
                className="whitespace-nowrap font-semibold text-[#145C43] underline decoration-[#C7A45B]/80 underline-offset-4 transition-colors hover:text-[#0D4835] hover:decoration-[#9C7135]"
              >
                0912345.363
              </a>
            </p>
            <p className="mt-1 inline-flex flex-wrap items-center justify-center gap-1.5 text-base leading-7 text-[#55645B]">
              <svg
                className="size-[1.125rem] shrink-0 text-[#145C43]"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.85}
                aria-hidden="true"
              >
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path strokeLinecap="round" strokeLinejoin="round" d="m4 7 8 6 8-6" />
              </svg>
              <span>Email:</span>
              <a
                href="mailto:congnghesovn247@gmail.com"
                className="font-semibold text-[#145C43] underline decoration-[#C7A45B]/80 underline-offset-4 transition-colors hover:text-[#0D4835] hover:decoration-[#9C7135]"
              >
                congnghesovn247@gmail.com
              </a>
            </p>
          </div>

          {/* Action Buttons */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <Link
              href="/dangnhap"
              className="inline-flex min-h-12 items-center justify-center gap-2.5 whitespace-nowrap rounded-full bg-gradient-to-b from-[#C7A45B] via-[#B88945] to-[#9C7135] px-7 py-3 text-sm font-semibold text-white shadow-[0_10px_26px_rgba(184,137,69,0.42),inset_0_1px_0_rgba(232,213,167,0.75)] ring-1 ring-[#E8D5A7]/70 transition-all duration-200 hover:bg-[#9C7135] hover:from-[#B88945] hover:to-[#8C632D] hover:shadow-[0_14px_32px_rgba(156,113,53,0.48)] active:scale-[0.98] sm:text-base"
            >
              <svg
                className="size-[1.125rem] shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.9}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15.75 7.5a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.5 19.5a7.5 7.5 0 0 1 15 0"
                />
              </svg>
              <span>Đăng nhập hệ thống</span>
              <svg
                className="size-4 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.2}
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
              </svg>
            </Link>
            <Link
              href="/about"
              className="inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full border-[1.5px] border-[#C7A45B] bg-[#F8F5EC]/80 px-7 py-3 text-sm font-semibold text-[#193B30] shadow-xs transition-all duration-200 hover:border-[#9C7135] hover:bg-[#E8D5A7]/35 hover:text-[#0D4835] active:scale-[0.98] sm:text-base"
            >
              <svg
                className="size-[1.125rem] shrink-0 text-[#145C43]"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.85}
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 11.25v4.5m0-7.5h.01" />
              </svg>
              <span>Tìm hiểu thêm</span>
            </Link>
          </div>
        </div>
      </section>

      <style>{`
        .launch-hero-title {
          color: #145C43;
          font-weight: 800;
          letter-spacing: -0.025em;
        }

        .launch-hero-highlight {
          color: #B88945;
          font-weight: 700;
          font-style: italic;
        }

        .launch-border {
          isolation: isolate;
        }

        .launch-border::before {
          position: absolute;
          inset: 0;
          z-index: 2;
          padding: 1.5px;
          border-radius: inherit;
          background: linear-gradient(
            125deg,
            rgba(199, 164, 91, 0.85),
            rgba(232, 213, 167, 0.98),
            rgba(184, 137, 69, 0.78),
            rgba(20, 92, 67, 0.45),
            rgba(199, 164, 91, 0.9)
          );
          background-size: 260% 260%;
          content: "";
          animation: launch-border-flow 9s ease-in-out infinite;
          -webkit-mask:
            linear-gradient(#000 0 0) content-box,
            linear-gradient(#000 0 0);
          -webkit-mask-composite: xor;
          mask-composite: exclude;
          pointer-events: none;
        }

        @keyframes launch-border-flow {
          0%, 100% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
        }

        @media (prefers-reduced-motion: reduce) {
          .launch-border::before {
            animation: none;
          }
        }
      `}</style>
      </main>
      <MarketingFooter locale="vi" />
    </div>
  );
}
