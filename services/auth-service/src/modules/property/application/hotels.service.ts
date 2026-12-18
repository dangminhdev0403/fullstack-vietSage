import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { HotelFeatureStatus, HotelStatus, Prisma } from "@prisma/client";
import { CANONICAL_HOTEL_FEATURE_KEYS } from "../../../common/config/hotel-features.registry";
import { AppLogger } from "../../../common/logging/app-logger.service";
import { CodesService } from "../../codes/codes-public";
import { HotelAccessService } from "./hotel-access.service";
import { HotelCoreRepository } from "../infrastructure/repositories/hotel-core.repository";
import type { HotelDetailRow } from "../infrastructure/repositories/hotel-repository.types";
import type {
  CreateHotelBodyInput,
  ListHotelsQueryInput,
  UpdateHotelBodyInput,
} from "../domain/schemas/hotel.schema";
import { GoogleSheetsServiceCatalogSyncService } from "../infrastructure/imports/google-sheets-service-catalog-sync.service";
import { resolveTimeZone } from "../../../common/time/vietnam-temporal";

@Injectable()
export class HotelsService {
  constructor(
    private readonly hotelCoreRepository: HotelCoreRepository,
    private readonly codesService: CodesService,
    private readonly hotelAccessService: HotelAccessService,
    private readonly googleSheetsSyncService: GoogleSheetsServiceCatalogSyncService,
    private readonly logger: AppLogger = new AppLogger(),
  ) {}
  async createHotel(actorUserId: string, activeRoleId: string, dto: CreateHotelBodyInput) {
    const actor = await this.hotelAccessService.loadActorContext(actorUserId, activeRoleId);

    if (actor.isTenantOwner) {
      throw new ForbiddenException("TENANT_OWNER không thể tạo khách sạn");
    }

    const tenantId = await this.hotelAccessService.resolveTenantId(actor, dto.tenantId);
    await this.hotelAccessService.assertTenantExists(tenantId);
    const tenantHotel = await this.hotelCoreRepository.findHotelByTenantId(tenantId);
    if (tenantHotel) {
      throw new ConflictException(`Tenant đã có khách sạn ${tenantHotel.name}`);
    }

    if (dto.googleSheetUrl) {
      if (!actor.isSuperAdmin) {
        throw new ForbiddenException(
          "Chỉ quản trị viên nền tảng được cấu hình Google Sheets cho khách sạn",
        );
      }
      const existingHotel = await this.hotelCoreRepository.findHotelByGoogleSheetId(
        dto.googleSheetUrl,
      );
      if (existingHotel) {
        throw new ConflictException(
          `Google Sheets này đã được gán cho khách sạn ${existingHotel.name}`,
        );
      }
      await this.googleSheetsSyncService.validateSpreadsheet(dto.googleSheetUrl);
    }

    const hotelCode = await this.codesService.generateEntityCode("HOTEL");

    let hotel: HotelDetailRow;
    try {
      hotel = await this.hotelCoreRepository.createHotel({
        tenant: { connect: { id: tenantId } },
        name: dto.name.trim(),
        code: hotelCode,
        timezone: resolveTimeZone(dto.timezone),
        brandSettings: dto.brandSettings as Prisma.InputJsonValue | undefined,
        googleSheetId: dto.googleSheetUrl,
        status: HotelStatus.ACTIVE,
        featureEntitlements: {
          create: CANONICAL_HOTEL_FEATURE_KEYS.map((featureKey) => ({
            featureKey,
            status: HotelFeatureStatus.DISABLED,
          })),
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002" &&
        String(error.meta?.target).includes("tenantId")
      ) {
        throw new ConflictException("Tenant đã có khách sạn");
      }
      throw error;
    }

    this.logBusinessEvent("Hotel created", "HOTEL_CREATED", "createHotel", {
      actorUserId,
      tenantId,
      hotelId: hotel.id,
      hotelCode: hotel.code,
    });
    return this.toHotelData(hotel);
  }

  async listHotels(actorUserId: string, activeRoleId: string, query: ListHotelsQueryInput) {
    const actor = await this.hotelAccessService.loadActorContext(actorUserId, activeRoleId);

    const canEnumerateAll = Boolean(actor.isSuperAdmin || actor.canEnumeratePlatformHotels);

    const tenantId = canEnumerateAll
      ? query.tenantId?.trim()
      : query.tenantId?.trim()
        ? await this.hotelAccessService.resolveTenantId(actor, query.tenantId)
        : actor.tenantIds.size === 1
          ? Array.from(actor.tenantIds)[0]
          : undefined;

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.HotelWhereInput = {
      ...(tenantId
        ? { tenantId }
        : canEnumerateAll
          ? {}
          : { tenantId: { in: Array.from(actor.tenantIds) } }),
      ...(!canEnumerateAll && actor.requiresHotelAssignment
        ? { id: { in: Array.from(actor.assignedHotelIds ?? []) } }
        : {}),
      status: HotelStatus.ACTIVE,
    };

    const q = query.q?.trim();
    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { code: { contains: q, mode: "insensitive" } },
      ];
    }

    const [total, rows] = await this.hotelCoreRepository.listHotels(
      where,
      (page - 1) * limit,
      limit,
    );
    return { page, limit, total, items: rows.map((row) => this.toHotelData(row)) };
  }

  async getHotel(actorUserId: string, activeRoleId: string, hotelId: string) {
    const hotel = await this.hotelAccessService.assertHotelAccess(
      actorUserId,
      activeRoleId,
      hotelId,
    );
    return this.toHotelData(hotel);
  }

  async updateHotel(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    dto: UpdateHotelBodyInput,
  ) {
    const actor = await this.hotelAccessService.loadActorContext(actorUserId, activeRoleId);
    await this.hotelAccessService.assertHotelAccess(actorUserId, activeRoleId, hotelId);

    if (actor.isTenantOwner && dto.status !== undefined) {
      throw new ForbiddenException("TENANT_OWNER không thể thay đổi trạng thái khách sạn");
    }

    if (dto.googleSheetUrl !== undefined && !actor.isSuperAdmin) {
      throw new ForbiddenException(
        "Chỉ quản trị viên nền tảng được cấu hình Google Sheets cho khách sạn",
      );
    }

    if (dto.googleSheetUrl) {
      const existingHotel = await this.hotelCoreRepository.findHotelByGoogleSheetId(
        dto.googleSheetUrl,
      );
      if (existingHotel && existingHotel.id !== hotelId) {
        throw new ConflictException(
          `Google Sheets này đã được gán cho khách sạn ${existingHotel.name}`,
        );
      }
      await this.googleSheetsSyncService.validateSpreadsheet(dto.googleSheetUrl);
    }

    const normalizedHotlinePhone =
      dto.hotlinePhone === undefined ? undefined : dto.hotlinePhone?.trim() || null;
    const normalizedProvince =
      dto.province === undefined ? undefined : dto.province?.trim() || null;
    const normalizedArea = dto.area === undefined ? undefined : dto.area?.trim() || null;

    const data = {
      name: dto.name?.trim(),
      timezone: dto.timezone !== undefined ? resolveTimeZone(dto.timezone) : undefined,
      brandSettings:
        dto.brandSettings === null
          ? Prisma.JsonNull
          : (dto.brandSettings as Prisma.InputJsonValue | undefined),
      status: dto.status,
      province: normalizedProvince,
      area: normalizedArea,
      hotlinePhone: normalizedHotlinePhone,
      googleSheetId: dto.googleSheetUrl === null ? null : dto.googleSheetUrl,
      googleMapsUrl: dto.googleMapsUrl,
      latitude: dto.latitude,
      longitude: dto.longitude,
      locationAccuracyMeters: dto.locationAccuracyMeters,
      locationSource: dto.locationSource,
      locationVerifiedAt:
        dto.latitude === undefined ? undefined : dto.latitude === null ? null : new Date(),
    } satisfies Prisma.HotelUpdateInput;

    if (actor.isTenantOwner) {
      const hotel = await this.hotelCoreRepository.updateHotelScoped(
        hotelId,
        Array.from(actor.tenantIds),
        data,
      );
      if (!hotel) {
        throw new NotFoundException("Không tìm thấy khách sạn");
      }

      return this.toHotelData(hotel);
    }

    const hotel = await this.hotelCoreRepository.updateHotel(hotelId, data);

    this.logBusinessEvent("Hotel updated", "HOTEL_UPDATED", "updateHotel", {
      actorUserId,
      hotelId,
      changedFields: Object.keys(data).filter(
        (key) => data[key as keyof typeof data] !== undefined,
      ),
    });
    return this.toHotelData(hotel);
  }

  private async assertResetAccess(actorUserId: string, activeRoleId: string, hotelId: string) {
    const { actor } = await this.hotelAccessService.assertHotelAccessWithActor(
      actorUserId,
      activeRoleId,
      hotelId,
    );
    if (!actor.roleCodes.has("SUPER_ADMIN")) {
      throw new ForbiddenException(
        "Chỉ quản trị viên cấp cao mới có quyền thiết lập lại dữ liệu vận hành",
      );
    }
  }

  async resetOperationalData(actorUserId: string, activeRoleId: string, hotelId: string) {
    await this.assertResetAccess(actorUserId, activeRoleId, hotelId);
    const result = await this.hotelCoreRepository.resetHotelOperationalData(hotelId, {
      unlimited: true,
      actorUserId,
    });

    this.logBusinessEvent(
      "Đã thiết lập lại dữ liệu vận hành khách sạn",
      "HOTEL_OPERATIONAL_DATA_RESET",
      "resetOperationalData",
      {
        actorUserId,
        activeRoleId,
        hotelId,
        operationalResetCount: result.operationalResetCount,
        remainingResets: result.remainingResets,
      },
    );

    return {
      hotelId,
      operationalResetCount: result.operationalResetCount,
      remainingResets: 999,
      message: "Thiết lập lại dữ liệu vận hành thành công.",
    };
  }

  async listResetBackups(actorUserId: string, activeRoleId: string, hotelId: string) {
    await this.assertResetAccess(actorUserId, activeRoleId, hotelId);
    const backups = await this.hotelCoreRepository.listResetBackups(hotelId);
    this.logBusinessEvent(
      "Đã xem danh sách bản sao dữ liệu vận hành",
      "HOTEL_RESET_BACKUPS_LISTED",
      "listResetBackups",
      { actorUserId, activeRoleId, hotelId },
    );
    return backups;
  }

  async restoreResetBackup(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    backupId: string,
  ) {
    await this.assertResetAccess(actorUserId, activeRoleId, hotelId);
    const result = await this.hotelCoreRepository.restoreResetBackup(
      hotelId,
      backupId,
      actorUserId,
    );
    this.logBusinessEvent(
      "Đã khôi phục dữ liệu vận hành",
      "HOTEL_RESET_BACKUP_RESTORED",
      "restoreResetBackup",
      { actorUserId, activeRoleId, hotelId, backupId },
    );
    return result;
  }

  async deleteResetBackup(
    actorUserId: string,
    activeRoleId: string,
    hotelId: string,
    backupId: string,
  ) {
    await this.assertResetAccess(actorUserId, activeRoleId, hotelId);
    const result = await this.hotelCoreRepository.deleteResetBackup(hotelId, backupId, actorUserId);
    this.logBusinessEvent(
      "Đã xóa vĩnh viễn bản sao dữ liệu vận hành",
      "HOTEL_RESET_BACKUP_DELETED",
      "deleteResetBackup",
      { actorUserId, activeRoleId, hotelId, backupId },
    );
    return result;
  }

  private logBusinessEvent(
    message: string,
    event: string,
    operation: string,
    metadata: Record<string, unknown>,
  ): void {
    this.logger.info(message, {
      module: "hotels",
      service: "HotelsService",
      operation,
      event,
      ...metadata,
    });
  }

  private toHotelData(row: HotelDetailRow) {
    return {
      id: row.id,
      tenantId: row.tenantId,
      name: row.name,
      code: row.code,
      timezone: resolveTimeZone(row.timezone),
      status: row.status,
      province: row.province ?? null,
      area: row.area ?? null,
      hotlinePhone: row.hotlinePhone ?? null,
      brandSettings: row.brandSettings,
      googleSheetId: row.googleSheetId,
      googleMapsUrl: row.googleMapsUrl,
      latitude: row.latitude,
      longitude: row.longitude,
      locationAccuracyMeters: row.locationAccuracyMeters,
      locationSource: row.locationSource,
      locationVerifiedAt: row.locationVerifiedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      tenant: row.tenant,
    };
  }
}
