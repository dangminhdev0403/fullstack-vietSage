import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import { ScannerAccountForm } from "./_components/scanner-account-form";

export const dynamic = "force-dynamic";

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

  // Validate port range and parameters before auth redirect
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

  const callbackUrl =
    `/scanner/account?port=${port}&state=${encodeURIComponent(state)}&challenge=${encodeURIComponent(challenge)}` as `/${string}`;

  // Always verify live backend session (redirects to /dangnhap if web session was logged out or revoked)
  const identity = await loadServerWorkspaceContext(callbackUrl);

  const isSuperAdmin =
    identity.activeRole?.code === "SUPER_ADMIN" ||
    identity.activeRole?.baseRoleCode === "SUPER_ADMIN";
  const hasStationRole =
    isSuperAdmin ||
    identity.permissions.includes("hotel.stays.manage") ||
    identity.permissions.includes("hotel.stays.check-in");

  if (!hasStationRole) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-xl dark:border-red-900/50 dark:bg-slate-900">
          <h1 className="text-base font-semibold text-red-600 dark:text-red-400 text-balance">
            Chưa có quyền sử dụng VietSage Trạm lễ tân
          </h1>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 text-pretty">
            Tài khoản hiện tại chưa được cấp quyền lễ tân hoặc vận hành khách sạn. Vui lòng đăng nhập bằng tài khoản khác hoặc liên hệ quản trị viên.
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
        userEmail={identity.email || identity.fullName}
        userRole={identity.activeRole?.name || identity.activeRole?.code || null}
      />
    </main>
  );
}
