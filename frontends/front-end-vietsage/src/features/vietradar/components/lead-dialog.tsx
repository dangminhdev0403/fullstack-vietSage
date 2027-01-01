"use client";

import { useEffect, useRef } from "react";
import { ExternalLink, MapPin, Phone, X } from "lucide-react";

import { HttpError } from "@/core/http/http-error";
import {
  businessStatusStyle,
  formatBusinessStatus,
  formatScanDate,
} from "../i18n/vi";
import type { RadarLead } from "../types/radar-contract";

export const fieldStyle =
  "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-base font-normal text-on-surface focus-visible:outline-2 focus-visible:outline-primary";

const closeButtonStyle =
  "inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-5 py-2 text-base font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary";

const linkStyle =
  "inline-flex min-h-11 items-center gap-2 whitespace-nowrap font-semibold text-primary underline underline-offset-4 hover:text-secondary focus-visible:outline-2";

export function radarError(error: unknown) {
  if (error instanceof HttpError) {
    if (error.status === 403)
      return "Bạn không có quyền xem dữ liệu VietRadar.";
    if (error.status === 404)
      return "Không tìm thấy khách sạn này. Vui lòng làm mới danh sách.";
    if (error.status === 400)
      return "Bộ lọc chưa hợp lệ. Vui lòng kiểm tra và thử lại.";
    if (error.status === 401) return "Phiên đăng nhập đã hết hạn.";
  }
  return "Không thể kết nối với VietRadar. Vui lòng thử lại.";
}

function SourceLink({ url, label }: { url: string | null; label: string }) {
  if (!url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) return null;
  return (
    <a
      className={linkStyle}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label}
      <ExternalLink aria-hidden className="size-4" />
    </a>
  );
}

type LeadDialogProps = {
  lead: RadarLead;
  onClose: () => void;
};

export function LeadDialog({ lead, onClose }: LeadDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  const statusLabel = formatBusinessStatus(lead.businessStatus);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="lead-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-surface-container-lowest p-5 text-base text-on-surface shadow-2xl backdrop:bg-slate-900/60 sm:p-8"
    >
      <header className="mb-6 flex items-start justify-between gap-4 border-b border-outline-variant pb-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-semibold text-secondary">
              {lead.market}
            </span>
            <span
              className={`inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold ${businessStatusStyle(lead.businessStatus)}`}
            >
              {statusLabel}
            </span>
          </div>
          <h2
            id="lead-title"
            className="break-words text-balance text-2xl font-bold text-primary"
          >
            {lead.hotelName}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng chi tiết"
          className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <X aria-hidden className="size-5" />
        </button>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <div>
            <p className="text-sm font-semibold text-on-surface-variant">
              Địa chỉ
            </p>
            <p className="mt-1 flex items-start gap-2 break-words text-pretty">
              <MapPin
                className="mt-1 size-4 shrink-0 text-secondary"
                aria-hidden
              />
              <span>{lead.address || "Chưa có địa chỉ"}</span>
            </p>
          </div>

          <div>
            <p className="text-sm font-semibold text-on-surface-variant">
              Liên hệ trực tiếp
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-2">
              {lead.phone ? (
                <a
                  className={linkStyle}
                  href={`tel:${lead.phone.replace(/[^+0-9]/g, "")}`}
                >
                  <Phone className="size-4" aria-hidden />
                  {lead.phone}
                </a>
              ) : (
                <span className="text-on-surface-variant">
                  Chưa có số điện thoại
                </span>
              )}
              <SourceLink url={lead.website} label="Mở trang web" />
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-4 rounded-xl border border-outline-variant/60 bg-surface-container-low/40 p-4">
          <div>
            <p className="text-sm font-semibold text-on-surface-variant">
              Quy mô phòng
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-semibold text-on-surface">
                {lead.roomCount == null
                  ? "Chưa rõ số phòng"
                  : `${lead.roomCount} phòng`}
              </span>
              <SourceLink
                url={lead.roomCountSourceUrl}
                label="Nguồn đối chiếu"
              />
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold text-on-surface-variant">
              Ngày ghi nhận dữ liệu
            </p>
            <p className="mt-1 font-medium text-on-surface">
              {formatScanDate(lead.firstSeen)}
            </p>
          </div>
        </div>
      </div>

      <footer className="mt-6 flex justify-end border-t border-outline-variant pt-4">
        <button type="button" onClick={onClose} className={closeButtonStyle}>
          Đóng
        </button>
      </footer>
    </dialog>
  );
}
