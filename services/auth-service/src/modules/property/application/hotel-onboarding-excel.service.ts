import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
} from "@nestjs/common";
import {
  HotelFeatureStatus,
  HotelStaffAssignmentStatus,
  HotelStatus,
  Prisma,
  ReservationStatus,
  RoleStatus,
  RoomQRCodeStatus,
  RoomStatus,
  TenantUserStatus,
  UserRoleStatus,
  UserStatus,
} from "@prisma/client";
import argon2 from "argon2";
import ExcelJS from "exceljs";
import { randomBytes } from "node:crypto";
import { CANONICAL_HOTEL_FEATURE_KEYS } from "../../../common/config/hotel-features.registry";
import { AppLogger } from "../../../common/logging/app-logger.service";
import { generateOpaqueToken } from "../../../common/security/token-hash.util";
import { VIETNAM_TIME_ZONE } from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import { CodesService } from "../../codes/codes-public";
import {
  buildBookingSheet,
  evaluateBookings,
  parseBookingSheet,
} from "../domain/onboarding-bookings";
import {
  decodeExcelBase64,
  loadExcelWorkbook,
  normalizeHeaderKey,
  readCellRawValue,
  type ReportExcelTemplateResponse,
  XLSX_MIME_TYPE,
} from "../domain/report-excel-utils";
import {
  ONBOARDING_PROPERTY_TYPES,
  type OnboardingAccountRole,
  type OnboardingAccountRow,
  type OnboardingCreatedAccountCredential,
  type OnboardingEditablePayload,
  type OnboardingExcelCommitBodyInput,
  type OnboardingExcelCommitResponse,
  type OnboardingExcelPreviewBodyInput,
  type OnboardingExcelPreviewResponse,
  type OnboardingExpandedRoomPreview,
  type OnboardingHotelInfo,
  type OnboardingPreviewSummary,
  type OnboardingRoomRow,
  type OnboardingSkippedRoomRow,
  type OnboardingValidationIssue,
} from "../domain/schemas/hotel-onboarding-excel.schema";
import { HotelRoomsRepository } from "../infrastructure/repositories/hotel-rooms.repository";
import { HotelAccessService } from "./hotel-access.service";

const SHEET_HOTEL = "1_CoSoLuuTru";
const SHEET_ACCOUNTS = "2_TaiKhoan";
const SHEET_ROOMS = "3_SoDoPhong";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const MAX_RANGE_EXPANSION = 200;
const MAX_TOTAL_ROOMS = 1500;

const ROLE_LABELS: Record<OnboardingAccountRole, string> = {
  TENANT_OWNER: "Chủ sở hữu",
  HOTEL_FRONTDESK: "Lễ tân",
};

const HOTEL_FIELD_ALIASES: Record<keyof OnboardingHotelInfo, string[]> = {
  name: [
    "ten co so luu tru",
    "ten co so",
    "ten khach san",
    "co so luu tru",
    "hotel name",
    "property name",
  ],
  propertyType: ["loai hinh", "loai hinh co so", "property type", "type"],
  province: ["tinh thanh pho", "tinh thanh", "tinh", "thanh pho", "province", "city"],
  area: ["phuong xa", "quan huyen", "khu vuc", "phuong", "xa", "area", "ward"],
  address: ["dia chi", "dia chi chi tiet", "address"],
  hotlinePhone: ["dien thoai", "so dien thoai", "hotline", "dien thoai lien he", "phone"],
  expectedRoomCount: ["tong so phong", "so phong", "total rooms"],
  expectedFloorCount: ["so tang", "tong so tang", "total floors", "floors"],
  salesRep: ["sale phu trach", "nhan vien sale", "nguoi phu trach", "sales rep"],
};

const ACCOUNT_COL_ALIASES: Record<"role" | "fullName" | "phone" | "email", string[]> = {
  role: ["vai tro", "chuc vu", "loai tai khoan", "role"],
  fullName: ["ho va ten", "ho ten", "ten", "full name", "name"],
  phone: ["dien thoai", "so dien thoai", "sdt", "phone"],
  email: ["email", "thu dien tu", "dia chi email"],
};

const ROOM_COL_ALIASES: Record<
  "roomTypeName" | "floor" | "roomNumbersRaw" | "statedQuantity" | "pricePerNight" | "maxOccupancy",
  string[]
> = {
  roomTypeName: ["loai phong", "hang phong", "ten loai phong", "room type"],
  floor: ["tang", "lau", "khu tang", "floor"],
  roomNumbersRaw: [
    "so hieu cac phong",
    "so hieu phong",
    "danh sach phong",
    "so phong",
    "ma phong",
    "room numbers",
    "rooms",
  ],
  statedQuantity: ["so luong", "sl", "so luong phong", "quantity", "qty"],
  pricePerNight: [
    "gia dem vnd",
    "gia dem",
    "gia phong",
    "gia niem yet",
    "don gia",
    "price",
    "price per night",
  ],
  maxOccupancy: ["suc chua", "suc chua toi da", "so khach", "max occupancy", "occupancy"],
};

function readCellText(cell: ExcelJS.Cell | undefined): string {
  const raw = readCellRawValue(cell);
  if (raw === null || raw === undefined) return "";
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
    return String(raw).trim();
  }
  return "";
}

function parseNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;
  // Handle Vietnamese thousand separators like "450.000" or "450,000" or "450.000đ"
  const stripped = text.replace(/[^\d.,-]/g, "");
  if (!stripped) return null;
  // If multiple dots or commas, or dot followed by 3 digits at end, strip separators
  let normalized = stripped;
  if (/^\d{1,3}([.,]\d{3})+$/.test(stripped)) {
    normalized = stripped.replace(/[.,]/g, "");
  } else {
    normalized = stripped.replace(/,/g, "");
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseNullableInt(raw: unknown): number | null {
  const num = parseNullableNumber(raw);
  if (num === null) return null;
  return Math.round(num);
}

function isExampleMarker(text: string): boolean {
  return /^(vd|vi du|example)\s*[:-]/i.test(text.trim());
}

function parseAccountRole(raw: string): OnboardingAccountRole | null {
  const norm = normalizeHeaderKey(raw);
  if (!norm) return null;
  if (
    norm.includes("chu so huu") ||
    norm.includes("owner") ||
    norm.includes("quan tri") ||
    norm.includes("chu co so") ||
    norm === "chu"
  ) {
    return "TENANT_OWNER";
  }
  if (
    norm.includes("le tan") ||
    norm.includes("frontdesk") ||
    norm.includes("front desk") ||
    norm.includes("reception") ||
    norm.includes("nhan vien")
  ) {
    return "HOTEL_FRONTDESK";
  }
  return null;
}

export function expandRoomNumbers(raw: string): {
  rooms: string[];
  invalidTokens: string[];
} {
  const rooms: string[] = [];
  const invalidTokens: string[] = [];
  const tokens = raw
    .split(/[,;\n|]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  for (const token of tokens) {
    // Match range like "201-205" or "P201-P205" or "A101 - A104"
    const rangeMatch = token.match(/^([A-Za-z]*)(\d+)\s*[-–—]\s*([A-Za-z]*)(\d+)$/);
    if (rangeMatch) {
      const [, prefixStart, numStartStr, prefixEnd, numEndStr] = rangeMatch;
      if (prefixEnd && prefixStart.toUpperCase() !== prefixEnd.toUpperCase()) {
        invalidTokens.push(token);
        continue;
      }
      const startNum = Number.parseInt(numStartStr, 10);
      const endNum = Number.parseInt(numEndStr, 10);
      if (
        !Number.isFinite(startNum) ||
        !Number.isFinite(endNum) ||
        endNum < startNum ||
        endNum - startNum + 1 > MAX_RANGE_EXPANSION
      ) {
        invalidTokens.push(token);
        continue;
      }
      const padLen = numStartStr.length;
      for (let n = startNum; n <= endNum; n += 1) {
        const padded = String(n).padStart(padLen, "0");
        rooms.push(`${prefixStart}${padded}`);
      }
      continue;
    }

    if (token.length > 40) {
      invalidTokens.push(token);
      continue;
    }
    rooms.push(token);
  }

  return { rooms, invalidTokens };
}

function inferFloorFromRoomNumber(roomNumber: string): string | null {
  const numericMatch = roomNumber.match(/^[A-Za-z]*(\d{3,4})[A-Za-z]?$/);
  if (!numericMatch) return null;
  const digits = numericMatch[1];
  if (digits.length === 3) {
    return digits.slice(0, 1);
  }
  if (digits.length === 4) {
    return digits.slice(0, 2);
  }
  return null;
}

export function normalizeFloorValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const collapsed = raw
    .replace(/\u00a0/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ");
  if (!collapsed) return null;
  const withoutPrefix = collapsed.replace(/^(?:tầng|tang|lầu|lau|floor)\s+/i, "").trim();
  return withoutPrefix || null;
}

export function expandDeclaredFloors(rawFloor: string | null | undefined): string[] {
  const normalized = normalizeFloorValue(rawFloor);
  if (!normalized) return [];
  const floors: string[] = [];
  const seen = new Set<string>();
  const tokens = normalized
    .split(/[,;\n|]+/)
    .map((part) => normalizeFloorValue(part))
    .filter((part): part is string => Boolean(part));

  for (const token of tokens) {
    const rangeMatch = token.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1], 10);
      const end = Number.parseInt(rangeMatch[2], 10);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start && end - start <= 100) {
        for (let f = start; f <= end; f += 1) {
          const val = String(f);
          if (!seen.has(val)) {
            seen.add(val);
            floors.push(val);
          }
        }
        continue;
      }
    }
    const key = token.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      floors.push(token);
    }
  }
  return floors;
}

function generateTemporaryPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const all = upper + lower + digits;
  const bytes = randomBytes(12);
  const chars = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    "@",
  ];
  for (let i = 4; i < 12; i += 1) {
    chars.push(all[bytes[i] % all.length]);
  }
  return chars.join("");
}

function matchAlias<T extends string>(rawHeader: string, aliasMap: Record<T, string[]>): T | null {
  const normalized = normalizeHeaderKey(rawHeader);
  if (!normalized) return null;
  for (const [key, aliases] of Object.entries(aliasMap) as Array<[T, string[]]>) {
    if (aliases.some((alias) => normalized === alias || normalized.includes(alias))) {
      return key;
    }
  }
  return null;
}

function findSheetByAliases(
  workbook: ExcelJS.Workbook,
  preferredAliases: string[],
  fallbackIndex: number,
): { sheet: ExcelJS.Worksheet | null; usedFallback: boolean } {
  for (const ws of workbook.worksheets) {
    const normName = normalizeHeaderKey(ws.name);
    if (preferredAliases.some((alias) => normName === alias || normName.includes(alias))) {
      return { sheet: ws, usedFallback: false };
    }
  }
  const byIndex = workbook.worksheets[fallbackIndex] ?? null;
  return { sheet: byIndex, usedFallback: Boolean(byIndex) };
}

@Injectable()
export class HotelOnboardingExcelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codesService: CodesService,
    private readonly hotelAccessService: HotelAccessService,
    private readonly logger: AppLogger = new AppLogger(),
  ) {}

  async generateTemplate(
    actorUserId: string,
    activeRoleId: string,
  ): Promise<ReportExcelTemplateResponse> {
    await this.assertPlatformOnboardingActor(actorUserId, activeRoleId);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "VietSage Smart PMS";
    workbook.created = new Date();

    this.buildHotelInfoSheet(workbook);
    this.buildAccountsSheet(workbook);
    this.buildRoomsSheet(workbook);
    buildBookingSheet(workbook);

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    const buffer = Buffer.from(arrayBuffer);

    return {
      fileName: "VietSage_Phieu_Onboarding_KhachSan_Mau.xlsx",
      mimeType: XLSX_MIME_TYPE,
      base64: buffer.toString("base64"),
    };
  }

  async previewImport(
    actorUserId: string,
    activeRoleId: string,
    input: OnboardingExcelPreviewBodyInput,
  ): Promise<OnboardingExcelPreviewResponse> {
    await this.assertPlatformOnboardingActor(actorUserId, activeRoleId);

    let fileName = "du-lieu-chinh-sua.xlsx";
    let payload: OnboardingEditablePayload;
    let parseIssues: OnboardingValidationIssue[] = [];

    if ("payload" in input) {
      payload = input.payload;
    } else {
      fileName = input.fileName;
      const buffer = decodeExcelBase64(input.fileBase64);
      const workbook = await loadExcelWorkbook(buffer);
      const parsed = this.parseWorkbook(workbook);
      payload = parsed.payload;
      parseIssues = parsed.issues;
    }

    const evaluated = await this.evaluatePayload(payload, parseIssues);
    return {
      fileName,
      payload,
      expandedRooms: evaluated.expandedRooms,
      issues: evaluated.issues,
      summary: evaluated.summary,
    };
  }

  async commitImport(
    actorUserId: string,
    activeRoleId: string,
    input: OnboardingExcelCommitBodyInput,
  ): Promise<OnboardingExcelCommitResponse> {
    await this.assertPlatformOnboardingActor(actorUserId, activeRoleId);

    let payload: OnboardingEditablePayload;
    let parseIssues: OnboardingValidationIssue[] = [];

    if (input.payload) {
      payload = input.payload;
    } else if (input.fileBase64 && input.fileName) {
      const buffer = decodeExcelBase64(input.fileBase64);
      const workbook = await loadExcelWorkbook(buffer);
      const parsed = this.parseWorkbook(workbook);
      payload = parsed.payload;
      parseIssues = parsed.issues;
    } else {
      throw new BadRequestException("Thiếu dữ liệu onboarding hoặc file Excel.");
    }

    const evaluated = await this.evaluatePayload(payload, parseIssues);
    const skipInvalidRoomRows = Boolean(input.skipInvalidRoomRows);

    const blockingNonRoomErrors = evaluated.issues.filter(
      (issue) => issue.severity === "error" && issue.sheet !== SHEET_ROOMS,
    );
    if (blockingNonRoomErrors.length > 0) {
      throw new BadRequestException(blockingNonRoomErrors[0].message);
    }

    const roomErrors = evaluated.issues.filter(
      (issue) => issue.severity === "error" && issue.sheet === SHEET_ROOMS,
    );
    if (roomErrors.length > 0 && !skipInvalidRoomRows) {
      throw new BadRequestException(
        `Có ${roomErrors.length} lỗi ở sơ đồ phòng. Vui lòng sửa trực tiếp hoặc bật tùy chọn bỏ qua dòng phòng lỗi.`,
      );
    }

    const invalidRoomRowNumbers = new Set(
      roomErrors.map((issue) => issue.row).filter((r): r is number => typeof r === "number"),
    );

    const skippedRoomRows: OnboardingSkippedRoomRow[] = [];
    for (const row of payload.roomRows) {
      if (!invalidRoomRowNumbers.has(row.rowNumber)) continue;
      const reasons = roomErrors
        .filter((issue) => issue.row === row.rowNumber)
        .map((issue) => issue.message);
      skippedRoomRows.push({
        rowNumber: row.rowNumber,
        roomTypeName: row.roomTypeName,
        floor: row.floor,
        roomNumbersRaw: row.roomNumbersRaw,
        reasons,
      });
    }

    const validExpandedRooms = evaluated.expandedRooms.filter(
      (room) => !invalidRoomRowNumbers.has(room.rowNumber),
    );

    const validAccounts = payload.accounts
      .map((acc) => ({
        ...acc,
        normalizedEmail: acc.email.trim().toLowerCase(),
        cleanName: acc.fullName.trim(),
        cleanPhone: acc.phone.trim() || null,
      }))
      .filter((acc) => acc.normalizedEmail && acc.cleanName);

    // Pre-generate & hash temporary passwords BEFORE entering Prisma transaction
    const preparedAccounts = await Promise.all(
      validAccounts.map(async (acc) => {
        const temporaryPassword = generateTemporaryPassword();
        const passwordHash = await argon2.hash(temporaryPassword);
        return {
          ...acc,
          temporaryPassword,
          passwordHash,
        };
      }),
    );

    const hasReceptionist = preparedAccounts.some((a) => a.role === "HOTEL_FRONTDESK");

    try {
      const txResult = await this.prisma.$transaction(
        async (tx) => {
          const tenantOwnerRole = await tx.role.findFirst({
            where: { code: "TENANT_OWNER", status: RoleStatus.ACTIVE },
            select: { id: true },
          });
          if (!tenantOwnerRole) {
            throw new InternalServerErrorException("Vai trò TENANT_OWNER chưa được cấu hình.");
          }

          let frontdeskRoleId: string | null = null;
          if (hasReceptionist) {
            const frontdeskRole = await tx.role.findFirst({
              where: { code: "HOTEL_FRONTDESK", status: RoleStatus.ACTIVE },
              select: { id: true },
            });
            if (!frontdeskRole) {
              throw new InternalServerErrorException("Vai trò HOTEL_FRONTDESK chưa được cấu hình.");
            }
            frontdeskRoleId = frontdeskRole.id;
          }

          const tenantCode = await this.codesService.generateEntityCode("TENANT", tx);
          const hotelCode = await this.codesService.generateEntityCode("HOTEL", tx);
          const hotelName = payload.hotel.name.trim();

          const tenant = await tx.tenant.create({
            data: {
              code: tenantCode,
              name: hotelName,
            },
            select: { id: true, code: true, name: true },
          });

          const brandSettings: Prisma.InputJsonObject = {
            ...(payload.hotel.propertyType.trim()
              ? { propertyType: payload.hotel.propertyType.trim() }
              : {}),
            ...(payload.hotel.address.trim() ? { address: payload.hotel.address.trim() } : {}),
            ...(payload.hotel.salesRep.trim() ? { salesRep: payload.hotel.salesRep.trim() } : {}),
            ...(payload.hotel.expectedRoomCount !== null
              ? { expectedRoomCount: payload.hotel.expectedRoomCount }
              : {}),
            ...(payload.hotel.expectedFloorCount !== null
              ? { expectedFloorCount: payload.hotel.expectedFloorCount }
              : {}),
            onboardingSource: "EXCEL_TEMPLATE",
          };

          const ownerPhone =
            preparedAccounts.find((a) => a.role === "TENANT_OWNER")?.cleanPhone ?? null;
          const hotlinePhone = payload.hotel.hotlinePhone.trim() || ownerPhone;

          const hotel = await tx.hotel.create({
            data: {
              tenant: { connect: { id: tenant.id } },
              name: hotelName,
              code: hotelCode,
              timezone: VIETNAM_TIME_ZONE,
              status: HotelStatus.ACTIVE,
              province: payload.hotel.province.trim() || null,
              area: payload.hotel.area.trim() || null,
              hotlinePhone,
              brandSettings,
              featureEntitlements: {
                create: CANONICAL_HOTEL_FEATURE_KEYS.map((featureKey) => ({
                  featureKey,
                  status: HotelFeatureStatus.DISABLED,
                })),
              },
            },
            select: {
              id: true,
              code: true,
              name: true,
              province: true,
              area: true,
              hotlinePhone: true,
            },
          });

          const joinedAt = new Date();
          const createdAccounts: OnboardingCreatedAccountCredential[] = [];

          if (preparedAccounts.length > 0) {
            const createdUsers = await tx.user.createManyAndReturn({
              data: preparedAccounts.map((acc) => ({
                email: acc.normalizedEmail,
                passwordHash: acc.passwordHash,
                fullName: acc.cleanName,
                status: UserStatus.ACTIVE,
                userType: "PARTNER",
              })),
              select: { id: true, email: true, fullName: true },
            });

            const userByEmail = new Map(
              createdUsers.map((user) => [user.email.toLowerCase(), user]),
            );

            await tx.tenantUser.createMany({
              data: createdUsers.map((user) => ({
                tenantId: tenant.id,
                userId: user.id,
                status: TenantUserStatus.ACTIVE,
                joinedAt,
              })),
            });

            const userRoleRows: Prisma.UserRoleCreateManyInput[] = [];
            const staffAssignmentRows: Prisma.HotelStaffAssignmentCreateManyInput[] = [];

            for (const acc of preparedAccounts) {
              const user = userByEmail.get(acc.normalizedEmail);
              if (!user) continue;

              const roleId =
                acc.role === "TENANT_OWNER" ? tenantOwnerRole.id : (frontdeskRoleId as string);

              userRoleRows.push({
                userId: user.id,
                roleId,
                status: UserRoleStatus.ACTIVE,
                assignedAt: joinedAt,
                assignedById: actorUserId,
              });

              if (acc.role === "HOTEL_FRONTDESK") {
                staffAssignmentRows.push({
                  userId: user.id,
                  hotelId: hotel.id,
                  status: HotelStaffAssignmentStatus.ACTIVE,
                  hasHotelWideRoomScope: true,
                  assignedAt: joinedAt,
                  assignedById: actorUserId,
                });
              }

              createdAccounts.push({
                userId: user.id,
                role: acc.role,
                roleLabel: ROLE_LABELS[acc.role],
                fullName: user.fullName,
                phone: acc.cleanPhone,
                email: user.email,
                temporaryPassword: acc.temporaryPassword,
              });
            }

            if (userRoleRows.length > 0) {
              await tx.userRole.createMany({ data: userRoleRows });
            }
            if (staffAssignmentRows.length > 0) {
              await tx.hotelStaffAssignment.createMany({ data: staffAssignmentRows });
            }
          }

          // Group and create RoomTypes in 1 batch
          const roomTypeInputs = new Map<
            string,
            {
              hotelId: string;
              name: string;
              normalizedKey: string;
              basePrice: number | null;
              maxOccupancy: number | null;
            }
          >();

          for (const room of validExpandedRooms) {
            const normalized = HotelRoomsRepository.normalizeType(room.roomTypeName);
            if (roomTypeInputs.has(normalized.normalizedKey)) {
              continue;
            }
            roomTypeInputs.set(normalized.normalizedKey, {
              hotelId: hotel.id,
              name: normalized.name,
              normalizedKey: normalized.normalizedKey,
              basePrice:
                room.pricePerNight !== null && room.pricePerNight > 0 ? room.pricePerNight : null,
              maxOccupancy: room.maxOccupancy ?? null,
            });
          }

          const roomTypeMap = new Map<
            string,
            { id: string; name: string; basePrice: number | null }
          >();

          if (roomTypeInputs.size > 0) {
            const createdTypes = await tx.roomType.createManyAndReturn({
              data: Array.from(roomTypeInputs.values()),
              select: { id: true, name: true, normalizedKey: true, basePrice: true },
            });
            for (const createdType of createdTypes) {
              roomTypeMap.set(createdType.normalizedKey, {
                id: createdType.id,
                name: createdType.name,
                basePrice: createdType.basePrice ? Number(createdType.basePrice) : null,
              });
            }
          }

          // Batch-create Rooms + initial INACTIVE RoomQRCodes
          const roomsToInsert: Prisma.RoomCreateManyInput[] = [];
          for (const room of validExpandedRooms) {
            const normalized = HotelRoomsRepository.normalizeType(room.roomTypeName);
            const roomType = roomTypeMap.get(normalized.normalizedKey);
            if (!roomType) continue;

            const resolvedPrice =
              room.pricePerNight !== null && room.pricePerNight > 0
                ? room.pricePerNight
                : roomType.basePrice;

            roomsToInsert.push({
              hotelId: hotel.id,
              code: "",
              roomNumber: room.roomNumber,
              floor: normalizeFloorValue(room.floor),
              type: roomType.name,
              roomTypeId: roomType.id,
              price: resolvedPrice,
              status: RoomStatus.AVAILABLE,
            });
          }

          let roomsCreated = 0;
          if (roomsToInsert.length > 0) {
            const roomCodes = await this.codesService.generateEntityCodes(
              "ROOM",
              roomsToInsert.length,
              tx,
            );
            for (let i = 0; i < roomsToInsert.length; i += 1) {
              roomsToInsert[i].code = roomCodes[i];
            }

            const createdRooms = await tx.room.createManyAndReturn({
              data: roomsToInsert,
              select: { id: true, roomNumber: true, roomTypeId: true, price: true },
            });

            if (evaluated.bookings.length) {
              const byNumber = new Map(createdRooms.map((room) => [room.roomNumber, room]));
              const codes = await this.codesService.generateEntityCodes(
                "RESERVATION",
                evaluated.bookings.length,
                tx,
              );
              const assignedAt = new Date();
              await tx.reservation.createMany({
                data: evaluated.bookings.map((booking, index) => {
                  const room = byNumber.get(booking.roomNumber);
                  if (!room)
                    throw new BadRequestException(
                      `Không tìm thấy phòng ở dòng đặt phòng ${booking.rowNumber}.`,
                    );
                  return {
                    hotelId: hotel.id,
                    roomId: room.id,
                    roomTypeId: room.roomTypeId,
                    reservationCode: codes[index],
                    status: ReservationStatus.ARRIVAL_READY,
                    guestDisplayName: booking.guestDisplayName,
                    guestPhone: booking.guestPhone || null,
                    guestCount: booking.guestCount,
                    plannedCheckInAt: booking.plannedCheckInAt,
                    plannedCheckOutAt: booking.plannedCheckOutAt,
                    baseNightlyRateSnapshot: room.price,
                    nightlyRateSnapshot: booking.nightlyRate ?? room.price,
                    notes: booking.notes || null,
                    assignedAt,
                    assignedByUserId: actorUserId,
                    createdByUserId: actorUserId,
                  };
                }),
              });
            }

            await tx.roomQRCode.createMany({
              data: createdRooms.map((createdRoom) => ({
                hotelId: hotel.id,
                roomId: createdRoom.id,
                publicCode: generateOpaqueToken(24),
                status: RoomQRCodeStatus.INACTIVE,
                version: 1,
              })),
            });
            roomsCreated = createdRooms.length;
          }

          return {
            tenant,
            hotel,
            createdAccounts,
            roomTypesCreated: roomTypeMap.size,
            roomsCreated,
          };
        },
        { timeout: 30_000 },
      );

      const warnings = evaluated.issues.filter((issue) => issue.severity === "warning");

      this.logger.info("Hotel onboarded from Excel template", {
        eventType: "HOTEL_ONBOARDED_EXCEL",
        actorUserId,
        hotelId: txResult.hotel.id,
        hotelCode: txResult.hotel.code,
        tenantId: txResult.tenant.id,
        accountsCreated: txResult.createdAccounts.length,
        roomTypesCreated: txResult.roomTypesCreated,
        roomsCreated: txResult.roomsCreated,
        skippedRoomRowsCount: skippedRoomRows.length,
      });

      return {
        tenant: txResult.tenant,
        createdBookingCount: evaluated.bookings.length,
        hotel: txResult.hotel,
        createdAccounts: txResult.createdAccounts,
        summary: {
          accountsCreated: txResult.createdAccounts.length,
          roomTypesCreated: txResult.roomTypesCreated,
          roomsCreated: txResult.roomsCreated,
          skippedRoomRowsCount: skippedRoomRows.length,
          warningCount: warnings.length,
        },
        skippedRoomRows,
        warnings,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException(
          "Dữ liệu bị trùng trong hệ thống (email hoặc mã phòng đã tồn tại). Vui lòng kiểm tra lại.",
        );
      }
      throw error;
    }
  }

  private async assertPlatformOnboardingActor(actorUserId: string, activeRoleId: string) {
    const actor = await this.hotelAccessService.loadActorContext(actorUserId, activeRoleId);
    if (!actor.isSuperAdmin) {
      throw new ForbiddenException(
        "Chỉ quản trị nền tảng mới có quyền khởi tạo cơ sở lưu trú mới.",
      );
    }
    return actor;
  }

  private parseWorkbook(workbook: ExcelJS.Workbook): {
    payload: OnboardingEditablePayload;
    issues: OnboardingValidationIssue[];
  } {
    const issues: OnboardingValidationIssue[] = [];

    const hotelMatch = findSheetByAliases(
      workbook,
      ["1 cosoluutru", "co so luu tru", "thong tin co so", "khach san", "hotel"],
      0,
    );
    const accountMatch = findSheetByAliases(
      workbook,
      ["2 taikhoan", "tai khoan", "chu so huu", "le tan", "accounts", "users"],
      1,
    );
    const roomMatch = findSheetByAliases(
      workbook,
      ["3 sodophong", "so do phong", "loai phong", "danh sach phong", "rooms"],
      2,
    );

    const hotel: OnboardingHotelInfo = {
      name: "",
      propertyType: "",
      province: "",
      area: "",
      address: "",
      hotlinePhone: "",
      expectedRoomCount: null,
      expectedFloorCount: null,
      salesRep: "",
    };

    if (!hotelMatch.sheet) {
      issues.push({
        severity: "error",
        sheet: SHEET_HOTEL,
        code: "MISSING_HOTEL_SHEET",
        message: `Không tìm thấy sheet thông tin cơ sở (${SHEET_HOTEL}).`,
      });
    } else {
      if (hotelMatch.usedFallback) {
        issues.push({
          severity: "warning",
          sheet: SHEET_HOTEL,
          code: "FALLBACK_SHEET_MATCH",
          message: `Đang đọc thông tin cơ sở từ sheet "${hotelMatch.sheet.name}".`,
        });
      }
      this.parseHotelSheet(hotelMatch.sheet, hotel);
    }

    const accounts: OnboardingAccountRow[] = [];
    if (!accountMatch.sheet || accountMatch.sheet === hotelMatch.sheet) {
      issues.push({
        severity: "error",
        sheet: SHEET_ACCOUNTS,
        code: "MISSING_ACCOUNTS_SHEET",
        message: `Không tìm thấy sheet tài khoản (${SHEET_ACCOUNTS}). Vui lòng bổ sung ít nhất 1 Chủ sở hữu.`,
      });
    } else {
      this.parseAccountsSheet(accountMatch.sheet, accounts, issues);
    }

    const roomRows: OnboardingRoomRow[] = [];
    if (
      !roomMatch.sheet ||
      roomMatch.sheet === hotelMatch.sheet ||
      roomMatch.sheet === accountMatch.sheet
    ) {
      issues.push({
        severity: "warning",
        sheet: SHEET_ROOMS,
        code: "MISSING_ROOMS_SHEET",
        message: `Không tìm thấy sheet sơ đồ phòng (${SHEET_ROOMS}). Bạn có thể bổ sung trực tiếp bên dưới hoặc tạo phòng sau.`,
      });
    } else {
      this.parseRoomsSheet(roomMatch.sheet, roomRows, issues);
    }

    return {
      payload: {
        hotel,
        accounts,
        roomRows,
        bookingRows: workbook.worksheets
          .filter((sheet) => normalizeHeaderKey(sheet.name) === normalizeHeaderKey("4_DatPhong"))
          .flatMap((sheet) => parseBookingSheet(sheet)),
      },
      issues,
    };
  }

  private parseHotelSheet(sheet: ExcelJS.Worksheet, target: OnboardingHotelInfo): void {
    sheet.eachRow((row) => {
      const cell1 = row.getCell(1);
      const cell2 = row.getCell(2);
      if (cell1.isMerged && cell2.isMerged && cell1.master === cell2.master) {
        return;
      }
      const label = readCellText(cell1);
      if (!label) return;
      const matchedKey = matchAlias(label, HOTEL_FIELD_ALIASES);
      if (!matchedKey) return;

      const rawVal = readCellRawValue(cell2);
      const textVal = readCellText(cell2);
      if (isExampleMarker(textVal)) return;

      if (matchedKey === "expectedRoomCount" || matchedKey === "expectedFloorCount") {
        target[matchedKey] = parseNullableInt(rawVal);
      } else {
        target[matchedKey] = textVal;
      }
    });
  }

  private parseAccountsSheet(
    sheet: ExcelJS.Worksheet,
    target: OnboardingAccountRow[],
    issues: OnboardingValidationIssue[],
  ): void {
    let headerRowNum = 0;
    const colIndex: Partial<Record<"role" | "fullName" | "phone" | "email", number>> = {};

    sheet.eachRow((row, rowNumber) => {
      if (headerRowNum > 0 || rowNumber > 15) return;
      const found: Partial<Record<"role" | "fullName" | "phone" | "email", number>> = {};
      row.eachCell((cell, colNumber) => {
        const key = matchAlias(readCellText(cell), ACCOUNT_COL_ALIASES);
        if (key && !found[key]) {
          found[key] = colNumber;
        }
      });
      if (Object.keys(found).length >= 2 && (found.email || (found.role && found.fullName))) {
        headerRowNum = rowNumber;
        Object.assign(colIndex, found);
      }
    });

    if (!headerRowNum) {
      issues.push({
        severity: "warning",
        sheet: SHEET_ACCOUNTS,
        code: "MISSING_ACCOUNT_HEADER",
        message:
          "Không nhận diện được dòng tiêu đề ở sheet Tài khoản. Đang thử đọc theo thứ tự cột mặc định.",
      });
      headerRowNum = 1;
      colIndex.role = 1;
      colIndex.fullName = 2;
      colIndex.phone = 3;
      colIndex.email = 4;
    }

    if (!colIndex.email) {
      issues.push({
        severity: "warning",
        sheet: SHEET_ACCOUNTS,
        column: "Email",
        code: "MISSING_ACCOUNT_EMAIL_COLUMN",
        message:
          "Thiếu cột Email trong sheet Tài khoản. Vui lòng nhập bổ sung trực tiếp trên bảng xem trước.",
      });
    }

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber <= headerRowNum) return;
      const rawRole = colIndex.role ? readCellText(row.getCell(colIndex.role)) : "";
      const fullName = colIndex.fullName ? readCellText(row.getCell(colIndex.fullName)) : "";
      const phone = colIndex.phone ? readCellText(row.getCell(colIndex.phone)) : "";
      const email = colIndex.email ? readCellText(row.getCell(colIndex.email)) : "";

      if (!fullName && !phone && !email) return;
      if (isExampleMarker(rawRole) || isExampleMarker(fullName) || isExampleMarker(email)) return;

      const parsedRole = parseAccountRole(rawRole);
      const inferredRole: OnboardingAccountRole =
        parsedRole ?? (target.length === 0 ? "TENANT_OWNER" : "HOTEL_FRONTDESK");

      if (!parsedRole && rawRole) {
        issues.push({
          severity: "warning",
          sheet: SHEET_ACCOUNTS,
          row: rowNumber,
          column: "Vai trò",
          code: "UNRECOGNIZED_ROLE",
          message: `Dòng ${rowNumber}: Vai trò "${rawRole}" chưa rõ, tạm gán là ${ROLE_LABELS[inferredRole]}.`,
        });
      }

      target.push({
        rowNumber,
        role: inferredRole,
        fullName,
        phone,
        email,
      });
    });
  }

  private parseRoomsSheet(
    sheet: ExcelJS.Worksheet,
    target: OnboardingRoomRow[],
    issues: OnboardingValidationIssue[],
  ): void {
    let headerRowNum = 0;
    const colIndex: Partial<
      Record<
        | "roomTypeName"
        | "floor"
        | "roomNumbersRaw"
        | "statedQuantity"
        | "pricePerNight"
        | "maxOccupancy",
        number
      >
    > = {};

    sheet.eachRow((row, rowNumber) => {
      if (headerRowNum > 0 || rowNumber > 15) return;
      const found: typeof colIndex = {};
      row.eachCell((cell, colNumber) => {
        const key = matchAlias(readCellText(cell), ROOM_COL_ALIASES);
        if (key && !found[key]) {
          found[key] = colNumber;
        }
      });
      if (Object.keys(found).length >= 2 && (found.roomTypeName || found.roomNumbersRaw)) {
        headerRowNum = rowNumber;
        Object.assign(colIndex, found);
      }
    });

    if (!headerRowNum) {
      issues.push({
        severity: "warning",
        sheet: SHEET_ROOMS,
        code: "MISSING_ROOM_HEADER",
        message:
          "Không nhận diện được dòng tiêu đề ở sheet Sơ đồ phòng. Đang thử đọc theo thứ tự cột mặc định.",
      });
      headerRowNum = 1;
      colIndex.roomTypeName = 1;
      colIndex.floor = 2;
      colIndex.roomNumbersRaw = 3;
      colIndex.statedQuantity = 4;
      colIndex.pricePerNight = 5;
      colIndex.maxOccupancy = 6;
    }

    if (!colIndex.pricePerNight) {
      issues.push({
        severity: "warning",
        sheet: SHEET_ROOMS,
        column: "Giá / đêm (VNĐ)",
        code: "MISSING_PRICE_COLUMN",
        message: "File chưa có cột Giá / đêm. Hệ thống vẫn cho phép tạo phòng và cập nhật giá sau.",
      });
    }

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber <= headerRowNum) return;
      const roomTypeName = colIndex.roomTypeName
        ? readCellText(row.getCell(colIndex.roomTypeName))
        : "";
      const floor = colIndex.floor
        ? (normalizeFloorValue(readCellText(row.getCell(colIndex.floor))) ?? "")
        : "";
      const roomNumbersRaw = colIndex.roomNumbersRaw
        ? readCellText(row.getCell(colIndex.roomNumbersRaw))
        : "";
      const statedQuantity = colIndex.statedQuantity
        ? parseNullableInt(readCellRawValue(row.getCell(colIndex.statedQuantity)))
        : null;
      const pricePerNight = colIndex.pricePerNight
        ? parseNullableNumber(readCellRawValue(row.getCell(colIndex.pricePerNight)))
        : null;
      const maxOccupancy = colIndex.maxOccupancy
        ? parseNullableInt(readCellRawValue(row.getCell(colIndex.maxOccupancy)))
        : null;

      if (
        !roomTypeName &&
        !floor &&
        !roomNumbersRaw &&
        statedQuantity === null &&
        pricePerNight === null
      ) {
        return;
      }
      if (isExampleMarker(roomTypeName) || isExampleMarker(roomNumbersRaw)) {
        return;
      }

      target.push({
        rowNumber,
        roomTypeName,
        floor,
        roomNumbersRaw,
        statedQuantity,
        pricePerNight,
        maxOccupancy,
      });
    });
  }

  private async evaluatePayload(
    payload: OnboardingEditablePayload,
    initialIssues: OnboardingValidationIssue[],
  ): Promise<{
    bookings: ReturnType<typeof evaluateBookings>;
    expandedRooms: OnboardingExpandedRoomPreview[];
    issues: OnboardingValidationIssue[];
    summary: OnboardingPreviewSummary;
  }> {
    const issues: OnboardingValidationIssue[] = [...initialIssues];

    // 1. Validate Hotel Info
    const hotelName = payload.hotel.name.trim();
    if (!hotelName) {
      issues.push({
        severity: "error",
        sheet: SHEET_HOTEL,
        field: "hotel.name",
        column: "Tên cơ sở lưu trú",
        code: "MISSING_HOTEL_NAME",
        message: "Thiếu Tên cơ sở lưu trú.",
      });
    }
    if (!payload.hotel.province.trim()) {
      issues.push({
        severity: "warning",
        sheet: SHEET_HOTEL,
        field: "hotel.province",
        column: "Tỉnh / Thành phố",
        code: "MISSING_PROVINCE",
        message: "Chưa có Tỉnh / Thành phố (có thể bổ sung sau trong hồ sơ cơ sở).",
      });
    }

    // 2. Validate Accounts
    const ownerAccounts = payload.accounts.filter((a) => a.role === "TENANT_OWNER");
    const receptionistAccounts = payload.accounts.filter((a) => a.role === "HOTEL_FRONTDESK");

    if (ownerAccounts.length === 0) {
      issues.push({
        severity: "error",
        sheet: SHEET_ACCOUNTS,
        field: "accounts",
        code: "MISSING_OWNER",
        message: "Cần ít nhất 1 tài khoản Chủ sở hữu để khởi tạo cơ sở lưu trú.",
      });
    }
    if (receptionistAccounts.length === 0) {
      issues.push({
        severity: "warning",
        sheet: SHEET_ACCOUNTS,
        code: "MISSING_RECEPTIONIST",
        message: "Chưa có tài khoản Lễ tân ban đầu (Chủ sở hữu có thể tự tạo thêm sau).",
      });
    }

    const seenEmails = new Map<string, number>();
    const validEmailsToCheck: string[] = [];

    for (const acc of payload.accounts) {
      const cleanName = acc.fullName.trim();
      const cleanEmail = acc.email.trim().toLowerCase();

      if (!cleanName) {
        issues.push({
          severity: "error",
          sheet: SHEET_ACCOUNTS,
          row: acc.rowNumber,
          column: "Họ và tên",
          field: `accounts.${acc.rowNumber}.fullName`,
          code: "MISSING_ACCOUNT_NAME",
          message: `Tài khoản dòng ${acc.rowNumber} (${ROLE_LABELS[acc.role]}): Thiếu Họ và tên.`,
        });
      }

      if (!cleanEmail) {
        issues.push({
          severity: "error",
          sheet: SHEET_ACCOUNTS,
          row: acc.rowNumber,
          column: "Email",
          field: `accounts.${acc.rowNumber}.email`,
          code: "MISSING_ACCOUNT_EMAIL",
          message: `Tài khoản dòng ${acc.rowNumber} (${ROLE_LABELS[acc.role]}): Thiếu Email đăng nhập.`,
        });
      } else if (!EMAIL_REGEX.test(cleanEmail)) {
        issues.push({
          severity: "error",
          sheet: SHEET_ACCOUNTS,
          row: acc.rowNumber,
          column: "Email",
          field: `accounts.${acc.rowNumber}.email`,
          code: "INVALID_ACCOUNT_EMAIL",
          message: `Tài khoản dòng ${acc.rowNumber}: Email "${acc.email}" không đúng định dạng.`,
        });
      } else if (seenEmails.has(cleanEmail)) {
        issues.push({
          severity: "error",
          sheet: SHEET_ACCOUNTS,
          row: acc.rowNumber,
          column: "Email",
          field: `accounts.${acc.rowNumber}.email`,
          code: "DUPLICATE_EMAIL_IN_FILE",
          message: `Tài khoản dòng ${acc.rowNumber}: Email "${cleanEmail}" bị trùng với dòng ${seenEmails.get(cleanEmail)}.`,
        });
      } else {
        seenEmails.set(cleanEmail, acc.rowNumber);
        validEmailsToCheck.push(cleanEmail);
      }
    }

    if (validEmailsToCheck.length > 0) {
      const existingUsers = await this.prisma.user.findMany({
        where: { email: { in: validEmailsToCheck } },
        select: { email: true },
      });
      const existingSet = new Set(existingUsers.map((u) => u.email.toLowerCase()));
      for (const acc of payload.accounts) {
        const cleanEmail = acc.email.trim().toLowerCase();
        if (existingSet.has(cleanEmail)) {
          issues.push({
            severity: "error",
            sheet: SHEET_ACCOUNTS,
            row: acc.rowNumber,
            column: "Email",
            field: `accounts.${acc.rowNumber}.email`,
            code: "EMAIL_ALREADY_EXISTS",
            message: `Email "${cleanEmail}" đã tồn tại trong hệ thống VietSage.`,
          });
        }
      }
    }

    // 3. Validate & Expand Rooms
    const expandedRooms: OnboardingExpandedRoomPreview[] = [];
    const seenRoomNumbers = new Map<string, number>();
    const roomTypeKeys = new Set<string>();
    const invalidRoomRowSet = new Set<number>();

    if (payload.roomRows.length === 0) {
      issues.push({
        severity: "warning",
        sheet: SHEET_ROOMS,
        code: "EMPTY_ROOM_ROWS",
        message: "Chưa có dòng sơ đồ phòng nào. Bạn vẫn có thể khởi tạo cơ sở và thêm phòng sau.",
      });
    }

    for (const row of payload.roomRows) {
      const typeName = row.roomTypeName.trim();
      const rawRooms = row.roomNumbersRaw.trim();
      let rowHasError = false;

      if (!typeName) {
        rowHasError = true;
        issues.push({
          severity: "error",
          sheet: SHEET_ROOMS,
          row: row.rowNumber,
          column: "Loại phòng",
          field: `roomRows.${row.rowNumber}.roomTypeName`,
          code: "MISSING_ROOM_TYPE",
          message: `Dòng phòng ${row.rowNumber}: Thiếu tên Loại phòng.`,
        });
      }

      if (!rawRooms) {
        rowHasError = true;
        issues.push({
          severity: "error",
          sheet: SHEET_ROOMS,
          row: row.rowNumber,
          column: "Số hiệu các phòng",
          field: `roomRows.${row.rowNumber}.roomNumbersRaw`,
          code: "MISSING_ROOM_NUMBERS",
          message: `Dòng phòng ${row.rowNumber}: Thiếu danh sách Số hiệu các phòng.`,
        });
      }

      const { rooms, invalidTokens } = expandRoomNumbers(rawRooms);
      if (invalidTokens.length > 0) {
        rowHasError = true;
        issues.push({
          severity: "error",
          sheet: SHEET_ROOMS,
          row: row.rowNumber,
          column: "Số hiệu các phòng",
          field: `roomRows.${row.rowNumber}.roomNumbersRaw`,
          code: "INVALID_ROOM_RANGE",
          message: `Dòng phòng ${row.rowNumber}: Không thể tách dải phòng "${invalidTokens.join(", ")}".`,
        });
      }

      if (rawRooms && rooms.length === 0 && invalidTokens.length === 0) {
        rowHasError = true;
        issues.push({
          severity: "error",
          sheet: SHEET_ROOMS,
          row: row.rowNumber,
          column: "Số hiệu các phòng",
          code: "EMPTY_PARSED_ROOMS",
          message: `Dòng phòng ${row.rowNumber}: Không có số phòng hợp lệ.`,
        });
      }

      if (row.pricePerNight === null || row.pricePerNight <= 0) {
        issues.push({
          severity: "warning",
          sheet: SHEET_ROOMS,
          row: row.rowNumber,
          column: "Giá / đêm (VNĐ)",
          code: "MISSING_ROOM_PRICE",
          message: `Dòng phòng ${row.rowNumber} (${typeName || "Chưa đặt tên"}): Thiếu Giá / đêm — sẽ tạo phòng chưa có giá để cập nhật sau.`,
        });
      }

      if (row.statedQuantity !== null && rooms.length > 0 && row.statedQuantity !== rooms.length) {
        issues.push({
          severity: "warning",
          sheet: SHEET_ROOMS,
          row: row.rowNumber,
          column: "Số lượng",
          code: "ROOM_QUANTITY_MISMATCH",
          message: `Dòng phòng ${row.rowNumber}: Cột Số lượng ghi ${row.statedQuantity} nhưng danh sách có ${rooms.length} phòng — hệ thống ưu tiên theo danh sách số phòng.`,
        });
      }

      let inferredFloorCount = 0;
      let splitMultiFloorCount = 0;
      const normalizedRowFloor = normalizeFloorValue(row.floor);
      const declaredFloors = expandDeclaredFloors(normalizedRowFloor);
      const declaredFloorSet = new Set(declaredFloors.map((f) => f.toUpperCase()));
      const rowRooms: OnboardingExpandedRoomPreview[] = [];

      for (const roomNum of rooms) {
        const normRoom = roomNum.toUpperCase();
        if (seenRoomNumbers.has(normRoom)) {
          rowHasError = true;
          issues.push({
            severity: "error",
            sheet: SHEET_ROOMS,
            row: row.rowNumber,
            column: "Số hiệu các phòng",
            field: `roomRows.${row.rowNumber}.roomNumbersRaw`,
            code: "DUPLICATE_ROOM_NUMBER",
            message: `Dòng phòng ${row.rowNumber}: Số phòng "${roomNum}" bị trùng với dòng ${seenRoomNumbers.get(normRoom)}.`,
          });
          continue;
        }
        seenRoomNumbers.set(normRoom, row.rowNumber);

        let floorValue: string | null = normalizedRowFloor;
        if (!floorValue) {
          floorValue = inferFloorFromRoomNumber(roomNum);
          if (floorValue) {
            inferredFloorCount += 1;
          }
        } else if (declaredFloors.length > 1) {
          const inferred = inferFloorFromRoomNumber(roomNum);
          if (inferred && declaredFloorSet.has(inferred.toUpperCase())) {
            floorValue = inferred;
            splitMultiFloorCount += 1;
          }
        }

        rowRooms.push({
          rowNumber: row.rowNumber,
          roomTypeName: typeName,
          floor: floorValue,
          roomNumber: roomNum,
          pricePerNight:
            row.pricePerNight !== null && row.pricePerNight > 0 ? row.pricePerNight : null,
          maxOccupancy: row.maxOccupancy ?? null,
        });
      }

      if (!normalizedRowFloor && rooms.length > 0) {
        issues.push({
          severity: "warning",
          sheet: SHEET_ROOMS,
          row: row.rowNumber,
          column: "Tầng",
          code: "INFERRED_OR_MISSING_FLOOR",
          message:
            inferredFloorCount > 0
              ? `Dòng phòng ${row.rowNumber}: Thiếu cột Tầng — đã tự suy luận tầng từ số phòng.`
              : `Dòng phòng ${row.rowNumber}: Thiếu cột Tầng — sẽ để trống và cập nhật sau.`,
        });
      } else if (declaredFloors.length > 1 && splitMultiFloorCount > 0) {
        issues.push({
          severity: "warning",
          sheet: SHEET_ROOMS,
          row: row.rowNumber,
          column: "Tầng",
          code: "SPLIT_MULTI_FLOOR_ROW",
          message: `Dòng phòng ${row.rowNumber}: Cột Tầng chứa nhiều tầng ("${normalizedRowFloor}") — đã tự tách tầng riêng cho ${splitMultiFloorCount} phòng theo số phòng.`,
        });
      }

      if (rowHasError) {
        invalidRoomRowSet.add(row.rowNumber);
      } else {
        if (typeName) {
          roomTypeKeys.add(HotelRoomsRepository.normalizeType(typeName).normalizedKey);
        }
        expandedRooms.push(...rowRooms);
      }
    }

    if (expandedRooms.length > MAX_TOTAL_ROOMS) {
      issues.push({
        severity: "error",
        sheet: SHEET_ROOMS,
        code: "MAX_ROOMS_EXCEEDED",
        message: `Tổng số phòng (${expandedRooms.length}) vượt quá giới hạn ${MAX_TOTAL_ROOMS} phòng mỗi lần khởi tạo.`,
      });
    }

    if (
      payload.hotel.expectedRoomCount !== null &&
      payload.hotel.expectedRoomCount > 0 &&
      expandedRooms.length > 0 &&
      payload.hotel.expectedRoomCount !== expandedRooms.length
    ) {
      issues.push({
        severity: "warning",
        sheet: SHEET_HOTEL,
        column: "Tổng số phòng",
        code: "EXPECTED_TOTAL_ROOMS_MISMATCH",
        message: `Tổng số phòng khai báo (${payload.hotel.expectedRoomCount}) khác với tổng phòng hợp lệ trong sơ đồ (${expandedRooms.length}).`,
      });
    }

    const bookings = evaluateBookings(payload.bookingRows ?? [], expandedRooms, issues);
    const errorCount = issues.filter((i) => i.severity === "error").length;
    const warningCount = issues.filter((i) => i.severity === "warning").length;
    const nonRoomErrorCount = issues.filter(
      (i) => i.severity === "error" && i.sheet !== SHEET_ROOMS,
    ).length;

    const summary: OnboardingPreviewSummary = {
      hotelReady: Boolean(hotelName),
      ownerCount: ownerAccounts.length,
      receptionistCount: receptionistAccounts.length,
      roomTypeCount: roomTypeKeys.size,
      totalRooms: expandedRooms.length,
      validRoomRowCount: payload.roomRows.length - invalidRoomRowSet.size,
      invalidRoomRowCount: invalidRoomRowSet.size,
      errorCount,
      warningCount,
      canCommitAll: errorCount === 0,
      canCommitPartial: nonRoomErrorCount === 0 && invalidRoomRowSet.size > 0 && errorCount > 0,
    };

    return { expandedRooms, bookings, issues, summary };
  }

  private buildHotelInfoSheet(workbook: ExcelJS.Workbook): void {
    const ws = workbook.addWorksheet(SHEET_HOTEL, {
      views: [{ showGridLines: true }],
    });

    ws.columns = [{ width: 28 }, { width: 42 }, { width: 44 }];

    ws.mergeCells("A1:C1");
    const titleCell = ws.getCell("A1");
    titleCell.value = "VIETSAGE SMART PMS — PHIẾU THU THẬP THÔNG TIN ONBOARDING";
    titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF183E35" } };
    titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 30;

    ws.mergeCells("A2:C2");
    const subCell = ws.getCell("A2");
    subCell.value =
      "1. CƠ SỞ LƯU TRÚ — Điền thông tin vào cột B. Các ô có dấu (*) là bắt buộc; ô trống vẫn có thể import và bổ sung sau.";
    subCell.font = { italic: true, size: 10, color: { argb: "FF183E35" } };
    subCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDF5F2" } };
    subCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(2).height = 22;

    const headerRow = ws.addRow(["Thông tin", "Giá trị nhập", "Hướng dẫn / Ghi chú"]);
    this.styleTableHeader(headerRow);

    const rows: Array<[string, string | number | null, string]> = [
      ["Tên cơ sở lưu trú (*)", "", "Bắt buộc. VD: Khách sạn Grand Saigon"],
      ["Loại hình", "Khách sạn", "Chọn từ danh sách: Khách sạn, Homestay, Resort, Nhà nghỉ..."],
      ["Tỉnh / Thành phố", "", "VD: TP. Hồ Chí Minh, Đà Nẵng, Khánh Hòa"],
      ["Phường / Xã", "", "VD: Phường Bến Nghé, Quận 1"],
      ["Địa chỉ", "", "Số nhà, tên đường chi tiết"],
      ["Điện thoại liên hệ", "", "Hotline lễ tân hoặc số chủ cơ sở"],
      ["Tổng số phòng", null, "Dùng để đối chiếu tự động với Sheet 3_SoDoPhong"],
      ["Số tầng", null, "VD: 5"],
      ["Sale phụ trách", "", "Họ tên hoặc mã Sale phụ trách onboarding"],
    ];

    rows.forEach(([label, val, note], idx) => {
      const r = ws.addRow([label, val ?? "", note]);
      r.height = 24;
      r.getCell(1).font = { bold: true, size: 10, color: { argb: "FF17201B" } };
      r.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F9F7" } };
      r.getCell(2).font = { size: 10, color: { argb: "FF17201B" } };
      r.getCell(3).font = { italic: true, size: 10, color: { argb: "FF5C6B64" } };
      [1, 2, 3].forEach((c) => {
        r.getCell(c).border = this.thinBorder();
        r.getCell(c).alignment = { vertical: "middle", wrapText: true };
      });
      // Property type dropdown at row 5 (header=3, Tên=4, Loại hình=5)
      if (idx === 1) {
        r.getCell(2).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [`"${ONBOARDING_PROPERTY_TYPES.join(",")}"`],
        };
      }
    });
  }

  private buildAccountsSheet(workbook: ExcelJS.Workbook): void {
    const ws = workbook.addWorksheet(SHEET_ACCOUNTS, {
      views: [{ showGridLines: true }],
    });

    ws.columns = [{ width: 20 }, { width: 28 }, { width: 20 }, { width: 34 }, { width: 36 }];

    ws.mergeCells("A1:E1");
    const titleCell = ws.getCell("A1");
    titleCell.value = "2. CHỦ SỞ HỮU & 3. LỄ TÂN — DANH SÁCH TÀI KHOẢN KHỞI TẠO";
    titleCell.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF183E35" } };
    titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 28;

    ws.mergeCells("A2:E2");
    const noteCell = ws.getCell("A2");
    noteCell.value =
      "Bắt buộc tối thiểu 1 Chủ sở hữu có Email hợp lệ. Các dòng bắt đầu bằng 'VD:' sẽ tự động bỏ qua khi import.";
    noteCell.font = { italic: true, size: 10, color: { argb: "FF183E35" } };
    noteCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDF5F2" } };
    noteCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(2).height = 22;

    const headerRow = ws.addRow([
      "Vai trò (*)",
      "Họ và tên (*)",
      "Điện thoại",
      "Email (*)",
      "Ghi chú",
    ]);
    this.styleTableHeader(headerRow);

    const exampleRows = [
      [
        "VD: Chủ sở hữu",
        "VD: Nguyễn Văn An",
        "0901234567",
        "VD: owner@khachsan.vn",
        "Dòng ví dụ — hệ thống tự bỏ qua",
      ],
      [
        "VD: Lễ tân",
        "VD: Trần Thị Bình",
        "0907654321",
        "VD: letan@khachsan.vn",
        "Có thể thêm nhiều tài khoản lễ tân",
      ],
    ];

    for (const ex of exampleRows) {
      const r = ws.addRow(ex);
      r.height = 22;
      r.eachCell((cell) => {
        cell.font = { italic: true, size: 10, color: { argb: "FF6B7280" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF9FAFB" } };
        cell.border = this.thinBorder();
      });
    }

    // Add 10 ready-to-fill rows with Role dropdown
    const defaultRoles = ["Chủ sở hữu", "Lễ tân", "", "", "", "", "", "", "", ""];
    for (let i = 0; i < defaultRoles.length; i += 1) {
      const r = ws.addRow([defaultRoles[i], "", "", "", ""]);
      r.height = 24;
      r.getCell(1).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: ['"Chủ sở hữu,Lễ tân"'],
      };
      for (let c = 1; c <= 5; c += 1) {
        r.getCell(c).font = { size: 10, color: { argb: "FF17201B" } };
        r.getCell(c).border = this.thinBorder();
        r.getCell(c).alignment = { vertical: "middle" };
      }
    }
  }

  private buildRoomsSheet(workbook: ExcelJS.Workbook): void {
    const ws = workbook.addWorksheet(SHEET_ROOMS, {
      views: [{ showGridLines: true }],
    });

    ws.columns = [
      { width: 24 },
      { width: 12 },
      { width: 38 },
      { width: 14 },
      { width: 20 },
      { width: 16 },
    ];

    ws.mergeCells("A1:F1");
    const titleCell = ws.getCell("A1");
    titleCell.value = "4. LOẠI PHÒNG, SƠ ĐỒ PHÒNG VÀ GIÁ";
    titleCell.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF183E35" } };
    titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 28;

    ws.mergeCells("A2:F2");
    const noteCell = ws.getCell("A2");
    noteCell.value =
      "Hỗ trợ nhập danh sách phẩy (201, 202, 203, 205) hoặc dải liên tiếp (301-306). Mỗi dòng nên nhập 1 tầng; nếu nhập nhiều tầng (2, 3, 4), hệ thống sẽ tự tách theo số phòng. Dòng bắt đầu bằng 'VD:' sẽ tự bỏ qua.";
    noteCell.font = { italic: true, size: 10, color: { argb: "FF183E35" } };
    noteCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDF5F2" } };
    noteCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(2).height = 22;

    const headerRow = ws.addRow([
      "Loại phòng (*)",
      "Tầng",
      "Số hiệu các phòng (*)",
      "Số lượng",
      "Giá / đêm (VNĐ)",
      "Sức chứa tối đa",
    ]);
    this.styleTableHeader(headerRow);

    const exampleRows: Array<[string, string, string, number, number, number]> = [
      ["VD: Phòng đôi", "2", "201, 202, 203, 205", 4, 450000, 2],
      ["VD: Phòng gia đình", "3", "301-304", 4, 650000, 4],
    ];

    for (const ex of exampleRows) {
      const r = ws.addRow(ex);
      r.height = 22;
      r.getCell(5).numFmt = "#,##0";
      r.eachCell((cell) => {
        cell.font = { italic: true, size: 10, color: { argb: "FF6B7280" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF9FAFB" } };
        cell.border = this.thinBorder();
      });
    }

    // Add 25 ready-to-fill blank rows
    for (let i = 0; i < 25; i += 1) {
      const r = ws.addRow(["", "", "", null, null, null]);
      r.height = 24;
      r.getCell(5).numFmt = "#,##0";
      for (let c = 1; c <= 6; c += 1) {
        r.getCell(c).font = { size: 10, color: { argb: "FF17201B" } };
        r.getCell(c).border = this.thinBorder();
        r.getCell(c).alignment = { vertical: "middle" };
      }
    }
  }

  private styleTableHeader(row: ExcelJS.Row): void {
    row.height = 26;
    row.eachCell((cell) => {
      cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24473D" } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = this.thinBorder();
    });
  }

  private thinBorder(): Partial<ExcelJS.Borders> {
    const side: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FFD1DDD7" } };
    return { top: side, left: side, bottom: side, right: side };
  }
}
