import { BadRequestException, Injectable, Optional } from "@nestjs/common";
import ExcelJS from "exceljs";
import { z } from "zod";

import {
  HotelAccessService,
  HotelStayOccupantsReadService,
  type ActiveStayOccupantRow,
} from "../../property/property-public";
import {
  getDayBounds,
  VIETNAM_TIME_ZONE,
} from "../../../common/time/vietnam-temporal";
import {
  composeKbttDraft,
  inferKbttCitizenshipKind,
} from "../domain/kbtt-draft-profile";
import {
  addCalendarDays,
  BCA_DOB_PRECISIONS,
  BCA_DOCUMENT_TYPES,
  BCA_FOREIGN_HEADERS,
  BCA_FOREIGN_LOOKUP_SHEET_NAME,
  BCA_FOREIGN_SAMPLE_ROW,
  BCA_FOREIGN_SHEET_NAME,
  BCA_FOREIGN_TITLE,
  BCA_GENDERS,
  BCA_NATIONALITIES_DEFAULT,
  BCA_PROVINCES_DEFAULT,
  BCA_RESIDENCE_TYPES,
  BCA_STAY_REASONS,
  BCA_VN_EXAMPLE_ROW,
  BCA_VN_HEADERS,
  BCA_VN_INSTRUCTION_ROW,
  BCA_VN_SHEET_NAME,
  BCA_VN_TITLE,
  diffCalendarDays,
  formatBcaDobPrecisionDisplay,
  formatBcaDocumentTypeDisplay,
  formatBcaGenderDisplay,
  formatBcaResidenceTypeDisplay,
  formatBcaStayReasonDisplay,
  formatIsoYmdToBcaExcelDate,
  resolveBcaNationalityDisplay,
  resolveBcaProvinceDisplay,
  resolveBcaWardDisplay,
} from "../domain/kbtt-excel-template";
import {
  getKbttSubmissionDateContext,
  isValidCalendarDateTime,
  kbttForeignReadySchema,
  kbttVietnameseReadySchema,
  validateKbttSubmissionDates,
  type CitizenshipKind,
  type KbttSubmissionDateContext,
} from "../domain/schemas/kbtt.schema";
import { KbttRepository } from "../infrastructure/kbtt.repository";
import type { KbttGuestDeclaration } from "@prisma/client";

const KBTT_LOCAL_FAILURE_CODES = new Set([
  "LOCAL_VALIDATION",
  "LOCAL_STATE_CHANGED",
  "CONNECTION_SCOPE_CHANGED",
  "DELIVERY_BUSY",
  "RECONCILIATION_REQUIRED",
  "LOCAL_PREPARATION",
  "LOCAL_STAY_ENDED",
  "DELIVERY_PAUSED",
  "KBTT_NOT_CONFIGURED",
  "KBTT_AUTH_FAILED",
  "KBTT_PROVIDER_UNAVAILABLE",
  "KBTT_TEMP_DISCONNECTED",
  "KBTT_RETRY_PENDING",
  "KBTT_SESSION_ENDED",
  "PRIOR_DAY_MANUAL_REQUIRED",
  "OUT_OF_DATE_WINDOW",
  "KBTT_FACILITY_CONFLICT",
]);

const FIELD_LABELS: Record<string, string> = {
  hoTen: "Họ tên",
  gioiTinh: "Giới tính",
  quocTich: "Quốc tịch",
  ngayThangNamSinhStr: "Ngày sinh",
  loaiNgayThangNamSinh: "Định dạng ngày sinh",
  loaiGiayTo: "Loại giấy tờ",
  soGiayTo: "Số giấy tờ",
  soHoChieu: "Số hộ chiếu",
  soDienThoai: "Số điện thoại",
  ngayDenCsltStr: "Ngày đến",
  ngayDiDuKienStr: "Ngày đi dự kiến",
  thoiHanTamTruStr: "Thời hạn tạm trú tại Việt Nam",
  soPhong: "Số phòng",
  lyDoCuTru: "Lý do cư trú",
  lyDoChiTiet: "Lý do chi tiết",
};

const booleanQueryParam = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
  .optional()
  .transform((val) => val === true || val === "true" || val === "1");

export const kbttExcelExportQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z
    .enum([
      "UNSENT",
      "SUBMITTED",
      "LOCAL_ERROR",
      "REJECTED",
      "UNKNOWN",
      "CANCELLED",
    ])
    .optional(),
  nationality: z.enum(["VNM", "FOREIGN"]).optional(),
  checkInDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  includeSubmitted: booleanQueryParam,
  rebaseOutOfWindowToToday: booleanQueryParam,
});

export const kbttExcelDownloadQuerySchema = kbttExcelExportQuerySchema.extend({
  kind: z.enum(["VIETNAMESE", "FOREIGN"]),
});

export type KbttExcelExportQuery = z.infer<typeof kbttExcelExportQuerySchema>;
export type KbttExcelDownloadQuery = z.infer<
  typeof kbttExcelDownloadQuerySchema
>;

export type KbttExcelPreviewValidItem = {
  occupantId: string;
  stayId: string;
  roomNumber: string;
  fullName: string;
  citizenshipKind: CitizenshipKind;
  identityNumber: string;
  nationalityDisplay: string;
  arrivalDate: string;
  departureDate: string;
  residenceLimitDate: string | null;
  rebasedToToday: boolean;
  originalArrivalDate: string | null;
  originalDepartureDate: string | null;
};

export type KbttExcelPreviewInvalidItem = {
  occupantId: string;
  stayId: string;
  roomNumber: string;
  fullName: string;
  citizenshipKind: CitizenshipKind;
  identityNumber: string | null;
  arrivalDate: string | null;
  outOfWindow: boolean;
  reasons: string[];
};

export type KbttExcelExportPreview = {
  generatedAt: string;
  todayYmd: string;
  yesterdayYmd: string;
  includeSubmitted: boolean;
  rebaseOutOfWindowToToday: boolean;
  summary: {
    totalScanned: number;
    skippedSubmittedCount: number;
    vietnameseValidCount: number;
    foreignValidCount: number;
    invalidCount: number;
    rebasedCount: number;
    outOfWindowBlockedCount: number;
  };
  vietnameseValid: KbttExcelPreviewValidItem[];
  foreignValid: KbttExcelPreviewValidItem[];
  invalidItems: KbttExcelPreviewInvalidItem[];
};

type ValidVietnameseRow = {
  preview: KbttExcelPreviewValidItem;
  excelRow: {
    hoTen: string;
    ngaySinh: string;
    gioiTinh: string;
    quocTich: string;
    loaiGiayTo: string;
    tenGiayTo: string;
    soGiayTo: string;
    soDienThoai: string;
    noiCuTru: string;
    tinhThanh: string;
    phuongXa: string;
    diaChiChiTiet: string;
    ngayDen: string;
    ngayDiDuKien: string;
    soPhong: string;
    lyDoCuTru: string;
    nhapLyDo: string;
    ghiChu: string;
  };
};

type ValidForeignRow = {
  preview: KbttExcelPreviewValidItem;
  excelRow: {
    hoTen: string;
    ngaySinh: string;
    ngaySinhDungDen: string;
    gioiTinh: string;
    maQuocTich: string;
    soHoChieu: string;
    soPhong: string;
    ngayDen: string;
    ngayDiDuKien: string;
    ngayTraPhong: string;
    thoiHanTamTruVn: string;
  };
};

type PreparedExportDataset = {
  preview: KbttExcelExportPreview;
  vietnameseRows: ValidVietnameseRow[];
  foreignRows: ValidForeignRow[];
  provincesCatalog: Array<{ code: string; nameVi: string }>;
  wardsCatalog: Array<{
    code: string;
    nameVi: string;
    parentCodeNormalized: string;
  }>;
  nationalitiesCatalog: Array<{ code: string; nameEn: string; nameVi: string }>;
};

function getDisplayStatus(
  decl: KbttGuestDeclaration | null,
): "UNSENT" | "SUBMITTED" | "LOCAL_ERROR" | "REJECTED" | "UNKNOWN" | "CANCELLED" {
  const status = decl?.status ?? "MISSING_PROFILE";
  if (status === "READY" && decl?.providerCode === "LOCAL_QUEUED") {
    return "LOCAL_ERROR";
  }
  if (status === "FAILED") {
    return KBTT_LOCAL_FAILURE_CODES.has(decl?.providerCode ?? "")
      ? "LOCAL_ERROR"
      : "REJECTED";
  }
  if (status === "SUBMITTED" || status === "UNKNOWN" || status === "CANCELLED") {
    return status;
  }
  return "UNSENT";
}

function rebaseDatesToToday(
  kind: CitizenshipKind,
  payload: Record<string, unknown>,
  dateContext: KbttSubmissionDateContext,
): {
  payload: Record<string, unknown>;
  rebased: boolean;
  originalArrivalYmd: string | null;
  originalDepartureYmd: string | null;
} {
  const rawArrival =
    typeof payload.ngayDenCsltStr === "string"
      ? payload.ngayDenCsltStr.trim()
      : "";
  const rawDeparture =
    typeof payload.ngayDiDuKienStr === "string"
      ? payload.ngayDiDuKienStr.trim()
      : "";

  if (!isValidCalendarDateTime(rawArrival)) {
    return {
      payload,
      rebased: false,
      originalArrivalYmd: null,
      originalDepartureYmd: null,
    };
  }

  const originalArrivalYmd = rawArrival.slice(0, 10);
  const arrivalTime = rawArrival.slice(11, 19) || "14:00:00";

  // Only rebase when arrival is earlier than yesterday (out of BCA 2-day window)
  if (originalArrivalYmd >= dateContext.yesterdayYmd) {
    return {
      payload,
      rebased: false,
      originalArrivalYmd: null,
      originalDepartureYmd: null,
    };
  }

  const originalDepartureYmd = isValidCalendarDateTime(rawDeparture)
    ? rawDeparture.slice(0, 10)
    : null;
  const departureTime = isValidCalendarDateTime(rawDeparture)
    ? rawDeparture.slice(11, 19)
    : "12:00:00";

  const originalDurationDays = originalDepartureYmd
    ? Math.max(1, diffCalendarDays(originalDepartureYmd, originalArrivalYmd))
    : 1;

  const newArrivalYmd = dateContext.todayYmd;
  const newDepartureYmd =
    originalDepartureYmd && originalDepartureYmd >= newArrivalYmd
      ? originalDepartureYmd
      : addCalendarDays(newArrivalYmd, originalDurationDays);

  const next: Record<string, unknown> = {
    ...payload,
    ngayDenCsltStr: `${newArrivalYmd} ${arrivalTime}`,
    ngayDiDuKienStr: `${newDepartureYmd} ${departureTime}`,
  };

  if (kind === "FOREIGN") {
    const rawRes =
      typeof payload.thoiHanTamTruStr === "string"
        ? payload.thoiHanTamTruStr.trim()
        : "";
    if (isValidCalendarDateTime(rawRes)) {
      const resYmd = rawRes.slice(0, 10);
      const resTime = rawRes.slice(11, 19) || "23:59:59";
      if (resYmd < newDepartureYmd || resYmd < dateContext.todayYmd) {
        next.thoiHanTamTruStr = `${newDepartureYmd} ${resTime}`;
      }
    }
  }

  return {
    payload: next,
    rebased: true,
    originalArrivalYmd,
    originalDepartureYmd,
  };
}

@Injectable()
export class KbttExcelExportService {
  constructor(
    private readonly access: HotelAccessService,
    private readonly repository: KbttRepository,
    @Optional()
    private readonly occupantsReadService?: HotelStayOccupantsReadService,
  ) {}

  async previewExport(
    userId: string,
    roleId: string,
    hotelId: string,
    query: KbttExcelExportQuery,
  ): Promise<KbttExcelExportPreview> {
    const dataset = await this.prepareDataset(userId, roleId, hotelId, query);
    return dataset.preview;
  }

  async generateWorkbookBuffer(
    userId: string,
    roleId: string,
    hotelId: string,
    query: KbttExcelDownloadQuery,
  ): Promise<{ buffer: Buffer; filename: string; rowCount: number }> {
    const dataset = await this.prepareDataset(userId, roleId, hotelId, query);

    if (query.kind === "VIETNAMESE") {
      if (dataset.vietnameseRows.length === 0) {
        throw new BadRequestException({
          code: "KBTT_EXPORT_EMPTY",
          message:
            "Không có hồ sơ Công dân Việt Nam nào hợp lệ để xuất Excel BCA.",
        });
      }
      const buffer = await this.buildVietnameseWorkbook(dataset);
      return {
        buffer,
        filename: `BCA-TBLT-VietNam-${dataset.preview.todayYmd}.xlsx`,
        rowCount: dataset.vietnameseRows.length,
      };
    }

    if (dataset.foreignRows.length === 0) {
      throw new BadRequestException({
        code: "KBTT_EXPORT_EMPTY",
        message:
          "Không có hồ sơ Người nước ngoài nào hợp lệ để xuất Excel BCA.",
      });
    }
    const buffer = await this.buildForeignWorkbook(dataset);
    return {
      buffer,
      filename: `BCA-KBTT-NuocNgoai-${dataset.preview.todayYmd}.xlsx`,
      rowCount: dataset.foreignRows.length,
    };
  }

  private async prepareDataset(
    userId: string,
    roleId: string,
    hotelId: string,
    query: KbttExcelExportQuery,
  ): Promise<PreparedExportDataset> {
    await this.access.assertHotelAccess(userId, roleId, hotelId);
    const scope = (await this.access.resolveRoomScope?.(
      userId,
      roleId,
      hotelId,
    )) ?? {
      hotel: {} as any,
      allowedRoomId: null,
      mode: "HOTEL_WIDE",
    };

    const restrictedRooms =
      scope.allowedRoomIds ??
      (scope.mode === "ROOM_EXCLUSIVE"
        ? scope.allowedRoomId
          ? [scope.allowedRoomId]
          : []
        : undefined);

    const checkInBounds = query.checkInDate
      ? getDayBounds(query.checkInDate, VIETNAM_TIME_ZONE)
      : null;

    const baseScope = {
      ...(restrictedRooms ? { roomIds: restrictedRooms } : {}),
      ...(checkInBounds
        ? { arrivalStart: checkInBounds.start, arrivalEnd: checkInBounds.end }
        : {}),
    };

    const readOccupants: ActiveStayOccupantRow[] =
      (await this.occupantsReadService?.getActiveStayOccupants(
        hotelId,
        Object.keys(baseScope).length ? baseScope : undefined,
      )) ?? [];

    const occupants = restrictedRooms
      ? readOccupants.filter((o) => restrictedRooms.includes(o.roomId))
      : readOccupants;

    const occupantIds = occupants.map((o) => o.id);
    const [declarations, nationalitiesCatalogRaw, provincesCatalogRaw, wardsCatalogRaw] =
      await Promise.all([
        this.repository.findDeclarationsByHotel(hotelId, occupantIds),
        this.safeListCatalog("NATIONALITY", 400),
        this.safeListCatalog("PROVINCE", 200),
        this.safeListCatalog("WARD", 1000),
      ]);

    const declarationsByOccupant = new Map<string, KbttGuestDeclaration>();
    for (const decl of declarations) {
      if (!declarationsByOccupant.has(decl.occupantId)) {
        declarationsByOccupant.set(decl.occupantId, decl);
      }
    }

    const nationalityNameMap = new Map<string, string>();
    for (const item of nationalitiesCatalogRaw) {
      if (item.code) {
        nationalityNameMap.set(
          item.code.toUpperCase(),
          item.nameEn?.trim() || item.nameVi?.trim() || item.code,
        );
      }
    }

    const provinceNameMap = new Map<string, string>();
    for (const item of provincesCatalogRaw) {
      if (item.code) {
        provinceNameMap.set(item.code.trim(), item.nameVi?.trim() || item.code);
      }
    }

    const wardNameMap = new Map<string, string>();
    for (const item of wardsCatalogRaw) {
      if (item.code) {
        wardNameMap.set(item.code.trim(), item.nameVi?.trim() || item.code);
      }
    }

    const now = new Date();
    const dateContext = getKbttSubmissionDateContext(now);
    const includeSubmitted = Boolean(query.includeSubmitted);
    const rebaseOutOfWindowToToday = Boolean(query.rebaseOutOfWindowToToday);
    const searchNorm = query.q?.trim().toLocaleLowerCase("vi") ?? "";

    let totalScanned = 0;
    let skippedSubmittedCount = 0;
    let rebasedCount = 0;
    let outOfWindowBlockedCount = 0;

    const vietnameseRows: ValidVietnameseRow[] = [];
    const foreignRows: ValidForeignRow[] = [];
    const invalidItems: KbttExcelPreviewInvalidItem[] = [];

    const seenVnDocKeys = new Map<string, string>();
    const seenForeignDocKeys = new Map<string, string>();

    for (const occupant of occupants) {
      const decl = declarationsByOccupant.get(occupant.id) ?? null;
      const displayStatus = getDisplayStatus(decl);

      if (query.status && displayStatus !== query.status) {
        continue;
      }

      const rawDraft =
        decl?.draftPayloadJson &&
        typeof decl.draftPayloadJson === "object" &&
        !Array.isArray(decl.draftPayloadJson)
          ? (decl.draftPayloadJson as Record<string, unknown>)
          : {};

      const inferredKind: CitizenshipKind =
        decl?.declarationKind ??
        occupant.citizenshipKind ??
        inferKbttCitizenshipKind(occupant, decl?.declarationKind);

      if (
        (query.nationality === "VNM" && inferredKind !== "VIETNAMESE") ||
        (query.nationality === "FOREIGN" && inferredKind !== "FOREIGN")
      ) {
        continue;
      }

      const composed = composeKbttDraft(inferredKind, rawDraft, occupant, {
        nationalityCatalog: nationalitiesCatalogRaw,
      });

      if (searchNorm) {
        const haystack = [
          typeof composed.hoTen === "string" ? composed.hoTen : occupant.fullName,
          occupant.roomNumber,
          typeof composed.soGiayTo === "string"
            ? composed.soGiayTo
            : typeof composed.soHoChieu === "string"
              ? composed.soHoChieu
              : occupant.identityNumber ?? "",
          occupant.reservationCode ?? "",
        ]
          .join(" ")
          .toLocaleLowerCase("vi");
        if (!haystack.includes(searchNorm)) {
          continue;
        }
      }

      totalScanned += 1;

      if (!includeSubmitted && decl?.status === "SUBMITTED") {
        skippedSubmittedCount += 1;
        continue;
      }

      const rebasedResult = rebaseOutOfWindowToToday
        ? rebaseDatesToToday(inferredKind, composed, dateContext)
        : {
            payload: composed,
            rebased: false,
            originalArrivalYmd: null,
            originalDepartureYmd: null,
          };

      const candidate = rebasedResult.payload;
      const reasons: string[] = [];
      let outOfWindow = false;

      if (inferredKind === "VIETNAMESE") {
        const parsed = kbttVietnameseReadySchema.safeParse(candidate);
        const dateCheck = validateKbttSubmissionDates(
          "VIETNAMESE",
          candidate,
          dateContext,
          { enforceArrivalWindow: true },
        );

        if (!parsed.success) {
          for (const issue of parsed.error.issues) {
            const key = String(issue.path[0] ?? "");
            const label = FIELD_LABELS[key] ?? key;
            const msg = label && !issue.message.toLocaleLowerCase("vi").includes(label.toLocaleLowerCase("vi"))
              ? `${label}: ${issue.message}`
              : issue.message;
            if (!reasons.includes(msg)) reasons.push(msg);
          }
        }
        if (!dateCheck.valid) {
          outOfWindow = dateCheck.outOfWindow;
          for (const issue of dateCheck.issues) {
            if (!reasons.includes(issue.message)) reasons.push(issue.message);
          }
        }

        if (parsed.success && dateCheck.valid) {
          const data = parsed.data;
          const docTypeDisplay = formatBcaDocumentTypeDisplay(data.loaiGiayTo);
          const stayReasonDisplay = formatBcaStayReasonDisplay(data.lyDoCuTru);
          if (!docTypeDisplay) {
            reasons.push(`Loại giấy tờ (${data.loaiGiayTo}) không thuộc danh mục BCA.`);
          }
          if (!stayReasonDisplay) {
            reasons.push(`Lý do cư trú (${data.lyDoCuTru}) không thuộc danh mục BCA.`);
          }

          const dedupeKey = `${data.loaiGiayTo}:${data.soGiayTo.toUpperCase()}`;
          const dupRoom = seenVnDocKeys.get(dedupeKey);
          if (dupRoom) {
            reasons.push(
              `Trùng số giấy tờ (${data.soGiayTo}) với khách khác trong cùng danh sách xuất (Phòng ${dupRoom}).`,
            );
          }

          if (reasons.length === 0 && docTypeDisplay && stayReasonDisplay) {
            seenVnDocKeys.set(dedupeKey, data.soPhong);
            if (rebasedResult.rebased) rebasedCount += 1;

            const arrivalExcel = formatIsoYmdToBcaExcelDate(data.ngayDenCsltStr);
            const departureExcel = formatIsoYmdToBcaExcelDate(data.ngayDiDuKienStr);

            vietnameseRows.push({
              preview: {
                occupantId: occupant.id,
                stayId: occupant.stayId,
                roomNumber: data.soPhong,
                fullName: data.hoTen,
                citizenshipKind: "VIETNAMESE",
                identityNumber: data.soGiayTo,
                nationalityDisplay: "VNM - Viet Nam",
                arrivalDate: arrivalExcel,
                departureDate: departureExcel,
                residenceLimitDate: null,
                rebasedToToday: rebasedResult.rebased,
                originalArrivalDate: rebasedResult.originalArrivalYmd
                  ? formatIsoYmdToBcaExcelDate(rebasedResult.originalArrivalYmd)
                  : null,
                originalDepartureDate: rebasedResult.originalDepartureYmd
                  ? formatIsoYmdToBcaExcelDate(rebasedResult.originalDepartureYmd)
                  : null,
              },
              excelRow: {
                hoTen: data.hoTen.trim().toLocaleUpperCase("vi-VN"),
                ngaySinh: formatIsoYmdToBcaExcelDate(data.ngayThangNamSinhStr),
                gioiTinh: formatBcaGenderDisplay(data.gioiTinh),
                quocTich: "VNM - Viet Nam",
                loaiGiayTo: docTypeDisplay,
                tenGiayTo: "",
                soGiayTo: data.soGiayTo.trim().toUpperCase(),
                soDienThoai: data.soDienThoai?.trim() ?? "",
                noiCuTru: formatBcaResidenceTypeDisplay(data.noiCuTru),
                tinhThanh: resolveBcaProvinceDisplay(data.maTT, provinceNameMap),
                phuongXa: resolveBcaWardDisplay(data.maPX, wardNameMap),
                diaChiChiTiet: data.diaChi?.trim() ?? "",
                ngayDen: arrivalExcel,
                ngayDiDuKien: departureExcel,
                soPhong: data.soPhong,
                lyDoCuTru: stayReasonDisplay,
                nhapLyDo:
                  data.lyDoCuTru === 20 ? (data.lyDoChiTiet?.trim() ?? "") : "",
                ghiChu: data.ghiChu?.trim() ?? "",
              },
            });
            continue;
          }
        }
      } else {
        const parsed = kbttForeignReadySchema.safeParse(candidate);
        const dateCheck = validateKbttSubmissionDates(
          "FOREIGN",
          candidate,
          dateContext,
          { enforceArrivalWindow: true },
        );

        if (!parsed.success) {
          for (const issue of parsed.error.issues) {
            const key = String(issue.path[0] ?? "");
            const label = FIELD_LABELS[key] ?? key;
            const msg = label && !issue.message.toLocaleLowerCase("vi").includes(label.toLocaleLowerCase("vi"))
              ? `${label}: ${issue.message}`
              : issue.message;
            if (!reasons.includes(msg)) reasons.push(msg);
          }
        }
        if (!dateCheck.valid) {
          outOfWindow = dateCheck.outOfWindow;
          for (const issue of dateCheck.issues) {
            if (!reasons.includes(issue.message)) reasons.push(issue.message);
          }
        }

        if (parsed.success && dateCheck.valid) {
          const data = parsed.data;
          const natDisplay = resolveBcaNationalityDisplay(
            data.quocTich,
            nationalityNameMap,
          );
          if (!natDisplay) {
            reasons.push(
              `Quốc tịch (${data.quocTich}) chưa khớp danh mục chuẩn của BCA.`,
            );
          }

          const dedupeKey = `${natDisplay?.code ?? data.quocTich}:${data.soHoChieu.toUpperCase()}`;
          const dupRoom = seenForeignDocKeys.get(dedupeKey);
          if (dupRoom) {
            reasons.push(
              `Trùng số hộ chiếu (${data.soHoChieu}) với khách khác trong cùng danh sách xuất (Phòng ${dupRoom}).`,
            );
          }

          if (reasons.length === 0 && natDisplay) {
            seenForeignDocKeys.set(dedupeKey, data.soPhong);
            if (rebasedResult.rebased) rebasedCount += 1;

            const arrivalExcel = formatIsoYmdToBcaExcelDate(data.ngayDenCsltStr);
            const departureExcel = formatIsoYmdToBcaExcelDate(data.ngayDiDuKienStr);
            const residenceLimitExcel = formatIsoYmdToBcaExcelDate(
              data.thoiHanTamTruStr,
            );

            foreignRows.push({
              preview: {
                occupantId: occupant.id,
                stayId: occupant.stayId,
                roomNumber: data.soPhong,
                fullName: data.hoTen,
                citizenshipKind: "FOREIGN",
                identityNumber: data.soHoChieu,
                nationalityDisplay: natDisplay.display,
                arrivalDate: arrivalExcel,
                departureDate: departureExcel,
                residenceLimitDate: residenceLimitExcel,
                rebasedToToday: rebasedResult.rebased,
                originalArrivalDate: rebasedResult.originalArrivalYmd
                  ? formatIsoYmdToBcaExcelDate(rebasedResult.originalArrivalYmd)
                  : null,
                originalDepartureDate: rebasedResult.originalDepartureYmd
                  ? formatIsoYmdToBcaExcelDate(rebasedResult.originalDepartureYmd)
                  : null,
              },
              excelRow: {
                hoTen: data.hoTen.trim().toLocaleUpperCase("vi-VN"),
                ngaySinh: formatIsoYmdToBcaExcelDate(data.ngayThangNamSinhStr),
                ngaySinhDungDen: formatBcaDobPrecisionDisplay(
                  data.loaiNgayThangNamSinh,
                ),
                gioiTinh: formatBcaGenderDisplay(data.gioiTinh),
                maQuocTich: natDisplay.display,
                soHoChieu: data.soHoChieu.trim().toUpperCase(),
                soPhong: data.soPhong,
                ngayDen: arrivalExcel,
                ngayDiDuKien: departureExcel,
                ngayTraPhong: "",
                thoiHanTamTruVn: residenceLimitExcel,
              },
            });
            continue;
          }
        }
      }

      if (outOfWindow) {
        outOfWindowBlockedCount += 1;
      }

      const rawArrival =
        typeof candidate.ngayDenCsltStr === "string" &&
        candidate.ngayDenCsltStr.length >= 10
          ? formatIsoYmdToBcaExcelDate(candidate.ngayDenCsltStr)
          : null;

      invalidItems.push({
        occupantId: occupant.id,
        stayId: occupant.stayId,
        roomNumber: occupant.roomNumber ?? "—",
        fullName:
          typeof composed.hoTen === "string" && composed.hoTen.trim()
            ? composed.hoTen.trim()
            : occupant.fullName,
        citizenshipKind: inferredKind,
        identityNumber:
          typeof composed.soGiayTo === "string"
            ? composed.soGiayTo
            : typeof composed.soHoChieu === "string"
              ? composed.soHoChieu
              : occupant.identityNumber ?? null,
        arrivalDate: rawArrival,
        outOfWindow,
        reasons:
          reasons.length > 0
            ? reasons
            : ["Hồ sơ chưa đầy đủ thông tin theo yêu cầu của BCA."],
      });
    }

    return {
      preview: {
        generatedAt: now.toISOString(),
        todayYmd: dateContext.todayYmd,
        yesterdayYmd: dateContext.yesterdayYmd,
        includeSubmitted,
        rebaseOutOfWindowToToday,
        summary: {
          totalScanned,
          skippedSubmittedCount,
          vietnameseValidCount: vietnameseRows.length,
          foreignValidCount: foreignRows.length,
          invalidCount: invalidItems.length,
          rebasedCount,
          outOfWindowBlockedCount,
        },
        vietnameseValid: vietnameseRows.map((r) => r.preview),
        foreignValid: foreignRows.map((r) => r.preview),
        invalidItems,
      },
      vietnameseRows,
      foreignRows,
      provincesCatalog: provincesCatalogRaw.map((p) => ({
        code: p.code,
        nameVi: p.nameVi,
      })),
      wardsCatalog: wardsCatalogRaw.map((w) => ({
        code: w.code,
        nameVi: w.nameVi,
        parentCodeNormalized: w.parentCodeNormalized ?? "",
      })),
      nationalitiesCatalog: nationalitiesCatalogRaw.map((n) => ({
        code: n.code,
        nameEn: n.nameEn ?? n.nameVi ?? n.code,
        nameVi: n.nameVi ?? n.code,
      })),
    };
  }

  private async safeListCatalog(
    kind: "NATIONALITY" | "PROVINCE" | "WARD",
    limit: number,
  ): Promise<
    Array<{
      code: string;
      nameVi: string;
      nameEn?: string | null;
      parentCodeNormalized?: string;
    }>
  > {
    if (typeof this.repository.listCatalogItems !== "function") {
      return [];
    }
    try {
      return await this.repository.listCatalogItems({ kind, limit });
    } catch {
      return [];
    }
  }

  private async buildVietnameseWorkbook(
    dataset: PreparedExportDataset,
  ): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "VietSage PMS";
    workbook.created = new Date();

    const sheet = workbook.addWorksheet(BCA_VN_SHEET_NAME);

    // Row 1: Title merged across 19 columns (A1:S1)
    sheet.mergeCells("A1:S1");
    const titleCell = sheet.getCell("A1");
    titleCell.value = BCA_VN_TITLE;
    titleCell.font = { name: "Times New Roman", size: 12, bold: true };
    titleCell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
    sheet.getRow(1).height = 38;

    // Row 2: Official 19 headers
    const headerRow = sheet.addRow([...BCA_VN_HEADERS]);
    headerRow.height = 28;
    headerRow.eachCell((cell) => {
      cell.font = { name: "Times New Roman", size: 11, bold: true };
      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true,
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFD9E1F2" },
      };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });

    // Row 3: Official BCA instruction row
    const instructionRow = sheet.addRow([...BCA_VN_INSTRUCTION_ROW]);
    instructionRow.height = 30;
    instructionRow.eachCell((cell) => {
      cell.font = {
        name: "Times New Roman",
        size: 10,
        italic: true,
        color: { argb: "FF595959" },
      };
      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true,
      };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });

    // Row 4: Official BCA [EXAMPLE] test row (BCA portal skips Row 4 and imports from Row 5+)
    const exampleRow = sheet.addRow([...BCA_VN_EXAMPLE_ROW]);
    exampleRow.height = 22;
    exampleRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: "Times New Roman",
        size: 11,
        italic: true,
        color: { argb: "FF595959" },
      };
      cell.alignment = {
        horizontal: colNumber === 1 ? "center" : "left",
        vertical: "middle",
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFFFF2CC" },
      };
      cell.numFmt = "@";
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });

    // Row 5+: Real valid VietSage VN rows (bold for clear readability)
    dataset.vietnameseRows.forEach((item, index) => {
      const r = item.excelRow;
      const row = sheet.addRow([
        index + 1,
        r.hoTen,
        r.ngaySinh,
        r.gioiTinh,
        r.quocTich,
        r.loaiGiayTo,
        r.tenGiayTo,
        r.soGiayTo,
        r.soDienThoai,
        r.noiCuTru,
        r.tinhThanh,
        r.phuongXa,
        r.diaChiChiTiet,
        r.ngayDen,
        r.ngayDiDuKien,
        r.soPhong,
        r.lyDoCuTru,
        r.nhapLyDo,
        r.ghiChu,
      ]);
      row.height = 22;
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: "Times New Roman", size: 11, bold: true };
        cell.alignment = {
          horizontal: colNumber === 1 ? "center" : "left",
          vertical: "middle",
        };
        if (colNumber !== 1) {
          cell.numFmt = "@";
        }
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };
      });
    });

    const widths = [
      6, 26, 14, 12, 18, 22, 18, 18, 15, 18, 22, 26, 28, 14, 16, 14, 20, 20, 22,
    ];
    widths.forEach((w, idx) => {
      sheet.getColumn(idx + 1).width = w;
    });

    // Sheet 2: TINH_THANH
    const tinhSheet = workbook.addWorksheet("TINH_THANH");
    tinhSheet.addRow([
      "MATT",
      "TENTT",
      "DISPLAY",
      "(*) Lưu ý: Nếu copy cho cột TỈNH/ THÀNH PHỐ cần copy giá trị cột DISPLAY: ví dụ 302 - Điện Biên",
    ]);
    const provinces =
      dataset.provincesCatalog.length > 0
        ? dataset.provincesCatalog.map((p) => ({
            code: p.code,
            name: p.nameVi,
            display: `${p.code} - ${p.nameVi}`,
          }))
        : BCA_PROVINCES_DEFAULT;
    for (const p of provinces) {
      const r = tinhSheet.addRow([p.code, p.name, p.display]);
      r.getCell(1).numFmt = "@";
    }
    tinhSheet.columns = [{ width: 10 }, { width: 24 }, { width: 32 }, { width: 64 }];

    // Sheet 3: PHUONG_XA
    const pxSheet = workbook.addWorksheet("PHUONG_XA");
    pxSheet.addRow([
      "MA_PHUONG_XA",
      "TEN_PHUONG_XA",
      "MATT",
      "DISPLAY",
      "(*) Lưu ý: Nếu copy cho cột PHƯỜNG/ XÃ/ ĐẶC KHU cần copy giá trị cột DISPLAY: 101900127 - Phường Việt Hưng",
    ]);
    for (const w of dataset.wardsCatalog) {
      const r = pxSheet.addRow([
        w.code,
        w.nameVi,
        w.parentCodeNormalized,
        `${w.code} - ${w.nameVi}`,
      ]);
      r.getCell(1).numFmt = "@";
      r.getCell(3).numFmt = "@";
    }
    pxSheet.columns = [
      { width: 16 },
      { width: 28 },
      { width: 10 },
      { width: 38 },
      { width: 64 },
    ];

    // Sheet 4: DANH_MUC
    const dmSheet = workbook.addWorksheet("DANH_MUC");
    dmSheet.addRow([
      "LOẠI GIẤY TỜ",
      "NƠI CƯ TRÚ HIỆN NAY",
      "LÝ DO CƯ TRÚ",
      "GIỚI TÍNH",
      "QUỐC TỊCH",
    ]);
    const maxLen = Math.max(
      BCA_DOCUMENT_TYPES.length,
      BCA_RESIDENCE_TYPES.length,
      BCA_STAY_REASONS.length,
      BCA_GENDERS.length,
      BCA_NATIONALITIES_DEFAULT.length,
    );
    for (let i = 0; i < maxLen; i += 1) {
      dmSheet.addRow([
        BCA_DOCUMENT_TYPES[i]?.display ?? "",
        BCA_RESIDENCE_TYPES[i]?.display ?? "",
        BCA_STAY_REASONS[i]?.display ?? "",
        BCA_GENDERS[i]?.display ?? "",
        BCA_NATIONALITIES_DEFAULT[i]?.display ?? "",
      ]);
    }
    dmSheet.columns = [
      { width: 34 },
      { width: 22 },
      { width: 26 },
      { width: 14 },
      { width: 42 },
    ];

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  private async buildForeignWorkbook(
    dataset: PreparedExportDataset,
  ): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "VietSage PMS";
    workbook.created = new Date();
    workbook.views = [
      {
        x: 0,
        y: 0,
        width: 10000,
        height: 20000,
        firstSheet: 0,
        activeTab: 1,
        visibility: "visible",
      },
    ];

    // Sheet 1: Lookup (matches official Danh_Sach_Mau_Excel.xlsx order: Lookup -> KBTT)
    const lookupSheet = workbook.addWorksheet(BCA_FOREIGN_LOOKUP_SHEET_NAME);
    const maxLen = Math.max(
      BCA_NATIONALITIES_DEFAULT.length,
      BCA_GENDERS.length,
      BCA_DOB_PRECISIONS.length,
    );
    for (let i = 0; i < maxLen; i += 1) {
      lookupSheet.addRow([
        BCA_NATIONALITIES_DEFAULT[i]?.display ?? "",
        BCA_GENDERS[i]?.display ?? "",
        BCA_DOB_PRECISIONS[i]?.display ?? "",
      ]);
    }
    lookupSheet.columns = [{ width: 42 }, { width: 14 }, { width: 16 }];

    // Sheet 2: KBTT
    const sheet = workbook.addWorksheet(BCA_FOREIGN_SHEET_NAME);

    // Row 1: Title merged across 12 columns (A1:L1)
    sheet.mergeCells("A1:L1");
    const titleCell = sheet.getCell("A1");
    titleCell.value = BCA_FOREIGN_TITLE;
    titleCell.font = { name: "Times New Roman", size: 12, bold: true };
    titleCell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
    sheet.getRow(1).height = 38;

    // Row 2: Official 12 headers
    const headerRow = sheet.addRow([...BCA_FOREIGN_HEADERS]);
    headerRow.height = 30;
    headerRow.eachCell((cell) => {
      cell.font = { name: "Times New Roman", size: 11, bold: true };
      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true,
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFD9E1F2" },
      };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });

    // Row 3: Official BCA [TEST] SAMPLE row (BCA portal skips Row 3 and imports from Row 4+)
    const sampleRow = sheet.addRow([...BCA_FOREIGN_SAMPLE_ROW]);
    sampleRow.height = 22;
    sampleRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: "Times New Roman",
        size: 11,
        italic: true,
        color: { argb: "FF595959" },
      };
      cell.alignment = {
        horizontal: colNumber === 1 ? "center" : "left",
        vertical: "middle",
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFFFF2CC" },
      };
      if (colNumber !== 1) {
        cell.numFmt = "@";
      }
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });

    // Row 4+: Real valid VietSage FOREIGN rows (bold for clear readability)
    dataset.foreignRows.forEach((item, index) => {
      const r = item.excelRow;
      const row = sheet.addRow([
        index + 1,
        r.hoTen,
        r.ngaySinh,
        r.ngaySinhDungDen,
        r.gioiTinh,
        r.maQuocTich,
        r.soHoChieu,
        r.soPhong,
        r.ngayDen,
        r.ngayDiDuKien,
        r.ngayTraPhong,
        r.thoiHanTamTruVn,
      ]);
      row.height = 22;
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: "Times New Roman", size: 11, bold: true };
        cell.alignment = {
          horizontal: colNumber === 1 ? "center" : "left",
          vertical: "middle",
        };
        if (colNumber !== 1) {
          cell.numFmt = "@";
        }
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };
      });
    });

    const widths = [6, 26, 14, 18, 12, 26, 18, 12, 14, 24, 16, 26];
    widths.forEach((w, idx) => {
      sheet.getColumn(idx + 1).width = w;
    });

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }
}
