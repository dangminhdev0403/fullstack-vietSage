"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { ExternalLink, Phone, X } from "lucide-react";

import { HttpError } from "@/core/http/http-error";
import {
  parseHotelDatetimeToIso,
  toVietnamDatetimeLocal,
} from "@/libs/vietnam-temporal";
import { assignee, followUpTime, statusLabels } from "../i18n/vi";
import { radarCommand } from "../schemas/radar-command";
import type { RadarCommand, RadarLead } from "../types/radar-contract";

export const fieldStyle =
  "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-base font-normal text-on-surface focus-visible:outline-2 focus-visible:outline-primary";
const submitStyle =
  "min-h-11 rounded-lg bg-primary px-5 py-2 text-base font-bold text-on-primary hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60";
const linkStyle =
  "inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline underline-offset-4 hover:text-secondary focus-visible:outline-2";

export function radarError(error: unknown) {
  if (error instanceof HttpError) {
    if (error.status === 409)
      return "Khách sạn này đã có người phụ trách. Hãy mở lại danh sách để xem thông tin mới.";
    if (error.status === 403)
      return "Bạn không có quyền thực hiện thao tác này.";
    if (error.status === 404)
      return "Không tìm thấy khách sạn này. Vui lòng làm mới danh sách.";
    if (error.status === 400)
      return "Thông tin chưa hợp lệ. Vui lòng kiểm tra và thử lại.";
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
  canManage: boolean;
  busy: boolean;
  error: string | null;
  saved: boolean;
  onSubmit: (body: RadarCommand) => void;
  onClose: () => void;
};

export function LeadDialog({
  lead,
  canManage,
  busy,
  error,
  saved,
  onSubmit,
  onClose,
}: LeadDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [validationError, setValidationError] = useState("");
  const [dirty, setDirty] = useState(false);
  const canClaim = canManage && lead.status === "NEW" && !lead.assigneeId;
  const canEdit = canManage && lead.ownedByMe;
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canEdit) return;
    const data = new FormData(event.currentTarget);
    const localTime = String(data.get("followUp") ?? "");
    const nextFollowUpAt = parseHotelDatetimeToIso(localTime);
    const command = radarCommand.safeParse({
      action: "update",
      status: data.get("status"),
      notes: String(data.get("notes") ?? "").trim() || null,
      nextFollowUpAt,
    });
    if (!command.success || (localTime && !nextFollowUpAt)) {
      setValidationError("Kiểm tra lại trạng thái, ghi chú và ngày hẹn.");
      return;
    }
    setDirty(false);
    onSubmit(command.data);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="lead-title"
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto overscroll-contain rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 text-base text-on-surface shadow-2xl backdrop:bg-slate-900/60 sm:p-8"
    >
      <header className="mb-5 flex items-start justify-between gap-4 border-b border-outline-variant pb-4">
        <div className="min-w-0">
          <p className="font-semibold text-secondary">{lead.market}</p>
          <h2
            id="lead-title"
            className="break-words text-2xl font-bold text-primary"
          >
            {lead.hotelName}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Đóng chi tiết"
          className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-surface-container focus-visible:outline-2 disabled:opacity-50"
        >
          <X aria-hidden />
        </button>
      </header>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="min-w-0 space-y-3 break-words">
          <p>{lead.address || "Chưa có địa chỉ"}</p>
          <div className="flex flex-wrap items-center gap-x-5">
            {lead.phone ? (
              <a
                className={linkStyle}
                href={`tel:${lead.phone.replace(/[^+0-9]/g, "")}`}
              >
                <Phone className="size-4" aria-hidden />
                {lead.phone}
              </a>
            ) : (
              <span>Chưa có số điện thoại</span>
            )}
            <SourceLink url={lead.website} label="Trang web" />
          </div>
          <div className="flex flex-wrap items-center gap-x-5">
            <span>
              {lead.roomCount == null
                ? "Chưa rõ số phòng"
                : `${lead.roomCount} phòng`}
            </span>
            <SourceLink url={lead.roomCountSourceUrl} label="Nguồn số phòng" />
          </div>
          <p className="text-on-surface-variant">
            Ghi nhận lần đầu ngày{" "}
            {lead.firstSeen.split("-").reverse().join("/")}
          </p>
          <p>
            Phụ trách <strong>{assignee(lead)}</strong>
          </p>
        </div>
        {canEdit ? (
          <form
            onSubmit={save}
            onChange={() => {
              setDirty(true);
              setValidationError("");
            }}
          >
            <fieldset disabled={busy} className="grid min-w-0 gap-4">
              <label className="font-semibold">
                Trạng thái
                <select
                  name="status"
                  className={fieldStyle}
                  defaultValue={lead.status}
                  required
                >
                  {Object.entries(statusLabels)
                    .filter(([key]) => key !== "NEW")
                    .map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                </select>
              </label>
              <label className="min-w-0 font-semibold">
                Liên hệ tiếp (giờ Việt Nam)
                <input
                  type="datetime-local"
                  name="followUp"
                  className={fieldStyle}
                  defaultValue={toVietnamDatetimeLocal(lead.nextFollowUpAt)}
                />
              </label>
              <label className="font-semibold">
                Ghi chú
                <textarea
                  name="notes"
                  className={fieldStyle}
                  rows={4}
                  maxLength={2000}
                  defaultValue={lead.notes ?? ""}
                />
              </label>
              <button
                type="submit"
                className={submitStyle}
                disabled={!dirty && !error}
              >
                {busy ? "Đang lưu…" : "Lưu thay đổi"}
              </button>
            </fieldset>
          </form>
        ) : (
          <div className="min-w-0 space-y-4">
            <p className="font-bold text-primary">
              {statusLabels[lead.status]}
            </p>
            {canClaim ? (
              <button
                className={submitStyle}
                disabled={busy}
                onClick={() => onSubmit({ action: "claim" })}
              >
                {busy ? "Đang nhận…" : "Nhận phụ trách"}
              </button>
            ) : (
              <>
                <p>
                  Liên hệ tiếp (giờ Việt Nam){" "}
                  <strong>{followUpTime(lead.nextFollowUpAt)}</strong>
                </p>
                <p className="whitespace-pre-wrap break-words">
                  {lead.notes || "Chưa có ghi chú"}
                </p>
              </>
            )}
          </div>
        )}
      </div>
      {(validationError || error) && (
        <p role="alert" className="mt-4 font-medium text-error">
          {validationError || error}
        </p>
      )}
      {saved && !dirty && (
        <p role="status" className="mt-4 font-medium text-success">
          Đã cập nhật khách sạn.
        </p>
      )}
    </dialog>
  );
}
