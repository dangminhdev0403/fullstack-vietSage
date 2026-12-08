import { Metadata } from "next";
import { loadServerWorkspaceContext } from "@/libs/server-workspace-context";
import { readServerSessionTokens } from "@/libs/server-session-tokens";
import {
  validateChallenge,
  validateEphemeralPort,
  validateNonce,
} from "@/features/local-biometric/utils/loopback-uri";
import { persistentWorkstationStatus } from "@/features/local-biometric/workstation/persistent-workstation-client";
import { ScannerConnectForm } from "@/features/local-biometric/components/scanner-connect-form";
import { VsLogoutButton } from "@/app/(vietsage)/_components/vs-logout-button";

export const metadata: Metadata = {
  title: "Ghép trạm với khách sạn | VietSage",
  description: "Ghép máy tính này làm Trạm lễ tân của khách sạn",
};

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    port?: string;
    state?: string;
    challenge?: string;
    status?: string;
  }>;
};

export default async function ScannerConnectPage({ searchParams }: PageProps) {
  const params = await searchParams;

  if (params.status === "done") {
    return (
      <main className="min-h-screen flex items-center justify-center px-4 py-8 sm:p-8 bg-[#f4f6f4] bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(28,84,67,0.09),transparent_70%)]">
        <div className="w-full max-w-[540px] overflow-hidden rounded-3xl border border-outline-variant/45 bg-surface-container-lowest shadow-[0_24px_64px_-20px_rgba(21,63,51,0.16)]">
          <div className="h-1.5 w-full bg-gradient-to-r from-primary via-primary-container to-secondary-fixed-dim" />
          <div className="p-7 sm:p-10 text-center space-y-5">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-fixed text-primary ring-1 ring-primary/15">
              <svg
                className="h-8 w-8"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <div className="space-y-2.5">
              <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-on-surface text-balance">
                Phiên ghép trạm đã được sử dụng
              </h1>
              <p className="text-base leading-relaxed text-on-surface-variant text-pretty">
                Kiểm tra kết quả trong ứng dụng VietSage Trạm lễ tân.
              </p>
            </div>
          </div>
        </div>
      </main>
    );
  }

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
      <main className="min-h-screen flex items-center justify-center px-4 py-8 sm:p-8 bg-[#f4f6f4] bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(28,84,67,0.09),transparent_70%)]">
        <div className="w-full max-w-[540px] overflow-hidden rounded-3xl border border-outline-variant/45 bg-surface-container-lowest shadow-[0_24px_64px_-20px_rgba(21,63,51,0.16)]">
          <div className="h-1.5 w-full bg-gradient-to-r from-secondary via-secondary-fixed-dim to-secondary-container" />
          <div className="p-7 sm:p-10 text-center space-y-5">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-secondary-fixed/65 text-secondary ring-1 ring-secondary/15">
              <svg
                className="h-8 w-8"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.9}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m0 3.75h.008v.008H12v-.008zm-7.93 2.5h15.86c1.54 0 2.502-1.667 1.732-3L13.732 4.5c-.77-1.333-2.694-1.333-3.464 0L2.338 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            </div>
            <div className="space-y-2.5">
              <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-on-surface text-balance">
                Yêu cầu kết nối không hợp lệ
              </h1>
              <p className="text-base leading-relaxed text-on-surface-variant text-pretty">
                {validationError ??
                  "Liên kết từ Trạm lễ tân bị thiếu hoặc đã hết hiệu lực."}
              </p>
            </div>
            <p className="text-base leading-relaxed text-on-surface-variant text-pretty">
              Trong VietSage Trạm lễ tân, chọn Ghép trạm với khách sạn để thử lại.
            </p>
          </div>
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

  const eligibleHotels = identity.accessibleHotels;

  if (!canManage || eligibleHotels.length === 0) {
    return (
      <main className="min-h-screen flex items-center justify-center px-4 py-8 sm:p-8 bg-[#f4f6f4] bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(28,84,67,0.09),transparent_70%)]">
        <div className="w-full max-w-[540px] overflow-hidden rounded-3xl border border-outline-variant/45 bg-surface-container-lowest shadow-[0_24px_64px_-20px_rgba(21,63,51,0.16)]">
          <div className="h-1.5 w-full bg-gradient-to-r from-error via-error/80 to-error-container" />
          <div className="p-7 sm:p-10 text-center space-y-5">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-error-container/70 text-error ring-1 ring-error/15">
              <svg
                className="h-8 w-8"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.9}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
                />
              </svg>
            </div>
            <div className="space-y-2.5">
              <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-on-surface text-balance">
                Chưa thể ghép trạm
              </h1>
              <p className="text-base leading-relaxed text-on-surface-variant text-pretty">
                {canManage
                  ? "Tài khoản của bạn chưa có khách sạn nào để ghép trạm."
                  : "Bạn cần quyền quản lý lưu trú hoặc làm thủ tục nhận phòng để ghép trạm."}
              </p>
            </div>
            <div className="pt-2">
              <VsLogoutButton
                redirectTo={`/dangnhap?reauth=1&callbackUrl=${encodeURIComponent(callbackUrl)}`}
                label="Đăng xuất để đổi tài khoản"
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-outline-variant/75 bg-surface-container-lowest px-6 py-3 text-base font-semibold text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
              />
            </div>
          </div>
        </div>
      </main>
    );
  }

  const { accessToken } = await readServerSessionTokens();
  let availableHotels = eligibleHotels.map((hotel) => ({
    ...hotel,
    workstationStatus: undefined as
      | {
          bound: boolean;
          online: boolean;
          linkedBy?: { email: string; roleName: string };
        }
      | undefined,
  }));

  if (accessToken) {
    availableHotels = await Promise.all(
      eligibleHotels.map(async (hotel) => {
        try {
          const status = await persistentWorkstationStatus(hotel.id, accessToken);
          return {
            ...hotel,
            workstationStatus: {
              bound: Boolean(status.bound),
              online: Boolean(status.online),
              linkedBy: status.linkedBy,
            },
          };
        } catch {
          return {
            ...hotel,
            workstationStatus: undefined,
          };
        }
      }),
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-8 sm:p-8 bg-[#f4f6f4] bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(28,84,67,0.09),transparent_70%)]">
      <div className="w-full max-w-[580px] overflow-hidden rounded-3xl border border-outline-variant/45 bg-surface-container-lowest shadow-[0_24px_64px_-20px_rgba(21,63,51,0.16)]">
        <div className="h-1.5 w-full bg-gradient-to-r from-primary via-primary-container to-secondary-fixed-dim" />
        <div className="p-6 sm:p-9">
          <ScannerConnectForm
            port={portNumber}
            state={stateParam}
            challenge={challengeParam}
            hotels={availableHotels}
          />
        </div>
      </div>
    </main>
  );
}
