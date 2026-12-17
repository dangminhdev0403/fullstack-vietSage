"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { cameraResource } from "../resources/camera-resource";

export function CameraTelegramModal({
  hotelId,
  isOpen,
  onClose,
}: {
  hotelId: string;
  isOpen: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closingProgrammaticallyRef = useRef(false);
  const queryClient = useQueryClient();
  const [chatId, setChatId] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [savedChatId, setSavedChatId] = useState("");
  const [savedIsActive, setSavedIsActive] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const bound = useMemo(() => cameraResource.bind({ hotelId }), [hotelId]);
  const telegramRouteOptions = useMemo(
    () => bound.queries.telegramRoute.options(undefined as never),
    [bound],
  );
  const routeQuery = useQuery({
    ...telegramRouteOptions,
    enabled: Boolean(isOpen && hotelId),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const saveMutationOptions = useMemo(
    () => bound.mutations.saveTelegramRoute.options(),
    [bound],
  );
  const saveMutation = useMutation({
    ...saveMutationOptions,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: telegramRouteOptions.queryKey });
    },
  });

  const testMutationOptions = useMemo(
    () => bound.mutations.testTelegramRoute.options(),
    [bound],
  );
  const testMutation = useMutation(testMutationOptions);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    closingProgrammaticallyRef.current = false;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
    queueMicrotask(() => setNotice(null));

    return () => {
      if (dialog?.open) {
        closingProgrammaticallyRef.current = true;
        dialog.close();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !routeQuery.data) return;
    const nextChatId = routeQuery.data.telegramChatId ?? "";
    const nextActive = routeQuery.data.routeId ? routeQuery.data.isActive : true;
    const nextSavedActive = Boolean(routeQuery.data.routeId && routeQuery.data.isActive);
    queueMicrotask(() => {
      setChatId(nextChatId);
      setIsActive(nextActive);
      setSavedChatId(nextChatId.trim());
      setSavedIsActive(nextSavedActive);
    });
  }, [isOpen, routeQuery.data]);

  const loading = routeQuery.isLoading || routeQuery.isFetching;
  const saving = saveMutation.isPending;
  const testing = testMutation.isPending;
  const trimmedChatId = chatId.trim();
  const isDirty = trimmedChatId !== savedChatId || isActive !== savedIsActive;
  const canSendTest = !loading && !saving && !testing && !isDirty && savedIsActive && Boolean(savedChatId);

  const handleDialogClose = () => {
    if (closingProgrammaticallyRef.current) {
      closingProgrammaticallyRef.current = false;
      return;
    }
    onClose();
  };

  const handleSave = async () => {
    queueMicrotask(() => setNotice(null));
    try {
      const saved = await saveMutation.mutateAsync({
        telegramChatId: trimmedChatId,
        isActive,
      });
      const persistedChatId = (saved.telegramChatId ?? trimmedChatId).trim();
      setChatId(persistedChatId);
      setIsActive(saved.isActive);
      setSavedChatId(persistedChatId);
      setSavedIsActive(saved.isActive);
      setNotice({
        tone: "ok",
        text: saved.isActive
          ? "Đã lưu kênh Telegram nhận cảnh báo vào phòng trống."
          : "Đã lưu và tạm tắt gửi ảnh qua Telegram.",
      });
    } catch (err: unknown) {
      const msg = err instanceof Error && err.message ? err.message : "Không lưu được cấu hình Telegram.";
      setNotice({ tone: "err", text: msg });
    }
  };

  const handleTest = async () => {
    queueMicrotask(() => setNotice(null));
    try {
      await testMutation.mutateAsync(undefined as never);
      setNotice({ tone: "ok", text: "Đã gửi tin nhắn kiểm tra tới Telegram." });
    } catch (err: unknown) {
      const msg = err instanceof Error && err.message ? err.message : "Chưa gửi được tin nhắn thử.";
      setNotice({ tone: "err", text: msg });
    }
  };

  if (!isOpen) return null;

  const queryErrorText =
    routeQuery.isError && !notice
      ? routeQuery.error instanceof Error && routeQuery.error.message
        ? routeQuery.error.message
        : "Không tải được cấu hình Telegram."
      : null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleDialogClose}
      className="m-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/50"
    >
      <div className="flex flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 id={titleId} className="text-lg font-bold text-balance">
            Cảnh báo phòng trống qua Telegram
          </h3>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <VsIcon name="close" className="h-5 w-5" />
          </button>
        </header>

        <div className="space-y-4 px-5 py-4">
          {loading ? (
            <p className="text-sm text-slate-600" role="status">
              Đang tải cấu hình Telegram...
            </p>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="camera-telegram-chat-id" className="block text-sm font-semibold text-slate-800">
                  Telegram Chat ID
                </label>
                <input
                  id="camera-telegram-chat-id"
                  type="text"
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="Ví dụ: -1001234567890"
                  disabled={saving || testing}
                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:opacity-60"
                />
                <p className="text-xs text-slate-500 text-pretty">
                  Nhập ID nhóm/kênh Telegram riêng đã thêm bot VietSage làm thành viên.
                </p>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 px-3.5 py-2.5">
                <input
                  type="checkbox"
                  checked={isActive}
                  disabled={saving || testing}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 accent-[#123d2a]"
                />
                <span className="text-base font-medium text-slate-800 text-pretty">
                  Gửi ảnh khi có người vào phòng và phòng vẫn ở trạng thái Trống
                </span>
              </label>

              {isDirty && trimmedChatId && (
                <p className="text-xs text-amber-800 text-pretty">
                  Lưu cấu hình trước khi gửi tin thử để kiểm tra đúng nhóm vừa chỉnh sửa.
                </p>
              )}

              {(notice || queryErrorText) && (
                <div
                  role={notice?.tone === "ok" ? "status" : "alert"}
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium text-pretty ${
                    notice?.tone === "ok"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-rose-200 bg-rose-50 text-rose-900"
                  }`}
                >
                  {notice?.text ?? queryErrorText}
                </div>
              )}
            </>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5">
          <button
            type="button"
            disabled={!canSendTest}
            onClick={() => void handleTest()}
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            {testing ? "Đang gửi thử..." : "Gửi tin thử"}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || testing}
              onClick={onClose}
              className="inline-flex min-h-10 items-center justify-center rounded-lg px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={loading || saving || testing || !trimmedChatId}
              onClick={() => void handleSave()}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[#123d2a] px-4 text-sm font-semibold text-white hover:bg-[#0e3021] disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? "Đang lưu..." : "Lưu cấu hình"}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
