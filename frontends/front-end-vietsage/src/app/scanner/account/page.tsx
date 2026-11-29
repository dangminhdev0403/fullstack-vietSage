import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { ScannerAccountForm } from "./_components/scanner-account-form";

interface ScannerAccountPageProps {
  searchParams: Promise<{
    port?: string;
    state?: string;
    challenge?: string;
  }>;
}

export default async function ScannerAccountPage({ searchParams }: ScannerAccountPageProps) {
  const params = await searchParams;
  const port = Number(params.port);
  const state = params.state?.trim() || "";
  const challenge = params.challenge?.trim() || "";

  // Require browser authentication via existing Auth.js
  const session = await auth();
  if (!session?.user?.id) {
    const callbackUrl = `/scanner/account?port=${encodeURIComponent(params.port || "")}&state=${encodeURIComponent(state)}&challenge=${encodeURIComponent(challenge)}`;
    redirect(`/dangnhap?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }

  // Validate port range and parameters
  const isValidPort = Number.isInteger(port) && port >= 1024 && port <= 65535;
  const isValidParams = isValidPort && state.length >= 8 && challenge.length >= 43;

  if (!isValidParams) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-xl dark:border-red-900/50 dark:bg-slate-900">
          <h1 className="text-base font-semibold text-red-600 dark:text-red-400 text-balance">
            Thông số yêu cầu không hợp lệ
          </h1>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 text-pretty">
            Yêu cầu liên kết từ Windows Scanner thiếu thông tin cổng kết nối hoặc mã bảo mật PKCE. Vui lòng thử lại từ ứng dụng Scanner.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
      <ScannerAccountForm
        port={port}
        state={state}
        challenge={challenge}
        userEmail={session.user.email || session.user.name || "Tài khoản VietSage"}
        userRole={session.activeRoleCode || session.user.roles?.[0] || null}
      />
    </main>
  );
}
