"use client";

import React, { useState, useTransition } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";

interface ScannerAccountFormProps {
  port: number;
  state: string;
  challenge: string;
  userEmail: string;
  userRole?: string | null;
}

export function ScannerAccountForm({
  port,
  state,
  challenge,
  userEmail,
  userRole,
}: ScannerAccountFormProps) {
  // Default is OFF / shared (strict requirement: explicit consent for trusted PC, default off/shared)
  const [trustedConsent, setTrustedConsent] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleAuthorize = () => {
    setError(null);
    startTransition(async () => {
      try {
        const response = await fetch("/api/auth/scanner/account/authorize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            port,
            state,
            challenge,
            trustedConsent,
          }),
        });

        const data = await response.json();
        if (response.status === 401) {
          const callbackUrl = `/scanner/account?port=${port}&state=${encodeURIComponent(state)}&challenge=${encodeURIComponent(challenge)}`;
          window.location.assign(`/dangnhap?callbackUrl=${encodeURIComponent(callbackUrl)}`);
          return;
        }
        if (!response.ok) {
          throw new Error(data.message || "Không thể cấp quyền cho Scanner");
        }

        if (data.redirectUrl) {
          window.location.href = data.redirectUrl;
        }
      } catch (err: unknown) {
        setError(err instanceof Error && err.message ? err.message : "Đã xảy ra lỗi khi kết nối");
      }
    });
  };

  const handleCancel = () => {
    const cancelUrl = `http://127.0.0.1:${port}/vietsage-scanner/account?error=access_denied&state=${encodeURIComponent(state)}`;
    window.location.href = cancelUrl;
  };

  return (
    <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
          <VsIcon name="verified_user" className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-white text-balance">
            Xác nhận đăng nhập Windows Scanner
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 text-pretty">
            Ứng dụng Scanner trên máy tính yêu cầu liên kết với tài khoản VietSage
          </p>
        </div>
      </div>

      {error && (
        <div className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          <VsIcon name="info" className="h-4 w-4 shrink-0" />
          <span className="text-pretty">{error}</span>
        </div>
      )}

      <div className="mt-5 space-y-4">
        <div className="rounded-xl bg-slate-50 p-3.5 dark:bg-slate-800/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">Tài khoản ủy quyền</div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-sm font-medium text-slate-900 dark:text-white">
              {userEmail}
            </span>
            {userRole && (
              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-800 dark:bg-blue-900/60 dark:text-blue-300 whitespace-nowrap">
                {userRole}
              </span>
            )}
          </div>
        </div>

        {/* Explicit Consent for Trusted PC - Default OFF / Unchecked */}
        <div className="rounded-xl border border-slate-200 p-4 transition-colors hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={trustedConsent}
              onChange={(e) => setTrustedConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-800"
            />
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                <VsIcon name="shield" className="h-3.5 w-3.5 text-slate-500" />
                <span>Tin cậy máy tính này</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 text-pretty">
                Cho phép ứng dụng Scanner tự động khôi phục phiên làm việc trên trình duyệt máy tính này. Bỏ chọn nếu dùng máy tính dùng chung hoặc máy công cộng.
              </p>
            </div>
          </label>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
        <button
          type="button"
          onClick={handleCancel}
          disabled={isPending}
          className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 whitespace-nowrap"
        >
          <VsIcon name="close" className="mr-1.5 h-3.5 w-3.5" />
          <span>Hủy bỏ</span>
        </button>
        <button
          type="button"
          onClick={handleAuthorize}
          disabled={isPending}
          className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white shadow hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
        >
          {isPending ? (
            <span>Đang xác nhận...</span>
          ) : (
            <>
              <VsIcon name="check" className="mr-1.5 h-3.5 w-3.5" />
              <span>Xác nhận đăng nhập</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
