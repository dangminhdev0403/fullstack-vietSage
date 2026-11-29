"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";

export function VietSageAnalytics() {
  const pathname = usePathname();
  if (pathname === "/scanner" || pathname.startsWith("/scanner/")) return null;

  return (
    <>
      <Script
        async
        src="https://www.googletagmanager.com/gtag/js?id=G-S5153HRYYD"
        strategy="afterInteractive"
      />
      <Script id="vietsage-google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', 'G-S5153HRYYD');
        `}
      </Script>
    </>
  );
}
