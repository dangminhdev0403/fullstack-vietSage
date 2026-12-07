"use client";

import Link from "next/link";
import { signIn, signOut } from "next-auth/react";
import { useEffect, useRef, useState } from "react";

type RestoreState =
  | { kind: "loading" }
  | { kind: "consent"; ticket: string; email: string }
  | {
      kind: "account_conflict";
      ticket: string;
      email: string;
      hasValidConsentProof: boolean;
      directAppLogin: boolean;
    }
  | { kind: "failed"; message: string };

type PreviewPayload = {
  email: string;
  hasValidConsentProof: boolean;
  sameAccount: boolean;
  differentAccount: boolean;
  directAppLogin: boolean;
};

const DEFAULT_ERROR_MESSAGE =
  "Phiên tự động đã hết hiệu lực hoặc trình duyệt này chưa được tin cậy.";

export function ScannerRestoreForm({ hasBrowserSession }: { hasBrowserSession: boolean }) {
  const started = useRef(false);
  const [state, setState] = useState<RestoreState>({ kind: "loading" });
  const [trustBrowser, setTrustBrowser] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  async function completeSignIn(ticket: string): Promise<boolean> {
    const result = await signIn("credentials", {
      scannerRestoreTicket: ticket,
      redirect: false,
    });
    if (!result?.ok || result.error) {
      return false;
    }
    window.location.replace("/api/auth/post-login");
    return true;
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const ticket = new URLSearchParams(window.location.hash.slice(1)).get("ticket");
    window.history.replaceState(null, "", window.location.pathname);

    if (!ticket) {
      if (hasBrowserSession) {
        window.location.replace("/api/auth/post-login");
        return;
      }
      queueMicrotask(() => {
        setState({ kind: "failed", message: DEFAULT_ERROR_MESSAGE });
      });
      return;
    }

    async function inspectAndRestore(rawTicket: string) {
      try {
        const previewRes = await fetch("/api/auth/scanner/account/restore/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticket: rawTicket }),
        });

        if (!previewRes.ok) {
          const errData = (await previewRes.json().catch(() => null)) as {
            message?: string;
          } | null;
          setState({
            kind: "failed",
            message: errData?.message || DEFAULT_ERROR_MESSAGE,
          });
          return;
        }

        const preview = (await previewRes.json()) as PreviewPayload;
        if (preview.sameAccount) {
          window.location.replace("/api/auth/post-login");
          return;
        }

        if (preview.differentAccount) {
          setState({
            kind: "account_conflict",
            ticket: rawTicket,
            email: preview.email,
            hasValidConsentProof: preview.hasValidConsentProof,
            directAppLogin: preview.directAppLogin,
          });
          return;
        }

        if (preview.hasValidConsentProof) {
          const ok = await completeSignIn(rawTicket);
          if (!ok) {
            setState({ kind: "failed", message: DEFAULT_ERROR_MESSAGE });
          }
          return;
        }

        if (preview.directAppLogin) {
          setState({ kind: "consent", ticket: rawTicket, email: preview.email });
          return;
        }

        setState({ kind: "failed", message: DEFAULT_ERROR_MESSAGE });
      } catch {
        setState({ kind: "failed", message: DEFAULT_ERROR_MESSAGE });
      }
    }

    void inspectAndRestore(ticket);
  }, [hasBrowserSession]);

  async function handleApproveConsent(
    ticket: string,
    signOutFirst: boolean,
    skipConsentRequest = false,
  ) {
    if (submitting) return;
    setSubmitting(true);
    try {
      if (signOutFirst) {
        await signOut({ redirect: false });
      }
      if (!skipConsentRequest) {
        const consentRes = await fetch("/api/auth/scanner/account/restore/consent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticket, trustBrowser }),
        });
        if (!consentRes.ok) {
          const errData = (await consentRes.json().catch(() => null)) as {
            message?: string;
          } | null;
          setState({
            kind: "failed",
            message: errData?.message || DEFAULT_ERROR_MESSAGE,
          });
          return;
        }
      }

      const ok = await completeSignIn(ticket);
      if (!ok) {
        setState({ kind: "failed", message: DEFAULT_ERROR_MESSAGE });
      }
    } catch {
      setState({ kind: "failed", message: DEFAULT_ERROR_MESSAGE });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--surface)] p-4">
      <div className="w-full max-w-md rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-6">
        {state.kind === "loading" && (
          <h1 className="text-balance text-xl font-semibold" role="status">
            Đang mở VietSage
          </h1>
        )}

        {state.kind === "consent" && (
          <>
            <h1 className="text-balance text-xl font-semibold">Xác nhận mở VietSage</h1>
            <p className="mt-3 text-pretty text-sm text-[var(--on-surface-variant)]">
              Đăng nhập tự động từ ứng dụng Trạm lễ tân với tài khoản{" "}
              <strong className="font-semibold text-[var(--on-surface)]">{state.email}</strong>.
            </p>
            <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--outline-variant)] p-3">
              <input
                type="checkbox"
                checked={trustBrowser}
                disabled={submitting}
                onChange={(e) => setTrustBrowser(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
              />
              <span className="text-pretty text-xs leading-relaxed text-[var(--on-surface-variant)]">
                Tin cậy trình duyệt này để lần sau tự động vào thẳng VietSage (30 ngày). Bỏ chọn nếu
                dùng máy công cộng.
              </span>
            </label>
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleApproveConsent(state.ticket, false)}
                className="inline-flex min-h-11 items-center rounded-lg bg-[var(--primary)] px-4 text-sm font-medium text-[var(--on-primary)] disabled:opacity-60 whitespace-nowrap"
              >
                {submitting ? "Đang đăng nhập..." : "Tiếp tục vào VietSage"}
              </button>
              <a
                className="inline-flex min-h-11 items-center rounded-lg border border-[var(--outline-variant)] px-4 text-sm font-medium whitespace-nowrap"
                href="/dangnhap"
              >
                Hủy
              </a>
            </div>
          </>
        )}

        {state.kind === "account_conflict" && (
          <>
            <h1 className="text-balance text-xl font-semibold">Trình duyệt đang dùng tài khoản khác</h1>
            <p className="mt-3 text-pretty text-sm text-[var(--on-surface-variant)]" role="alert">
              Ứng dụng Trạm lễ tân đang mở tài khoản{" "}
              <strong className="font-semibold text-[var(--on-surface)]">{state.email}</strong>,
              khác với phiên đang đăng nhập trên trình duyệt này.
            </p>
            {state.directAppLogin && (
              <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--outline-variant)] p-3">
                <input
                  type="checkbox"
                  checked={trustBrowser}
                  disabled={submitting}
                  onChange={(e) => setTrustBrowser(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                />
                <span className="text-pretty text-xs leading-relaxed text-[var(--on-surface-variant)]">
                  Tin cậy trình duyệt này để lần sau tự động vào thẳng VietSage (30 ngày). Bỏ chọn nếu
                  dùng máy công cộng.
                </span>
              </label>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {state.directAppLogin ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleApproveConsent(state.ticket, true, false)}
                  className="inline-flex min-h-11 items-center rounded-lg bg-[var(--primary)] px-4 text-sm font-medium text-[var(--on-primary)] disabled:opacity-60 whitespace-nowrap"
                >
                  {submitting ? "Đang chuyển tài khoản..." : "Đăng xuất & chuyển tài khoản"}
                </button>
              ) : (
                <a
                  className="inline-flex min-h-11 items-center rounded-lg bg-[var(--primary)] px-4 text-sm font-medium text-[var(--on-primary)] whitespace-nowrap"
                  href="/dangnhap?reauth=1"
                >
                  Đăng nhập tài khoản khác
                </a>
              )}
              <Link
                className="inline-flex min-h-11 items-center rounded-lg border border-[var(--outline-variant)] px-4 text-sm font-medium whitespace-nowrap"
                href="/api/auth/post-login"
                prefetch={false}
              >
                Giữ phiên hiện tại
              </Link>
            </div>
          </>
        )}

        {state.kind === "failed" && (
          <>
            <h1 className="text-balance text-xl font-semibold">Cần đăng nhập VietSage</h1>
            <p className="mt-3 text-pretty text-base" role="alert">
              {state.message}
            </p>
            <a
              className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-[var(--primary)] px-4 text-base font-medium text-[var(--on-primary)] whitespace-nowrap"
              href="/dangnhap?reauth=1"
            >
              Đăng nhập
            </a>
          </>
        )}
      </div>
    </main>
  );
}
