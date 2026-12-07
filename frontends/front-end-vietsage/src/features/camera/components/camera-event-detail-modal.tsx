"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { cameraRepository } from "../repositories/camera-repository";
import { fetchCameraEventPhotoFromStation } from "../camera-photo";
import type { CameraEventRow, CameraPhotoFetchResult } from "../types/camera-contract";

function formatFullDateTime(value: string, timeZone: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("vi-VN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  });
}

export function CameraEventDetailModal({
  hotelId,
  event,
  isOpen,
  onClose,
  timeZone,
}: {
  hotelId: string;
  event: CameraEventRow | null;
  isOpen: boolean;
  onClose: () => void;
  timeZone: string;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const photoRequestRef = useRef<AbortController | null>(null);
  const photoUrlRef = useRef<string | null>(null);

  const [isLoadingPhoto, setIsLoadingPhoto] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<{
    status: Exclude<CameraPhotoFetchResult["status"], "SUCCESS">;
    message: string;
  } | null>(null);

  const eventId = event?.eventId ?? null;

  const handleLoadPhoto = useCallback(async () => {
    if (!eventId || photoRequestRef.current) return;
    const controller = new AbortController();
    photoRequestRef.current = controller;
    const { signal } = controller;
    setIsLoadingPhoto(true);
    setPhotoError(null);
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    photoUrlRef.current = null;
    setPhotoUrl(null);

    try {
      const ticketResponse = await cameraRepository.createPhotoTicket(hotelId, eventId, signal);
      if (signal.aborted) return;
      if (!ticketResponse?.ticket) {
        setPhotoError({
          status: "ERROR",
          message: "Không lấy được vé xem ảnh từ máy chủ VietSage",
        });
        return;
      }

      const result = await fetchCameraEventPhotoFromStation(ticketResponse.ticket, { signal });
      if (signal.aborted) {
        if (result.status === "SUCCESS") URL.revokeObjectURL(result.objectUrl);
        return;
      }
      if (result.status === "SUCCESS") {
        photoUrlRef.current = result.objectUrl;
        setPhotoUrl(result.objectUrl);
      } else {
        setPhotoError({
          status: result.status,
          message: result.message,
        });
      }
    } catch (err) {
      if (signal.aborted) return;
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Không thể lấy vé xác thực xem ảnh";
      setPhotoError({
        status: "ERROR",
        message,
      });
    } finally {
      if (photoRequestRef.current === controller) {
        photoRequestRef.current = null;
        setIsLoadingPhoto(false);
      }
    }
  }, [hotelId, eventId]);

  // Sync dialog visibility
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && event) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      if (dialog.open) {
        dialog.close();
      }
    }
  }, [isOpen, event]);

  // Auto-load photo as soon as the modal opens for an event
  useEffect(() => {
    if (!isOpen || !eventId) return;
    queueMicrotask(() => {
      void handleLoadPhoto();
    });

    return () => {
      photoRequestRef.current?.abort();
      photoRequestRef.current = null;
      if (photoUrlRef.current) {
        URL.revokeObjectURL(photoUrlRef.current);
        photoUrlRef.current = null;
      }
    };
  }, [isOpen, eventId, handleLoadPhoto]);

  if (!isOpen || !event) return null;

  const handleClose = () => {
    photoRequestRef.current?.abort();
    photoRequestRef.current = null;
    onClose();
  };

  const formattedTime = formatFullDateTime(event.occurredAt, timeZone);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      className="m-auto w-[calc(100%_-_1.5rem)] max-w-4xl overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/60"
    >
      <div className="flex max-h-[92vh] flex-col">
        {/* Modal Header */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h3 id={titleId} className="text-lg font-bold text-slate-900 text-balance whitespace-nowrap">
              Chi tiết sự kiện lượt vào/ra
            </h3>
            {event.occupancyAtEvent === "NOT_CHECKED_IN" && (
              <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-800 whitespace-nowrap">
                <VsIcon name="warning" className="text-xs" />
                <span>Chưa check-in</span>
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Đóng cửa sổ"
            onClick={handleClose}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 transition cursor-pointer"
          >
            <VsIcon name="close" className="text-xl" />
          </button>
        </header>

        {/* Modal Body */}
        <div className="space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Metadata Grid */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3">
            <div className="min-w-0">
              <span className="block whitespace-nowrap text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Thời gian
              </span>
              <p className="mt-0.5 whitespace-nowrap font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {formattedTime}
              </p>
            </div>

            <div className="min-w-0">
              <span className="block whitespace-nowrap text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Camera ghi nhận
              </span>
              <p
                title={event.cameraName}
                className="mt-0.5 truncate whitespace-nowrap text-sm font-semibold text-slate-900"
              >
                {event.cameraName}
              </p>
            </div>

            <div className="min-w-0">
              <span className="block whitespace-nowrap text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Vị trí / Phòng
              </span>
              <p className="mt-0.5 truncate whitespace-nowrap text-sm font-semibold text-slate-900">
                {event.roomNumber ? `Phòng ${event.roomNumber}` : "Khu vực chung"}
              </p>
            </div>
          </div>

          {/* Photo Section */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900 text-balance">
                Ảnh chụp xác thực lượt đếm
              </h4>
              <p className="text-xs text-slate-500 text-pretty">
                Ảnh được lưu cục bộ trên máy Trạm lễ tân Windows và không lưu trên máy chủ VietSage.
              </p>
            </div>

            {/* Photo Viewing Area */}
            <div className="mt-4 flex min-h-[220px] flex-col items-center justify-center">
              {(isLoadingPhoto || (!photoError && !photoUrl)) && (
                <div role="status" className="flex flex-col items-center gap-2.5 py-8 text-center text-slate-600">
                  <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-[#003B2A]" />
                  <p className="text-sm font-medium">Đang xác thực vé và tải ảnh từ trạm lễ tân…</p>
                </div>
              )}

              {!isLoadingPhoto && photoError && (
                <div role="alert" className="flex flex-col items-center gap-3 py-6 px-4 text-center max-w-md">
                  <div className="flex size-11 items-center justify-center rounded-full bg-rose-50 text-rose-700">
                    <VsIcon
                      name={photoError.status === "STATION_UNREACHABLE" ? "wifi_off" : "error"}
                      className="text-2xl"
                    />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-rose-900 text-balance">
                      {photoError.status === "STATION_UNREACHABLE"
                        ? "Không thể kết nối đến Trạm lễ tân"
                        : photoError.status === "NOT_FOUND"
                          ? "Không tìm thấy ảnh sự kiện"
                          : photoError.status === "DENIED"
                            ? "Từ chối quyền truy cập ảnh"
                            : "Không tải được ảnh"}
                    </p>
                    <p className="text-xs text-slate-600 text-pretty">{photoError.message}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadPhoto}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 shadow-2xs hover:bg-slate-50 transition cursor-pointer"
                  >
                    <VsIcon name="refresh" className="h-3.5 w-3.5" />
                    <span>Thử lại</span>
                  </button>
                </div>
              )}

              {!isLoadingPhoto && photoUrl && (
                <div className="flex flex-col items-center w-full space-y-3">
                  <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900/5 max-h-[58vh] flex items-center justify-center w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photoUrl}
                      alt={`Ảnh chụp camera sự kiện ${event.eventId}`}
                      className="max-h-[55vh] max-w-full rounded-lg object-contain shadow-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between w-full text-xs text-slate-500 px-1">
                    <span className="font-mono tabular-nums">{formattedTime}</span>
                    <button
                      type="button"
                      onClick={handleLoadPhoto}
                      className="inline-flex items-center gap-1 font-semibold text-[#003B2A] hover:underline cursor-pointer"
                    >
                      <VsIcon name="refresh" className="h-3.5 w-3.5" />
                      <span>Tải lại ảnh</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <footer className="flex items-center justify-end border-t border-slate-200 px-5 py-3 sm:px-6">
          <button
            type="button"
            onClick={handleClose}
            className="min-h-10 rounded-xl border border-slate-200 bg-slate-100 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-200 transition cursor-pointer whitespace-nowrap"
          >
            Đóng
          </button>
        </footer>
      </div>
    </dialog>
  );
}
