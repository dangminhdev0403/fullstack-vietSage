import { Metadata } from "next";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import {
  FRONTDESK_HN2N_CCCD_SCANNER,
  hasHotelFeature,
} from "@/features/hotel-features/hotel-features";
import {
  validateChallenge,
  validateEphemeralPort,
  validateNonce,
} from "@/features/local-biometric/utils/loopback-uri";
import { ScannerConnectForm } from "@/features/local-biometric/components/scanner-connect-form";

export const metadata: Metadata = {
  title: "Kết nối máy quét CCCD | VietSage",
  description: "Xác nhận kết nối ứng dụng máy quét CCCD với khách sạn của bạn",
};

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    port?: string;
    state?: string;
    challenge?: string;
  }>;
};

export default async function ScannerConnectPage({ searchParams }: PageProps) {
  const params = await searchParams;

  let portNumber: number | null = null;
  let stateParam: string | null = null;
  let challengeParam: string | null = null;
  let validationError: string | null = null;

  try {
    portNumber = validateEphemeralPort(params.port);
    stateParam = validateNonce(params.state);
    challengeParam = validateChallenge(params.challenge);
  } catch (err) {
    validationError =
      err instanceof Error ? err.message : "Tham số kết nối không hợp lệ";
  }

  if (validationError || !portNumber || !stateParam || !challengeParam) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-slate-50">
        <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
            <svg
              className="h-7 w-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 text-balance">
            Yêu cầu kết nối không hợp lệ
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 text-pretty">
            {validationError ??
              "Thiếu thông số cổng kết nối, mã bảo mật (state) hoặc mã thử thách (challenge) từ ứng dụng máy quét."}
          </p>
          <p className="text-xs text-slate-500">
            Vui lòng mở ứng dụng máy quét CCCD trên máy tính và bấm kết nối lại.
          </p>
        </div>
      </main>
    );
  }

  const callbackUrl =
    `/scanner/connect?port=${portNumber}&state=${encodeURIComponent(stateParam)}&challenge=${encodeURIComponent(challengeParam)}` as `/${string}`;

  // Automatically redirects to login if unauthenticated or session expired
  const identity = await loadServerWorkspaceContext(callbackUrl);

  const canManage =
    identity.permissions.includes("hotel.stays.manage") ||
    identity.permissions.includes("hotel.stays.check-in");

  const eligibleHotels = identity.accessibleHotels.filter((hotel) =>
    hasHotelFeature(hotel.enabledFeatures, FRONTDESK_HN2N_CCCD_SCANNER),
  );

  if (!canManage || eligibleHotels.length === 0) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-slate-50">
        <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-800">
            <svg
              className="h-7 w-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
              />
            </svg>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 text-balance">
            Không có quyền kết nối máy quét
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 text-pretty">
            Tài khoản <span className="font-semibold">{identity.fullName}</span>{" "}
            chưa được phân quyền quản lý lượt lưu trú hoặc chưa có khách sạn nào
            được kích hoạt tính năng máy quét CCCD chuyên dụng.
          </p>
          <p className="text-xs text-slate-500">
            Vui lòng liên hệ quản trị viên khách sạn để kiểm tra quyền hạn và gói tính năng.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-slate-100/80">
      <div className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 p-6 sm:p-8">
        <ScannerConnectForm
          port={portNumber}
          state={stateParam}
          challenge={challengeParam}
          hotels={eligibleHotels}
          userName={identity.fullName}
          userRole={identity.activeRole?.name}
        />
      </div>
    </main>
  );
}
