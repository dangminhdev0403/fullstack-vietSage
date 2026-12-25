"use client";

import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { VsIcon } from "@/app/(vietsage)/_components/vs-icon";
import { showConfirmDialog, showErrorAlert, showSuccessAlert, showWarningAlert } from "@/libs/swal";
import { kbttResource } from "../resources/kbtt-resource";
import { KbttAutoSubmitSection } from "./kbtt-auto-submit-section";
import { KbttScheduleInfo } from "./kbtt-schedule-info";
import { InHouseBcaControls } from "./in-house-bca-status";
import { getReconciliationRowStatusBadge } from "./in-house-declaration-cells";
import { DeclarationModal } from "./kbtt-declarations-page";
import { KbttExcelExportModal } from "./kbtt-excel-export-modal";
import {
  canRetryReconciledGuest, getKbttSubmissionIssue, getVietnamCalendarDate, sanitizeErrorMessage,
  type KbttDeclarationListItem, type KbttReconciliationRow,
} from "../types/kbtt-contract";

const buttonClass = "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-2xs transition-all hover:bg-slate-50 hover:border-slate-300 focus:outline-none disabled:opacity-50 whitespace-nowrap";
const states = {
  MATCHED: { label: "Đã có BCA", className: "text-emerald-800" },
  NOT_FOUND: { label: "Chưa có BCA", className: "text-slate-700" },
} as const;
export type MergedReconciliationRow = KbttReconciliationRow & {
  duplicateRooms?: string[];
  duplicateCount?: number;
};

function getReconciliationDuplicateGroupKey(row: KbttReconciliationRow): string | null {
  const identity = row.identityNumber?.trim().toUpperCase();
  const arrivalDay = getVietnamCalendarDate(row.checkedInAt);
  if (!row.kind || !identity || !arrivalDay) return null;
  return `${row.kind}|${identity}|${arrivalDay}`;
}

function getRepresentativeRank(row: KbttReconciliationRow): number {
  if (row.status === "MATCHED") return 5;
  if (row.declarationStatus === "SUBMITTED") return 4;
  if (canRetryReconciledGuest(row)) return 3;
  if (row.status === "NOT_FOUND") return 2;
  if (row.declarationStatus === "UNKNOWN") return 1;
  return 0;
}

export function mergeDuplicateReconciliationRows(
  rawRows: KbttReconciliationRow[],
): MergedReconciliationRow[] {
  const groups = new Map<string, KbttReconciliationRow[]>();
  const bcaOnlyByKey = new Map<string, KbttReconciliationRow[]>();
  for (const row of rawRows) {
    const groupKey = getReconciliationDuplicateGroupKey(row);
    if (!groupKey) continue;
    if (row.source === "BCA_ONLY") {
      const list = bcaOnlyByKey.get(groupKey) ?? [];
      list.push(row);
      bcaOnlyByKey.set(groupKey, list);
      continue;
    }
    if (row.declarationStatus === "CANCELLED" && row.status !== "MATCHED") continue;
    const list = groups.get(groupKey) ?? [];
    list.push(row);
    groups.set(groupKey, list);
  }

  const absorbedBcaIds = new Set<string>();
  const mergedByKey = new Map<string, MergedReconciliationRow>();
  groups.forEach((group, groupKey) => {
    if (group.length < 2) return;
    let rep = group[0];
    let bestRank = getRepresentativeRank(rep);
    for (let i = 1; i < group.length; i++) {
      const candidateRank = getRepresentativeRank(group[i]);
      if (candidateRank > bestRank) {
        rep = group[i];
        bestRank = candidateRank;
      }
    }
    const otherRooms = Array.from(
      new Set(
        group
          .filter((item) => item.id !== rep.id)
          .map((item) => item.roomNumber?.trim() || "")
          .filter((roomNumber) => Boolean(roomNumber) && roomNumber !== (rep.roomNumber?.trim() || "")),
      ),
    ).sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));

    let mergedRep: MergedReconciliationRow = {
      ...rep,
      duplicateRooms: otherRooms,
      duplicateCount: group.length - 1,
    };
    const matchingBca = bcaOnlyByKey.get(groupKey) ?? [];
    if (matchingBca.length === 1 && matchingBca[0].status === "MATCHED") {
      absorbedBcaIds.add(matchingBca[0].id);
      mergedRep = {
        ...mergedRep,
        status: "MATCHED",
        bcaRecordId: mergedRep.bcaRecordId ?? matchingBca[0].bcaRecordId,
        canRetry: false,
        reason: null,
      };
    }
    mergedByKey.set(groupKey, mergedRep);
  });

  const emittedGroups = new Set<string>();
  const displayRows: MergedReconciliationRow[] = [];
  for (const row of rawRows) {
    if (row.source === "BCA_ONLY") {
      if (!absorbedBcaIds.has(row.id)) displayRows.push(row);
      continue;
    }
    if (row.declarationStatus === "CANCELLED" && row.status !== "MATCHED") {
      displayRows.push(row);
      continue;
    }
    const groupKey = getReconciliationDuplicateGroupKey(row);
    const merged = groupKey ? mergedByKey.get(groupKey) : undefined;
    if (groupKey && merged) {
      if (!emittedGroups.has(groupKey)) {
        emittedGroups.add(groupKey);
        displayRows.push(merged);
      }
      continue;
    }
    displayRows.push(row);
  }
  return displayRows;
}

const guestColumns: ColumnDef<MergedReconciliationRow>[] = [{ accessorKey: "id" }];
const emptyRows: KbttReconciliationRow[] = [];

type SortField = "fullName" | "checkedInAt" | "plannedCheckOutAt" | "bcaStatus";
type SortDirection = "asc" | "desc";

function SortHeader({
  label,
  field,
  sortField,
  sortDirection,
  onSort,
  align = "left",
}: {
  label: string;
  field: SortField;
  sortField: SortField | null;
  sortDirection: SortDirection;
  onSort: (field: SortField) => void;
  align?: "left" | "center" | "right";
}) {
  const isSorted = sortField === field;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`group/sort inline-flex items-center gap-1.5 py-1 px-1.5 -mx-1.5 rounded-lg text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700 transition-colors hover:bg-slate-200/60 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#003B2A]/40 ${
        isSorted ? "text-[#003B2A] font-extrabold" : ""
      } ${align === "center" ? "mx-auto justify-center" : align === "right" ? "ml-auto" : ""}`}
      title={`Sắp xếp theo ${label.toLowerCase()} ${
        !isSorted
          ? "(Nhấn để sắp xếp tăng dần)"
          : sortDirection === "asc"
            ? "(Đang tăng dần, nhấn để giảm dần)"
            : "(Đang giảm dần, nhấn để hủy sắp xếp)"
      }`}
    >
      <span className="whitespace-nowrap">{label}</span>
      <span className="inline-flex items-center justify-center shrink-0">
        {!isSorted ? (
          <VsIcon name="unfold_more" className="h-3.5 w-3.5 text-slate-400 group-hover/sort:text-slate-700 transition-colors" />
        ) : sortDirection === "asc" ? (
          <VsIcon name="arrow_upward" className="h-3.5 w-3.5 text-[#003B2A] transition-colors" />
        ) : (
          <VsIcon name="arrow_downward" className="h-3.5 w-3.5 text-[#003B2A] transition-colors" />
        )}
      </span>
    </button>
  );
}

function date(value: string | null) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" }).format(parsed);
}

function dateTime(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric", hour12: false }).format(parsed);
}

function LocalGuestDetail({ hotelId, row, canManage, sendBlockedReason, verifyBeforeSubmit, onClose, onUpdated }: {
  hotelId: string; row: KbttReconciliationRow; canManage: boolean; sendBlockedReason: string | null; verifyBeforeSubmit: () => Promise<void>; onClose: () => void; onUpdated: () => void;
}) {
  const resource = useMemo(() => kbttResource.bind({ hotelId }), [hotelId]);
  const detail = useQuery({ ...resource.queries.declarationDetail.options({ occupantId: row.occupantId! }), retry: false });
  if (!detail.data || detail.isError) return (
    <div role={detail.isError ? "alert" : "status"} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-4 text-xs font-medium">
      <span>{detail.isError ? "Không tải được hồ sơ khách." : "Đang tải hồ sơ…"}</span>
      {detail.isError ? <button type="button" className={buttonClass} onClick={() => void detail.refetch()}>Thử lại</button> : null}
      <button type="button" className={buttonClass} onClick={onClose}>Đóng</button>
    </div>
  );
  const { occupant, declaration, derivedStatus } = detail.data;
  const summary: KbttDeclarationListItem = {
    ...occupant, occupantId: occupant.id, roomId: row.roomId, roomNumber: row.roomNumber,
    documentType: row.documentType, derivedStatus, stayStatus: "", reservationCode: null,
    checkedInAt: row.checkedInAt, plannedCheckInAt: row.checkedInAt ?? "", plannedCheckOutAt: row.plannedCheckOutAt ?? "",
    declaration,
  };
  return <DeclarationModal hotelId={hotelId} occupantId={occupant.id} occupantSummary={summary}
    canManage={canManage && row.status !== "MATCHED"} connectionIssue={null} sendBlockedReason={sendBlockedReason} verifyBeforeSubmit={verifyBeforeSubmit}
    onClose={onClose} onUpdated={onUpdated} />;
}

function BcaGuestDetailModal({ row, onClose }: {
  row: KbttReconciliationRow; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const fields = [
    ["Giấy tờ", row.identityNumber], ["Quốc tịch", row.nationality],
    ["Phòng", row.roomNumber], ["Đoàn", row.groupCode],
    ["Nhận phòng", date(row.checkedInAt)],
    [row.checkedOutAt ? "Trả phòng" : "Dự kiến trả", date(row.checkedOutAt ?? row.plannedCheckOutAt)],
    ["BCA", row.status === "MATCHED" || row.status === "NOT_FOUND" ? states[row.status].label : null],
    ["Đối chiếu", row.reason], ["Lỗi gửi", row.providerMessage],
  ].filter(([, value]) => Boolean(value));
  return (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/40">
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5">
        <div className="min-w-0">
          <h2 id={titleId} className="break-words text-xl font-bold">{row.fullName}</h2>
          {row.source === "BCA_ONLY" ? <p className="mt-1 text-xs text-slate-500">Chỉ có trên BCA · {row.checkedOutAt ? "Đã trả phòng" : "Đang ở"}</p> : null}
        </div>
        <button autoFocus type="button" className={buttonClass} onClick={onClose}>
          <VsIcon name="close" className="h-4 w-4" />
          <span>Đóng</span>
        </button>
      </div>
      <dl className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
        {fields.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-1 break-words text-sm font-semibold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
    </dialog>
  );
}

export function getReconciliationConnectionPollInterval(
  data:
    | {
        configured?: boolean;
        status?: string;
        lastErrorCode?: string | null;
        cooldownUntil?: string | null;
      }
    | null
    | undefined,
  nowMs: number = Date.now(),
): number | false {
  if (!data?.configured || data.status !== "DISCONNECTED") return false;
  if (data.lastErrorCode === "KBTT_RETRY_PENDING") return 10_000;
  if (data.lastErrorCode === "KBTT_TEMP_DISCONNECTED") {
    if (data.cooldownUntil) {
      const targetMs = Date.parse(data.cooldownUntil);
      if (Number.isFinite(targetMs)) {
        const remainingMs = targetMs - nowMs;
        if (remainingMs > 0) {
          return Math.min(15_000, Math.max(5_000, remainingMs + 1_000));
        }
      }
    }
    return 15_000;
  }
  return false;
}

export function getReconciliationConnectionBannerText(
  data:
    | {
        configured?: boolean;
        status?: string;
        lastErrorCode?: string | null;
        lastErrorMessage?: string | null;
      }
    | null
    | undefined,
): {
  text: string;
  isTemporaryDisconnect: boolean;
  isLoginRequired: boolean;
} {
  if (
    data?.status === "DISCONNECTED" &&
    data.lastErrorCode === "KBTT_RETRY_PENDING"
  ) {
    return {
      text: "Đang thử kết nối lại sau 10 giây. Đang hiển thị danh sách khách VietSage.",
      isTemporaryDisconnect: true,
      isLoginRequired: false,
    };
  }
  if (
    data?.status === "DISCONNECTED" &&
    data.lastErrorCode === "KBTT_TEMP_DISCONNECTED"
  ) {
    return {
      text: "Tạm ngắt kết nối BCA — đang chờ kết nối lại. Đang hiển thị danh sách khách VietSage.",
      isTemporaryDisconnect: true,
      isLoginRequired: false,
    };
  }
  if (data?.lastErrorCode === "KBTT_FACILITY_CONFLICT") {
    return {
      text: `${
        data.lastErrorMessage?.trim() ||
        "Tài khoản cơ sở BCA này đang được liên kết với một khách sạn khác trên hệ thống."
      } Đang hiển thị danh sách khách VietSage.`,
      isTemporaryDisconnect: false,
      isLoginRequired: true,
    };
  }
  if (
    data?.status === "AUTH_FAILED" ||
    data?.lastErrorCode === "KBTT_AUTH_FAILED" ||
    (data?.status === "DISCONNECTED" &&
      data?.lastErrorCode === "KBTT_SESSION_ENDED")
  ) {
    return {
      text: "Cần đăng nhập lại BCA. Đang hiển thị danh sách khách VietSage.",
      isTemporaryDisconnect: false,
      isLoginRequired: true,
    };
  }
  return {
    text: "Chưa kết nối BCA. Đang hiển thị danh sách khách VietSage.",
    isTemporaryDisconnect: false,
    isLoginRequired: false,
  };
}

export function InHouseReconciliation({
  hotelId,
  canManage,
  canConfigureKbtt = false,
  initialQuery = "",
  canViewCameraTraffic = false,
  cameraTrafficPanel = null,
  initialTab,
}: {
  hotelId: string;
  canManage: boolean;
  canConfigureKbtt?: boolean;
  initialQuery?: string;
  canViewCameraTraffic?: boolean;
  cameraTrafficPanel?: ReactNode;
  initialTab?: "VIETNAMESE" | "FOREIGN" | "TRAFFIC";
}) {
  const resource = useMemo(() => kbttResource.bind({ hotelId }), [hotelId]);
  const queryClient = useQueryClient();
  const connection = useQuery({ ...resource.queries.connection.options(), enabled: Boolean(hotelId),
    refetchOnMount: "always", staleTime: 0, retry: false,
    refetchInterval: (query) => getReconciliationConnectionPollInterval(query.state.data) });
  const connected = connection.isSuccess && connection.data.status === "CONNECTED";
  const canRestoreSession = Boolean(connection.data?.configured && connection.data.status === "DISCONNECTED"
    && ["KBTT_TEMP_DISCONNECTED", "KBTT_RETRY_PENDING"].includes(connection.data.lastErrorCode ?? ""));
  const canPrepareSession = connected;
  const [syncHotel, setSyncHotel] = useState<string | null>(null);
  const [completedHotel, setCompletedHotel] = useState<string | null>(null);
  useEffect(() => {
    setSyncHotel(null);
    setCompletedHotel(null);
    if (!canPrepareSession) return;
    const timer = setTimeout(() => setSyncHotel(hotelId), 5_000);
    return () => clearTimeout(timer);
  }, [hotelId, canPrepareSession]);
  const query = useQuery({
    ...resource.queries.reconciliation.options(), enabled: canPrepareSession && Boolean(hotelId) && syncHotel === hotelId, retry: false,
    refetchInterval: (q) => {
      if (canRestoreSession || (connected && q.state.status === "error")) return 60_000;
      const hasInFlight = q.state.data?.items?.some(
        (item) => item.declarationStatus === "UNKNOWN" && !item.reason && !item.providerMessage,
      );
      return hasInFlight ? 3_000 : false;
    },
    refetchOnMount: "always", refetchOnWindowFocus: false, refetchOnReconnect: false, staleTime: 0, gcTime: 0,
  });
  const refetchConnection = connection.refetch;
  useEffect(() => {
    if (query.data && canRestoreSession && connection.dataUpdatedAt < query.dataUpdatedAt) void refetchConnection();
    if (query.data && connection.data?.status === "CONNECTED" && connection.dataUpdatedAt < query.dataUpdatedAt
      && Object.values(query.data.sources).some((source) => source.state === "NOT_CONNECTED")) void refetchConnection();
  }, [query.data, query.dataUpdatedAt, connection.data?.status, connection.dataUpdatedAt, refetchConnection, canRestoreSession]);
  useEffect(() => {
    if (syncHotel === hotelId && query.isFetchedAfterMount && !query.isFetching) setCompletedHotel(hotelId);
  }, [hotelId, syncHotel, query.isFetchedAfterMount, query.isFetching]);
  const localFallback = useQuery({
    ...resource.queries.reconciliationLocal.options(),
    enabled: Boolean(hotelId) && (!connected || query.isError),
    retry: false, refetchOnWindowFocus: false,
  });
  const autoSubmitState = useQuery({
    ...resource.queries.autoSubmitEnabled.options(undefined),
    enabled: Boolean(hotelId),
    retry: false,
    refetchOnWindowFocus: "always",
  });
  const isAutoSubmitOff = autoSubmitState.isSuccess && !autoSubmitState.data.autoSubmitEnabled;
  const refresh = useMutation(resource.mutations.refreshReconciliation.options());
  const submit = useMutation(resource.mutations.submit.options());
  const clearDeclarationMutation = useMutation(resource.mutations.clearDeclaration.options());
  const [selectedOccupantIds, setSelectedOccupantIds] = useState<string[]>([]);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const [kind, setKind] = useState<"VIETNAMESE" | "FOREIGN">(
    initialTab === "FOREIGN" ? "FOREIGN" : "VIETNAMESE",
  );
  const [showTraffic, setShowTraffic] = useState(
    Boolean(canViewCameraTraffic && cameraTrafficPanel && initialTab === "TRAFFIC"),
  );
  const isTrafficTab = Boolean(canViewCameraTraffic && cameraTrafficPanel && showTraffic);
  const [search, setSearch] = useState(initialQuery);
  const [isExcelExportOpen, setIsExcelExportOpen] = useState(false);
  const [bcaStatus, setBcaStatus] = useState("ALL");
  const [room, setRoom] = useState("");
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<KbttReconciliationRow | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const sending = useRef(false);
  const trigger = useRef<HTMLElement | null>(null);
  const data = !connected ? localFallback.data : completedHotel === hotelId ? (query.isError ? localFallback.data : query.data) : undefined;
  const pending = connected
    ? syncHotel !== hotelId || query.isFetching || (query.isError && localFallback.isLoading) || refresh.isPending
    : localFallback.isLoading;
  const rawRows = data?.items ?? emptyRows;
  const rows = useMemo(() => mergeDuplicateReconciliationRows(rawRows), [rawRows]);
  const rooms = useMemo(() => [...new Set(rawRows.map((row) => row.roomNumber).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, "vi", { numeric: true })), [rawRows]);
  const needle = search.trim().toLocaleLowerCase("vi");
  const globalFilter = useMemo(() => ({ kind, needle, bcaStatus, room }), [kind, needle, bcaStatus, room]);
  const table = useReactTable({
    data: rows,
    columns: guestColumns,
    getRowId: (row) => row.id,
    state: { globalFilter },
    // This view owns pagination via `page`; table resets must not schedule React updates.
    autoResetPageIndex: false,
    globalFilterFn: ({ original: row }) =>
      !(row.declarationStatus === "CANCELLED" && row.status !== "MATCHED")
      && (kind === "FOREIGN" ? row.kind === "FOREIGN" : row.kind !== "FOREIGN")
      && (!room || row.roomNumber === room || Boolean(row.duplicateRooms?.includes(room)))
      && (bcaStatus === "ALL" || (bcaStatus === "FAILED" ? row.declarationStatus === "FAILED" : bcaStatus === "UNCHECKED" ? row.status === null : row.status === bcaStatus))
      && (!needle || [row.fullName, row.roomNumber, ...(row.duplicateRooms ?? []), row.groupCode, row.identityNumber].some((value) => value?.toLocaleLowerCase("vi").includes(needle))),
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });
  const filtered = table.getFilteredRowModel().rows.map((row) => row.original);

  function toggleSort(field: SortField) {
    if (sortField !== field) {
      setSortField(field);
      setSortDirection("asc");
    } else if (sortDirection === "asc") {
      setSortDirection("desc");
    } else {
      setSortField(null);
      setSortDirection("asc");
    }
  }

  const sorted = useMemo(() => {
    if (!sortField) return filtered;
    const factor = sortDirection === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortField) {
        case "fullName":
          return factor * (a.fullName || "").localeCompare(b.fullName || "", "vi");
        case "checkedInAt": {
          const timeA = a.checkedInAt ? new Date(a.checkedInAt).getTime() : 0;
          const timeB = b.checkedInAt ? new Date(b.checkedInAt).getTime() : 0;
          return factor * ((Number.isNaN(timeA) ? 0 : timeA) - (Number.isNaN(timeB) ? 0 : timeB));
        }
        case "plannedCheckOutAt": {
          const timeA = a.plannedCheckOutAt ? new Date(a.plannedCheckOutAt).getTime() : 0;
          const timeB = b.plannedCheckOutAt ? new Date(b.plannedCheckOutAt).getTime() : 0;
          return factor * (timeA - timeB);
        }
        case "bcaStatus": {
          const rank = (row: KbttReconciliationRow) =>
            row.declarationStatus === "FAILED" ? 3 : row.status === "MATCHED" ? 2 : row.status === "NOT_FOUND" ? 1 : 0;
          return factor * (rank(a) - rank(b));
        }
        default:
          return 0;
      }
    });
  }, [filtered, sortField, sortDirection]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / 20));
  const currentPage = Math.min(page, totalPages);
  const visible = sorted.slice((currentPage - 1) * 20, currentPage * 20);
  const selectedCurrent = selected ? rows.find((row) => row.id === selected.id) : null;
  const ready = connected && query.isSuccess && !query.isError && !refresh.isError && !pending;
  const isRowSendable = useCallback(
    (row: KbttReconciliationRow): boolean => {
      if (!ready || !canManage || !row.occupantId || !canRetryReconciledGuest(row)) return false;
      const sourceState = row.kind ? query.data?.sources?.[row.kind]?.state : undefined;
      return sourceState !== "NEEDS_LOGIN" && sourceState !== "NOT_CONNECTED";
    },
    [ready, canManage, query.data?.sources],
  );

  const getRowSendBlockedReason = (row: KbttReconciliationRow | null | undefined): string | null => {
    if (!ready) return "Cần kết nối BCA trước khi gửi.";
    if (!row) return "Đang tải hoặc chưa tìm thấy hồ sơ đối soát.";
    if (isRowSendable(row)) return null;
    const sourceState = row.kind ? query.data?.sources?.[row.kind]?.state : undefined;
    if (sourceState === "NEEDS_LOGIN" || sourceState === "NOT_CONNECTED") {
      return "Phiên đăng nhập BCA đã hết hạn hoặc chưa kết nối — vui lòng kết nối lại.";
    }
    if (row.status === "MATCHED" || row.declarationStatus === "SUBMITTED") {
      return "Khách đã có trên BCA.";
    }
    if (row.status === "REVIEW") {
      return row.reason ?? "Hồ sơ cần kiểm tra đối soát thủ công trên BCA.";
    }
    if (row.reason === "OUT_OF_DATE_WINDOW") {
      return "Ngoài khung ngày chấp nhận [hôm qua, hôm nay] của BCA.";
    }
    if (row.status === null) {
      return "Chưa đối soát được dữ liệu với cổng BCA — vui lòng bấm Làm mới đối soát.";
    }
    return "Chưa đủ điều kiện gửi: kiểm tra trạng thái hồ sơ hoặc kết nối BCA.";
  };

  const sendableFilteredRows = useMemo(
    () =>
      canManage && ready
        ? sorted.filter((row): row is KbttReconciliationRow & { occupantId: string } =>
            isRowSendable(row),
          )
        : [],
    [canManage, ready, sorted, isRowSendable],
  );
  const sendableVisibleRows = useMemo(
    () =>
      canManage && ready
        ? visible.filter((row): row is KbttReconciliationRow & { occupantId: string } =>
            isRowSendable(row),
          )
        : [],
    [canManage, ready, visible, isRowSendable],
  );
  const sendableIdSet = useMemo(
    () => new Set(sendableFilteredRows.map((row) => row.occupantId)),
    [sendableFilteredRows],
  );
  const effectiveSelectedIds = useMemo(
    () => selectedOccupantIds.filter((id) => sendableIdSet.has(id)),
    [selectedOccupantIds, sendableIdSet],
  );
  const effectiveSelectedSet = useMemo(
    () => new Set(effectiveSelectedIds),
    [effectiveSelectedIds],
  );
  const allVisibleSelected =
    sendableVisibleRows.length > 0 &&
    sendableVisibleRows.every((row) => effectiveSelectedSet.has(row.occupantId));
  const someVisibleSelected =
    sendableVisibleRows.some((row) => effectiveSelectedSet.has(row.occupantId)) &&
    !allVisibleSelected;
  const allFilteredSelected =
    sendableFilteredRows.length > 0 &&
    effectiveSelectedIds.length === sendableFilteredRows.length;

  function toggleRowSelection(occupantId: string) {
    setSelectedOccupantIds((prev) =>
      prev.includes(occupantId) ? prev.filter((id) => id !== occupantId) : [...prev, occupantId],
    );
  }

  function toggleSelectVisible() {
    if (sendableVisibleRows.length === 0) return;
    if (allVisibleSelected) {
      const visibleIds = new Set(sendableVisibleRows.map((row) => row.occupantId));
      setSelectedOccupantIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      setSelectedOccupantIds((prev) => {
        const next = new Set(prev);
        for (const row of sendableVisibleRows) next.add(row.occupantId);
        return [...next];
      });
    }
  }

  function toggleSelectAllFiltered() {
    if (allFilteredSelected) {
      setSelectedOccupantIds([]);
    } else {
      setSelectedOccupantIds(sendableFilteredRows.map((row) => row.occupantId));
    }
  }

  async function submitSelectedBatch() {
    if (!canManage || !ready || sending.current || batchProgress) return;
    const targets = sendableFilteredRows.filter((row) => effectiveSelectedSet.has(row.occupantId));
    if (targets.length === 0) return;

    const confirmed = await showConfirmDialog({
      icon: "question",
      title: `Gửi BCA cho ${targets.length} khách đã chọn?`,
      text: `Hệ thống sẽ gửi hồ sơ khai báo lưu trú của ${targets.length} khách đã tích chọn lên Cổng dịch vụ công Bộ Công an.`,
      confirmText: `Gửi BCA (${targets.length})`,
      cancelText: "Hủy bỏ",
      reverseButtons: false,
    });
    if (!confirmed.isConfirmed) return;

    sending.current = true;
    setIssue(null);
    setBatchProgress({ current: 0, total: targets.length });
    const succeededIds: string[] = [];
    const failures: string[] = [];
    try {
      for (let idx = 0; idx < targets.length; idx++) {
        const target = targets[idx];
        setBatchProgress({ current: idx + 1, total: targets.length });
        try {
          const result = await submit.mutateAsync({ occupantId: target.occupantId });
          const submitIssue = getKbttSubmissionIssue(result);
          if (submitIssue) {
            failures.push(`Phòng ${target.roomNumber ?? "—"} · ${target.fullName}: ${submitIssue}`);
          } else {
            succeededIds.push(target.occupantId);
          }
        } catch (error) {
          failures.push(
            `Phòng ${target.roomNumber ?? "—"} · ${target.fullName}: ${sanitizeErrorMessage(
              error instanceof Error ? error.message : null,
            )}`,
          );
        }
      }
      if (succeededIds.length > 0) {
        const doneSet = new Set(succeededIds);
        setSelectedOccupantIds((prev) => prev.filter((id) => !doneSet.has(id)));
      }
      await refreshBoth();
      if (failures.length === 0) {
        await showSuccessAlert(
          "Đã gửi BCA",
          `Đã gửi ${succeededIds.length}/${targets.length} hồ sơ khách đã chọn lên BCA. Hệ thống sẽ tự động đồng bộ trạng thái.`,
        );
      } else if (succeededIds.length > 0) {
        setIssue(failures.join(" | "));
        await showWarningAlert(
          `Đã gửi ${succeededIds.length}/${targets.length} hồ sơ`,
          `Thành công: ${succeededIds.length} khách. Lỗi ${failures.length} khách: ${failures.slice(0, 3).join("; ")}${failures.length > 3 ? "…" : ""}`,
          { timer: false },
        );
      } else {
        setIssue(failures.join(" | "));
        await showErrorAlert(
          "Không gửi được hồ sơ BCA",
          failures.slice(0, 3).join("; ") + (failures.length > 3 ? "…" : ""),
        );
      }
    } finally {
      sending.current = false;
      setBatchProgress(null);
    }
  }

  async function refreshBoth() {
    if (pending) return;
    setIssue(null);
    if (!connected) {
      await Promise.all([connection.refetch(), localFallback.refetch()]);
      return;
    }
    try {
      const result = await refresh.mutateAsync();
      resource.queries.reconciliation.set(queryClient, undefined, result);
    } catch (error) { setIssue(sanitizeErrorMessage(error instanceof Error ? error.message : null)); }
  }
  async function retry(row: KbttReconciliationRow) {
    if (!canManage || !ready || sending.current || !canRetryReconciledGuest(row)) return;
    sending.current = true; setIssue(null);
    try {
      const result = await submit.mutateAsync({ occupantId: row.occupantId! });
      setIssue(getKbttSubmissionIssue(result));
    } catch (error) { setIssue(sanitizeErrorMessage(error instanceof Error ? error.message : null)); }
    finally { sending.current = false; }
  }

  async function handleClearDeclaration(row: KbttReconciliationRow) {
    if (!canManage || !row.occupantId) return;
    const confirmed = await showConfirmDialog({
      icon: "question",
      title: "Xác nhận đã có trên BCA?",
      text: `Khách ${row.fullName} (Phòng ${row.roomNumber}) đã được khai báo lưu trú trên hệ thống BCA hoặc muốn xóa bản ghi lỗi này?`,
      confirmText: "Xác nhận đã gửi",
      cancelText: "Hủy",
      reverseButtons: false,
    });
    if (!confirmed.isConfirmed) return;

    try {
      await clearDeclarationMutation.mutateAsync({
        occupantId: row.occupantId,
        action: "MARK_SUBMITTED",
      });
      await showSuccessAlert(
        "Đã xóa bản ghi lỗi",
        `Hồ sơ của khách ${row.fullName} đã được đánh dấu "Đã có trên BCA".`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể cập nhật hồ sơ",
        error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      );
    }
  }

  async function handleDismissOverdue(row: KbttReconciliationRow) {
    if (!canManage || !row.occupantId) return;
    const confirmed = await showConfirmDialog({
      icon: "warning",
      title: "Xóa hồ sơ quá ngày lưu trú?",
      text: `Khách ${row.fullName.toLocaleUpperCase("vi")} (Phòng ${row.roomNumber ?? "—"}) đã quá khung ngày BCA cho phép (chỉ gửi được khách đến hôm qua hoặc hôm nay). Xóa khỏi danh sách chờ gửi để làm sạch bảng?`,
      confirmText: "Xóa khỏi danh sách",
      cancelText: "Hủy",
      reverseButtons: false,
    });
    if (!confirmed.isConfirmed) return;

    try {
      await clearDeclarationMutation.mutateAsync({
        occupantId: row.occupantId,
        action: "DISMISS",
      });
      await showSuccessAlert(
        "Đã xóa hồ sơ quá hạn",
        `Đã bỏ qua và dọn sạch hồ sơ của khách ${row.fullName.toLocaleUpperCase("vi")} khỏi danh sách chờ gửi BCA.`,
      );
    } catch (error) {
      await showErrorAlert(
        "Không thể xóa hồ sơ",
        error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      );
    }
  }
  function closeDetail() { setSelected(null); trigger.current?.focus(); }
  function openDetail(row: KbttReconciliationRow, element: HTMLElement) { trigger.current = element; setSelected(row); }

  const hasIssues = Boolean(
    !connected || localFallback.isError ||
    (data && ([ ["VIETNAMESE", "Khách Việt Nam"], ["FOREIGN", "Khách nước ngoài"] ] as const).some(([val]) => data.sources[val].state !== "COMPLETE")) ||
    query.isError ||
    issue
  );

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-3 sm:p-5 shadow-xs" aria-label="Khách đang lưu trú" aria-busy={!isTrafficTab && pending}>
      {/* Top Header & Actions Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 whitespace-nowrap">
            Danh sách khách đang lưu trú
          </h2>
          {data?.checkedAt ? (
            <p className="mt-2 inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm text-emerald-900">
              <VsIcon name="schedule" className="h-4 w-4 text-emerald-700" />
              <span className="font-medium">Đối soát gần nhất:</span>
              <span className="font-bold tabular-nums whitespace-nowrap">{dateTime(data.checkedAt)}</span>
            </p>
          ) : (
            <p className="mt-2 inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
              <VsIcon name="schedule" className="h-4 w-4 text-amber-700" />
              <span>Chưa hoàn tất đối soát cả hai nhóm khách BCA</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <InHouseBcaControls hotelId={hotelId} canManage={canConfigureKbtt} />
          <button
            type="button"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-800/25 bg-emerald-800 px-4 text-sm font-bold text-white shadow-2xs transition-all hover:bg-emerald-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#003B2A]/30 whitespace-nowrap"
            onClick={() => setIsExcelExportOpen(true)}
          >
            <svg
              className="h-4 w-4 text-emerald-100"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            <span>Xuất Excel BCA</span>
          </button>
          <button
            type="button"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-800/20 bg-emerald-50/90 px-4 text-sm font-bold text-emerald-900 shadow-2xs transition-all hover:bg-emerald-100 hover:border-emerald-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#003B2A]/30 disabled:opacity-50 whitespace-nowrap"
            disabled={pending}
            onClick={() => void refreshBoth()}
          >
            <VsIcon name="refresh" className={`h-4.5 w-4.5 text-emerald-800 ${pending ? "animate-spin" : ""}`} />
            <span>{pending ? connected ? "Đang đối soát…" : "Đang tải…" : "Làm mới"}</span>
          </button>
        </div>
      </div>

      <KbttScheduleInfo nextCatchUpAt={connection.data?.nextCatchUpAt ?? null} />

      {canConfigureKbtt ? <KbttAutoSubmitSection hotelId={hotelId} canManage={canConfigureKbtt} isConnected={connected} toolsOnly /> : null}

      {/* Sub-bar: Category Tabs & Search Bar with Active Filter Status */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="inline-flex flex-wrap gap-1 p-1.5 rounded-xl bg-slate-100/90 border border-slate-200/80"
          role="tablist"
          aria-label={canViewCameraTraffic ? "Nhóm khách và lượt ra vào" : "Nhóm khách"}
        >
          {([ ["VIETNAMESE", "Khách Việt Nam"], ["FOREIGN", "Khách nước ngoài"] ] as const).map(([value, label]) => {
            const isActive = !isTrafficTab && kind === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => { setShowTraffic(false); setKind(value); setPage(1); }}
                className={`inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm sm:text-base font-semibold transition-all whitespace-nowrap cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#003B2A]/30 ${
                  isActive
                    ? "bg-[#003B2A] text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                }`}
              >
                <span>{label}</span>
              </button>
            );
          })}
          {canViewCameraTraffic && cameraTrafficPanel ? (
            <button
              type="button"
              role="tab"
              aria-selected={isTrafficTab}
              onClick={() => setShowTraffic(true)}
              className={`inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm sm:text-base font-semibold transition-all whitespace-nowrap cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#003B2A]/30 ${
                isTrafficTab
                  ? "bg-[#003B2A] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <span>Lượt ra vào</span>
            </button>
          ) : null}
        </div>

        {!isTrafficTab ? (
          <div className="flex flex-wrap items-center gap-2.5">
            {search || room || bcaStatus !== "ALL" || sortField ? (
              <button
                type="button"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/80 px-3 text-xs font-semibold text-rose-700 shadow-2xs hover:bg-rose-100 transition-colors"
                onClick={() => { setSearch(""); setRoom(""); setBcaStatus("ALL"); setSortField(null); setSortDirection("asc"); setPage(1); }}
                title="Đặt lại toàn bộ bộ lọc tìm kiếm và sắp xếp"
              >
                <VsIcon name="filter_alt_off" className="h-3.5 w-3.5" />
                <span>Xóa bộ lọc</span>
              </button>
            ) : null}
            {data ? (
              <span role="status" className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 whitespace-nowrap">
                {filtered.length} khách
              </span>
            ) : null}
            <div className="relative min-w-[220px] sm:w-72">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <VsIcon name="search" className="h-4 w-4" />
              </div>
              <input
                type="text"
                aria-label="Tìm khách, giấy tờ, phòng hoặc đoàn"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                placeholder="Tìm khách, giấy tờ, phòng…"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors hover:border-slate-300 focus:bg-white focus:border-[#003B2A] focus:outline-none focus:ring-1 focus:ring-[#003B2A]"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => { setSearch(""); setPage(1); }}
                  className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 hover:text-slate-600 focus:outline-none"
                  aria-label="Xóa tìm kiếm"
                >
                  <VsIcon name="close" className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {isTrafficTab ? (
        <div role="tabpanel" aria-label="Lượt ra vào qua camera">
          {cameraTrafficPanel}
        </div>
      ) : (
        <>

      {/* Manual Mode Legal Responsibility Banner */}
      {connected && isAutoSubmitOff ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-sm text-amber-950 shadow-2xs"
          role="status"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <VsIcon name="info" className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-700" />
            <div className="min-w-0">
              <p className="font-bold text-amber-950">
                Chế độ gửi BCA thủ công đang bật (Tự động gửi BCA đang tắt)
              </p>
              <p className="mt-0.5 text-xs text-amber-900 text-pretty">
                Hệ thống không tự động gửi khi check-in hoặc theo lịch. Vui lòng tích chọn khách bên dưới và bấm <strong>Gửi BCA</strong>. Cơ sở tự chịu trách nhiệm pháp lý nếu không chủ động gửi khai báo.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Batch Manual Submit Bar */}
      {canManage && ready && sendableFilteredRows.length > 0 ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-2xs transition-colors ${
            effectiveSelectedIds.length > 0 || isAutoSubmitOff
              ? "border-emerald-300 bg-emerald-50/70"
              : "border-slate-200 bg-slate-50/70"
          }`}
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-bold text-slate-900 tabular-nums">
              Đã chọn {effectiveSelectedIds.length} / {sendableFilteredRows.length} khách chưa gửi BCA
            </span>
            <button
              type="button"
              disabled={Boolean(batchProgress)}
              onClick={toggleSelectAllFiltered}
              className="inline-flex min-h-9 items-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              {allFilteredSelected
                ? "Bỏ chọn tất cả"
                : `Chọn tất cả (${sendableFilteredRows.length})`}
            </button>
          </div>
          <button
            type="button"
            disabled={effectiveSelectedIds.length === 0 || Boolean(batchProgress) || submit.isPending}
            onClick={() => void submitSelectedBatch()}
            className="inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#003B2A] px-4 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#002a1e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003B2A] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <VsIcon
              name={batchProgress ? "refresh" : "cloud_upload"}
              className={`h-4 w-4 ${batchProgress ? "animate-spin" : ""}`}
            />
            <span>
              {batchProgress
                ? `Đang gửi ${batchProgress.current}/${batchProgress.total}…`
                : `Gửi BCA (${effectiveSelectedIds.length})`}
            </span>
          </button>
        </div>
      ) : null}

      {/* Structured Status / Alert Banner */}
      {hasIssues ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 text-xs text-amber-900 shadow-2xs">
          <VsIcon name="info" className="h-4.5 w-4.5 text-amber-600 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 space-y-1">
            {!connected ? (
              <p className="text-pretty">
                {connection.isError
                  ? "Không xác định được trạng thái kết nối BCA."
                  : connection.isPending || connection.isFetching
                    ? "Đang kiểm tra trạng thái kết nối BCA…"
                    : getReconciliationConnectionBannerText(connection.data).text}
              </p>
            ) : null}
            {data && connected ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-medium">
                {([ ["VIETNAMESE", "Khách Việt Nam"], ["FOREIGN", "Khách nước ngoài"] ] as const).map(([value, label]) =>
                  data.sources[value].state !== "COMPLETE" ? (
                    <span key={value} className="inline-flex items-center gap-1.5">
                      <span className="font-semibold">{label}:</span>
                      <span>
                        {data.sources[value].error?.message ??
                          (data.sources[value].state === "PENDING"
                            ? pending ? "Đang đối soát BCA…" : "Chưa đối soát được BCA."
                            : data.sources[value].state === "NEEDS_LOGIN"
                              ? "Cần đăng nhập lại BCA."
                              : data.sources[value].state === "NOT_CONNECTED"
                                ? "Chưa kết nối BCA."
                                : "Chưa đọc đủ dữ liệu BCA.")}
                      </span>
                    </span>
                  ) : null
                )}
              </div>
            ) : null}
            {query.isError && connected ? (
              <p className="font-medium text-amber-900 text-pretty">
                Chưa đối soát được BCA. {sanitizeErrorMessage(query.error instanceof Error ? query.error.message : null)}
                {data ? " Đang hiển thị dữ liệu VietSage; trạng thái BCA chưa được cập nhật." : ""}
              </p>
            ) : null}
            {connection.isSuccess && (!connection.data.configured || getReconciliationConnectionBannerText(connection.data).isLoginRequired) ? (
              <a className="inline-flex min-h-11 items-center font-semibold underline focus-visible:outline focus-visible:outline-2" href={`/owner/hotels/${encodeURIComponent(hotelId)}/settings?tab=integrations`}>Kết nối tài khoản BCA</a>
            ) : null}
            {localFallback.isError && (!connected || query.isError) ? <p className="text-pretty">Không tải được danh sách khách VietSage. Vui lòng thử lại.</p> : null}
            {issue ? <p className="font-semibold text-rose-800 text-pretty">{issue}</p> : null}
          </div>
        </div>
      ) : null}

      {/* Modals */}
      {selected && !selected.occupantId ? <BcaGuestDetailModal row={selectedCurrent ?? selected} onClose={closeDetail} /> : null}
      {selected && selected.occupantId ? (
        <LocalGuestDetail
          key={selected.occupantId}
          hotelId={hotelId}
          row={selectedCurrent ?? selected}
          canManage={canManage && Boolean(selectedCurrent)}
          sendBlockedReason={getRowSendBlockedReason(selectedCurrent)}
          verifyBeforeSubmit={async () => {
            if (!connected) throw new Error("Cần kết nối BCA trước khi gửi.");
            const result = await queryClient.fetchQuery({ ...resource.queries.reconciliation.options(), staleTime: 0 });
            const current = result.items.find((row) => row.occupantId === selected.occupantId);
            const sourceState = current?.kind ? result.sources[current.kind]?.state : undefined;
            if (sourceState === "NEEDS_LOGIN" || sourceState === "NOT_CONNECTED" || !current || !canRetryReconciledGuest(current)) throw new Error("Chưa thể gửi: cần kết nối BCA và nằm trong khung ngày hợp lệ.");
          }}
          onClose={closeDetail}
          onUpdated={() => { void refreshBoth(); }}
        />
      ) : null}

      {/* Data Table */}
      {!data && pending ? (
        <div role="status" className="flex flex-col items-center justify-center gap-4 rounded-xl border border-slate-200/80 bg-slate-50/40 py-16 text-center">
          <div className="relative flex h-12 w-12 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500/20" />
            <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-emerald-200 border-t-[#003B2A]" />
          </div>
          <p className="text-base font-semibold text-slate-700 animate-pulse text-pretty">
            {connected ? "Đang tải danh sách khách và đối soát BCA…" : "Đang tải danh sách khách…"}
          </p>
        </div>
      ) : !visible.length ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-xs text-slate-500">
          <span>{query.isError ? "Chưa có dữ liệu để hiển thị." : "Không tìm thấy khách phù hợp với tiêu chí tìm kiếm."}</span>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-xs">
          <table className="w-full min-w-[720px] table-fixed text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <tr>
                {canManage ? (
                  <th scope="col" className="w-12 px-2 py-2 text-center sm:px-3">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả khách đủ điều kiện gửi BCA trên trang này"
                      checked={allVisibleSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someVisibleSelected;
                      }}
                      disabled={sendableVisibleRows.length === 0 || Boolean(batchProgress)}
                      onChange={toggleSelectVisible}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 text-[#003B2A] focus:ring-[#003B2A] disabled:cursor-not-allowed disabled:opacity-40"
                    />
                  </th>
                ) : null}
                <th scope="col" className="w-[28%] px-2 py-2 sm:px-4">
                  <SortHeader label="Khách" field="fullName" sortField={sortField} sortDirection={sortDirection} onSort={toggleSort} />
                </th>
                <th scope="col" className="w-[18%] px-2 py-2 sm:px-4">
                  <SortHeader label="Nhận phòng" field="checkedInAt" sortField={sortField} sortDirection={sortDirection} onSort={toggleSort} />
                </th>
                <th scope="col" className="w-[18%] px-2 py-2 sm:px-4">
                  <SortHeader label="Trả phòng" field="plannedCheckOutAt" sortField={sortField} sortDirection={sortDirection} onSort={toggleSort} />
                </th>
                <th scope="col" className="px-2 py-2 sm:px-4">
                  <SortHeader label="BCA" field="bcaStatus" sortField={sortField} sortDirection={sortDirection} onSort={toggleSort} />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {visible.map((row) => {
                const badge = getReconciliationRowStatusBadge(row);
                const canSend = isRowSendable(row);
                const isChecked = Boolean(row.occupantId && effectiveSelectedSet.has(row.occupantId));
                const isOverdueWindow =
                  row.reason === "OUT_OF_DATE_WINDOW" &&
                  row.status !== "MATCHED" &&
                  !["SUBMITTED", "CANCELLED"].includes(row.declarationStatus ?? "");
                const canClear = canManage && row.occupantId
                  && (row.declarationStatus === "FAILED" || (row.status !== "MATCHED" && row.providerMessage))
                  && !["SUBMITTED", "CANCELLED"].includes(row.declarationStatus ?? "");
                return (
                  <tr
                    key={row.id}
                    tabIndex={0}
                    onClick={(e) => {
                      const target = e.target as HTMLElement | null;
                      if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                        return;
                      }
                      openDetail(row, e.currentTarget);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        const target = e.target as HTMLElement | null;
                        if (target?.closest("button, a, input, select, textarea, [data-interactive='true']")) {
                          return;
                        }
                        e.preventDefault();
                        openDetail(row, e.currentTarget);
                      }
                    }}
                    className={`cursor-pointer align-middle transition-colors focus-visible:outline-2 focus-visible:outline-emerald-700 ${isChecked ? "bg-emerald-50/50 hover:bg-emerald-50/80" : "hover:bg-slate-50"}`}
                  >
                    {canManage ? (
                      <td className="px-2 py-2 text-center sm:px-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Chọn gửi BCA cho ${row.fullName}`}
                          checked={isChecked}
                          disabled={!canSend || !row.occupantId || Boolean(batchProgress)}
                          title={getRowSendBlockedReason(row) ?? "Tích chọn để gửi BCA"}
                          onChange={() => {
                            if (row.occupantId) toggleRowSelection(row.occupantId);
                          }}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 text-[#003B2A] focus:ring-[#003B2A] disabled:cursor-not-allowed disabled:opacity-35"
                        />
                      </td>
                    ) : null}
                    <td className="px-2 py-2 sm:px-4">
                      <button
                        type="button"
                        onClick={(event) => openDetail(row, event.currentTarget)}
                        className="flex min-h-11 w-full flex-col justify-center rounded-md text-left font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        <span className="break-words">{row.fullName.toLocaleUpperCase("vi")}</span>
                        {row.roomNumber || (row.duplicateCount && row.duplicateCount > 0) ? (
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 font-normal text-slate-600">
                            {row.roomNumber ? <span>Phòng {row.roomNumber}</span> : null}
                            {row.duplicateCount && row.duplicateCount > 0 ? (
                              <span
                                title={
                                  row.duplicateRooms && row.duplicateRooms.length > 0
                                    ? `Gộp ${row.duplicateCount} phòng trùng giấy tờ cùng ngày đến (${row.duplicateRooms.join(", ")}) — chỉ gửi 1 đại diện lên BCA`
                                    : `Gộp ${row.duplicateCount} lượt lưu trú trùng giấy tờ cùng ngày đến — chỉ gửi 1 đại diện lên BCA`
                                }
                                className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 whitespace-nowrap"
                              >
                                {row.duplicateRooms && row.duplicateRooms.length > 0
                                  ? `+${row.duplicateCount} phòng trùng: ${
                                      row.duplicateRooms.length <= 2
                                        ? row.duplicateRooms.join(", ")
                                        : `${row.duplicateRooms.slice(0, 2).join(", ")}…`
                                    }`
                                  : `+${row.duplicateCount} lượt trùng`}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                      </button>
                    </td>
                    <td className="px-2 py-2 tabular-nums whitespace-nowrap sm:px-4">
                      {row.checkedInAt ? (getVietnamCalendarDate(row.checkedInAt)?.split("-").reverse().join("/") ?? "—") : "—"}
                    </td>
                    <td className="px-2 py-2 tabular-nums whitespace-nowrap sm:px-4">
                      {row.plannedCheckOutAt ? (getVietnamCalendarDate(row.plannedCheckOutAt)?.split("-").reverse().join("/") ?? "—") : "—"}
                    </td>
                    <td className="px-2 py-2 sm:px-4">
                      <span className={`inline-block rounded-md border px-1.5 py-0.5 font-medium whitespace-nowrap ${badge?.badgeClass ?? "border-slate-200 bg-slate-50"}`}>
                        {badge?.label ?? "Chưa đối soát"}
                      </span>
                      {isOverdueWindow ? (
                        <p className="mt-1 text-xs font-medium text-rose-700 text-pretty">
                          Không thể gửi lên BCA do đã quá ngày lưu trú (chỉ gửi được hôm qua và hôm nay).
                        </p>
                      ) : null}
                      {canSend || canClear || (canManage && isOverdueWindow && row.occupantId) ? (
                        <div className="flex flex-wrap items-center gap-x-3">
                          {canSend ? (
                            <button type="button" disabled={submit.isPending || Boolean(batchProgress)} onClick={() => void retry(row)} className="min-h-11 rounded-md font-semibold text-primary hover:underline focus-visible:outline-2 disabled:opacity-50 whitespace-nowrap">
                              {row.declarationStatus === "FAILED" ? "Gửi lại" : "Gửi BCA"}
                            </button>
                          ) : null}
                          {canManage && isOverdueWindow && row.occupantId ? (
                            <button type="button" disabled={clearDeclarationMutation.isPending || Boolean(batchProgress)} onClick={() => void handleDismissOverdue(row)} className="min-h-11 rounded-md font-semibold text-rose-700 hover:underline focus-visible:outline-2 disabled:opacity-50 whitespace-nowrap">
                              Xóa quá hạn
                            </button>
                          ) : null}
                          {canClear && !isOverdueWindow ? (
                            <button type="button" disabled={clearDeclarationMutation.isPending || Boolean(batchProgress)} onClick={() => void handleClearDeclaration(row)} className="min-h-11 rounded-md font-medium text-slate-700 hover:underline focus-visible:outline-2 disabled:opacity-50 whitespace-nowrap">
                              Đánh dấu đã gửi
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Footer */}
      {totalPages > 1 ? (
        <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4" aria-label="Phân trang khách">
          <button
            type="button"
            className={buttonClass}
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
          >
            <VsIcon name="chevron_left" className="h-4 w-4" />
            <span>Trang trước</span>
          </button>
          <span className="text-xs font-semibold text-slate-600">
            Trang {currentPage} / {totalPages} · {filtered.length} khách
          </span>
          <button
            type="button"
            className={buttonClass}
            disabled={currentPage >= totalPages}
            onClick={() => setPage(currentPage + 1)}
          >
            <span>Trang sau</span>
            <VsIcon name="chevron_right" className="h-4 w-4" />
          </button>
        </nav>
      ) : null}
        </>
      )}

      {isExcelExportOpen ? (
        <KbttExcelExportModal
          hotelId={hotelId}
          filters={{
            q: search.trim() || undefined,
          }}
          onClose={() => setIsExcelExportOpen(false)}
          onEditOccupant={(occupantId) => {
            const matched = data?.items.find((item) => item.occupantId === occupantId);
            if (matched) {
              setSelected(matched);
            }
          }}
        />
      ) : null}
    </section>
  );
}
