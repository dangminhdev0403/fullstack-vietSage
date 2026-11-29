"use client";

import { signIn } from "next-auth/react";
import { useEffect, useRef, useState } from "react";

export function ScannerRestoreForm({ hasBrowserSession }: { hasBrowserSession: boolean }) {
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const ticket = new URLSearchParams(window.location.hash.slice(1)).get("ticket");
    window.history.replaceState(null, "", window.location.pathname);

    if (hasBrowserSession) {
      window.location.replace("/api/auth/post-login");
      return;
    }

    if (!ticket) {
      setFailed(true);
      return;
    }

    async function restore() {
      try {
        const result = await signIn("credentials", {
          scannerRestoreTicket: ticket,
          redirect: false,
        });
        if (!result?.ok || result.error) {
          setFailed(true);
          return;
        }
        window.location.replace("/api/auth/post-login");
      } catch {
        setFailed(true);
      }
    }

    void restore();
  }, [hasBrowserSession]);

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--surface)] p-4">
      <div className="w-full max-w-md rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-6">
        {failed ? (
          <>
            <h1 className="text-balance text-xl font-semibold">Cần đăng nhập VietSage</h1>
            <p className="mt-3 text-pretty text-base" role="alert">
              Phiên tự động đã hết hiệu lực hoặc trình duyệt này chưa được tin cậy.
            </p>
            <a
              className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-[var(--primary)] px-4 text-base font-medium text-[var(--on-primary)]"
              href="/dangnhap?reauth=1"
            >
              Đăng nhập
            </a>
          </>
        ) : (
          <h1 className="text-balance text-xl font-semibold" role="status">Đang mở VietSage</h1>
        )}
      </div>
    </main>
  );
}
