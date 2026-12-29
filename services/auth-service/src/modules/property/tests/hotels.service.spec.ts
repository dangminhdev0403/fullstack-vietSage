import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import {
  CategoryPriceUpdateMode,
  GuestRequestPriority,
  GuestRequestStatus,
  HotelFeatureStatus,
  RoomBlockKind,
  RoomQRCodeStatus,
  RoomStatus,
  ServiceCatalogStatus,
} from "@prisma/client";
import { HotelRequestsService } from "../../guest-operations/application/hotel-requests.service";
import { HotelRoomsService } from "../application/hotel-rooms.service";
import { HotelServicesService } from "../application/hotel-services.service";
import { HotelsService } from "../application/hotels.service";

function createRepository(overrides: Record<string, jest.Mock> = {}) {
  return {
    findActorById: jest.fn().mockResolvedValue({
      id: "actor-1",
      userRoles: [{ role: { code: "HOTEL_MANAGER" } }],
      tenantUsers: [{ tenantId: "tenant-1" }],
    }),
    findHotelById: jest.fn().mockResolvedValue({
      id: "hotel-1",
      tenantId: "tenant-1",
      name: "Hotel",
      code: "hotel",
    }),
    findServiceCategoryInHotel: jest.fn().mockResolvedValue({ id: "category-1" }),
    getServiceCategoryTelegramGroup: jest.fn().mockResolvedValue(null),
    findServiceItemInHotel: jest.fn().mockResolvedValue({ id: "item-1" }),
    findTenantById: jest.fn().mockResolvedValue({ id: "tenant-1" }),
    findHotelByTenantId: jest.fn().mockResolvedValue(null),
    createHotel: jest.fn().mockImplementation((input) => ({
      id: "hotel-1",
      tenantId: input.tenant.connect.id,
      tenant: { id: input.tenant.connect.id },
      ...input,
    })),
    createRoomWithQr: jest.fn().mockImplementation((input) => ({
      id: "room-1",
      hotelId: input.hotelId,
      code: input.code,
      roomNumber: input.roomNumber,
      floor: input.floor,
      type: input.type,
      price: input.price,
      status: "AVAILABLE",
      createdAt: new Date("2026-06-04T00:00:00.000Z"),
      updatedAt: new Date("2026-06-04T00:00:00.000Z"),
      qrCodes: [],
      guestStays: [],
    })),
    listHotels: jest.fn().mockResolvedValue([0, []]),
    updateRoomInHotel: jest.fn().mockImplementation((_hotelId, roomId, data) => ({
      id: roomId,
      hotelId: "hotel-1",
      code: "VSH_ROOM_0001",
      roomNumber: data.roomNumber ?? "101",
      floor: data.floor ?? "1",
      type: data.type ?? "Deluxe",
      price: data.price ?? 900000,
      status: data.status ?? "AVAILABLE",
      createdAt: new Date("2026-06-04T00:00:00.000Z"),
      updatedAt: new Date("2026-06-04T00:00:00.000Z"),
      qrCodes: [],
      guestStays: [],
    })),
    findRoomInHotel: jest.fn().mockResolvedValue({
      id: "room-1",
      hotelId: "hotel-1",
      status: "AVAILABLE",
      guestStays: [],
    }),
    resolveRoomType: jest
      .fn()
      .mockImplementation((_hotelId, input) =>
        Promise.resolve({ id: input.roomTypeId ?? "catalog-suite", name: input.type ?? "Suite" }),
      ),
    rotateQr: jest.fn().mockImplementation((input) => ({
      id: "qr-1",
      hotelId: input.hotelId,
      roomId: input.roomId,
      publicCode: input.publicCode,
      status: RoomQRCodeStatus.INACTIVE,
      version: 2,
      activatedAt: null,
      deactivatedAt: null,
      expiresAt: null,
      revokedAt: null,
      createdAt: new Date("2026-06-04T00:00:00.000Z"),
      updatedAt: new Date("2026-06-04T00:00:00.000Z"),
    })),
    createStay: jest.fn().mockImplementation(async (input) => ({
      id: "stay-1",
      hotelId: input.hotelId,
      roomId: input.roomId,
      reservationCode: await input.generateReservationCode({ $transaction: "tx" }),
      guestDisplayName: input.guestDisplayName,
      guestPhone: input.guestPhone ?? null,
      status: "RESERVED",
      plannedCheckInAt: input.plannedCheckInAt,
      plannedCheckOutAt: input.plannedCheckOutAt,
      checkedInAt: null,
      activatedAt: null,
      checkedOutAt: null,
      accessCodeExpiresAt: null,
      createdAt: new Date("2026-06-04T00:00:00.000Z"),
      updatedAt: new Date("2026-06-04T00:00:00.000Z"),
    })),
    updateHotel: jest.fn().mockImplementation((hotelId, data) => ({
      id: hotelId,
      tenantId: "tenant-1",
      tenant: { id: "tenant-1" },
      name: data.name ?? "Hotel",
      code: "hotel",
      timezone: data.timezone ?? "Asia/Ho_Chi_Minh",
      brandSettings: data.brandSettings,
      status: data.status ?? "ACTIVE",
      createdAt: new Date("2026-06-04T00:00:00.000Z"),
      updatedAt: new Date("2026-06-04T00:00:00.000Z"),
    })),
    updateHotelScoped: jest.fn().mockImplementation((hotelId, tenantIds, data) => ({
      id: hotelId,
      tenantId: tenantIds[0] ?? "tenant-1",
      tenant: { id: tenantIds[0] ?? "tenant-1" },
      name: data.name ?? "Hotel",
      code: "hotel",
      timezone: data.timezone ?? "Asia/Ho_Chi_Minh",
      brandSettings: data.brandSettings,
      status: data.status ?? "ACTIVE",
      createdAt: new Date("2026-06-04T00:00:00.000Z"),
      updatedAt: new Date("2026-06-04T00:00:00.000Z"),
    })),
    findHotelByGoogleSheetId: jest.fn().mockResolvedValue(null),
    createServiceCategory: jest.fn().mockImplementation((input) => ({
      id: "category-1",
      description: null,
      defaultPrice: input.defaultPrice,
      currency: input.currency ?? "VND",
      sortOrder: input.sortOrder ?? 0,
      status: input.status ?? ServiceCatalogStatus.ACTIVE,
      createdAt: new Date("2026-06-04T00:00:00.000Z"),
      updatedAt: new Date("2026-06-04T00:00:00.000Z"),
      ...input,
    })),
    updateServiceCategory: jest.fn().mockImplementation((input) => ({
      id: input.categoryId,
      hotelId: input.hotelId,
      ...input.data,
    })),
    createServiceItem: jest.fn().mockImplementation((input) => ({
      ...input,
      id: "item-1",
      description: input.description ?? null,
      priceOverride: input.priceOverride ?? null,
      metadata: input.metadata ?? null,
      sortOrder: input.sortOrder ?? 0,
      status: input.status ?? ServiceCatalogStatus.ACTIVE,
      createdAt: new Date("2026-06-04T00:00:00.000Z"),
      updatedAt: new Date("2026-06-04T00:00:00.000Z"),
      category: {
        id: input.categoryId,
        name: "Dining",
        status: ServiceCatalogStatus.ACTIVE,
        defaultPrice: 100000,
        currency: "VND",
      },
    })),
    listServiceCategories: jest.fn().mockResolvedValue([1, [{ id: "category-1" }]]),
    listRequests: jest.fn().mockResolvedValue([0, []]),
    countRequests: jest.fn().mockResolvedValue(0),
    summarizeRequests: jest.fn().mockResolvedValue({ total: 0, statuses: [] }),
    listServiceItems: jest.fn().mockResolvedValue([
      1,
      [
        {
          id: "item-1",
          hotelId: "hotel-1",
          categoryId: "category-1",
          name: "Pho",
          description: null,
          priceOverride: null,
          metadata: null,
          sortOrder: 0,
          status: ServiceCatalogStatus.ACTIVE,
          createdAt: new Date("2026-06-04T00:00:00.000Z"),
          updatedAt: new Date("2026-06-04T00:00:00.000Z"),
          category: {
            id: "category-1",
            name: "Dining",
            status: ServiceCatalogStatus.ACTIVE,
            defaultPrice: 100000,
            currency: "VND",
          },
        },
      ],
    ]),
    findRequestInHotel: jest.fn().mockResolvedValue({
      id: "request-1",
      hotelId: "hotel-1",
      status: GuestRequestStatus.PENDING,
    }),
    findRequestDetailInHotel: jest.fn().mockResolvedValue({ id: "request-1", events: [] }),
    findAssignableStaffInTenant: jest.fn().mockResolvedValue({ id: "staff-1" }),
    updateRequestAssignment: jest.fn().mockImplementation((input) => ({
      id: input.requestId,
      hotelId: input.hotelId,
      roomId: "room-1",
      stayId: "stay-1",
      sessionId: null,
      serviceItemId: null,
      assignedToUserId: input.assignedToUserId,
      status: GuestRequestStatus.PENDING,
      priority: GuestRequestPriority.NORMAL,
      title: "Request",
      description: null,
      metadata: null,
      quantity: 1,
      createdAt: new Date("2026-06-21T09:47:17.042Z"),
      updatedAt: new Date("2026-06-21T09:47:17.042Z"),
      completedAt: null,
      cancelledAt: null,
      room: { id: "room-1", roomNumber: "402" },
      stay: { id: "stay-1", reservationCode: "RSV-1", guestDisplayName: "Jane Guest" },
      assignedTo: null,
      serviceItem: null,
      session: null,
      events: [],
    })),
    createRequestEvent: jest.fn().mockImplementation((input) => ({ id: "event-1", ...input })),
    updateRequestStatus: jest
      .fn()
      .mockImplementation((input) => ({ id: input.requestId, ...input })),
    findPriorityAlertInputs: jest.fn().mockResolvedValue({
      reservations: [],
      reservedStays: [],
      activeStays: [],
      operationalRooms: [],
    }),
    listActiveRoomBlocks: jest.fn().mockResolvedValue([]),
    createRoomBlock: jest.fn().mockImplementation(async (input) => ({
      id: "block-1",
      hotelId: input.hotelId,
      roomId: input.roomId,
      kind: input.kind,
      startAt: input.startAt,
      endAt: input.endAt,
      reason: input.reason ?? null,
      createdByUserId: input.actorUserId,
      releasedAt: null,
      releasedByUserId: null,
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    })),
    releaseRoomBlock: jest.fn().mockImplementation(async (_hotelId, roomId, blockId) => ({
      id: blockId,
      roomId,
      startAt: new Date("2026-12-06T07:00:00.000Z"),
      endAt: new Date("2026-12-06T09:00:00.000Z"),
      releasedAt: new Date("2026-12-06T08:00:00.000Z"),
    })),
    ...overrides,
  };
}

function createCodesService(overrides: Record<string, jest.Mock> = {}) {
  return {
    generateEntityCode: jest.fn().mockResolvedValue("VSH_HOTEL_0001"),
    ...overrides,
  };
}

function createAccessService(repository: ReturnType<typeof createRepository>, overrides = {}) {
  const actor = {
    userId: "actor-1",
    roleCodes: new Set(["HOTEL_MANAGER"]),
    tenantIds: new Set(["tenant-1"]),
    isSuperAdmin: false,
    isTenantOwner: false,
  };

  return {
    loadActorContext: jest.fn().mockResolvedValue(actor),
    rejectTenantOwnerTenantHint: jest.fn(),
    resolveTenantId: jest.fn().mockImplementation(async (_actor, tenantHint?: string) => {
      if (tenantHint) {
        return tenantHint;
      }

      return "tenant-1";
    }),
    assertTenantExists: jest.fn().mockResolvedValue(undefined),
    assertHotelAccess: jest
      .fn()
      .mockImplementation(async (_actorUserId: string, hotelId: string) => {
        const hotel = await repository.findHotelById(hotelId);
        if (!hotel) {
          throw new NotFoundException("Không tìm thấy khách sạn");
        }

        if (hotel.tenantId !== "tenant-1") {
          throw new ForbiddenException("Bạn không thể truy cập khách sạn này");
        }

        return hotel;
      }),
    ...overrides,
  };
}

function createService(
  repository: ReturnType<typeof createRepository>,
  codesService = createCodesService(),
  accessService = createAccessService(repository),
) {
  const googleSheetsSyncService = {
    validateSpreadsheet: jest.fn().mockResolvedValue(undefined),
  };
  const hotelsService = new HotelsService(
    repository as never,
    codesService as never,
    accessService as never,
    googleSheetsSyncService as never,
  );
  const hotelRoomsService = new HotelRoomsService(
    repository as never,
    codesService as never,
    accessService as never,
  );
  const hotelServicesService = new HotelServicesService(
    repository as never,
    accessService as never,
  );
  const hotelRequestsService = new HotelRequestsService(
    repository as never,
    accessService as never,
  );

  return {
    createHotel: hotelsService.createHotel.bind(hotelsService),
    listHotels: hotelsService.listHotels.bind(hotelsService),
    getHotel: hotelsService.getHotel.bind(hotelsService),
    updateHotel: hotelsService.updateHotel.bind(hotelsService),
    googleSheetsSyncService,
    createRoom: hotelRoomsService.createRoom.bind(hotelRoomsService),
    createRooms: hotelRoomsService.createRooms.bind(hotelRoomsService),
    listRooms: hotelRoomsService.listRooms.bind(hotelRoomsService),
    updateRoom: hotelRoomsService.updateRoom.bind(hotelRoomsService),
    updateRoomStatus: hotelRoomsService.updateRoomStatus.bind(hotelRoomsService),
    confirmRoomReady: hotelRoomsService.confirmRoomReady.bind(hotelRoomsService),
    listRoomBlocks: hotelRoomsService.listRoomBlocks.bind(hotelRoomsService),
    createRoomBlock: hotelRoomsService.createRoomBlock.bind(hotelRoomsService),
    releaseRoomBlock: hotelRoomsService.releaseRoomBlock.bind(hotelRoomsService),
    createStay: hotelRoomsService.createStay.bind(hotelRoomsService),
    checkInStay: hotelRoomsService.checkInStay.bind(hotelRoomsService),
    createAndCheckInStay: hotelRoomsService.createAndCheckInStay.bind(hotelRoomsService),
    checkOutStay: hotelRoomsService.checkOutStay.bind(hotelRoomsService),
    rotateQr: hotelRoomsService.rotateQr.bind(hotelRoomsService),
    activateQr: hotelRoomsService.activateQr.bind(hotelRoomsService),
    deactivateQr: hotelRoomsService.deactivateQr.bind(hotelRoomsService),
    listPriorityAlerts: hotelRoomsService.listPriorityAlerts.bind(hotelRoomsService),
    listServiceCategories: hotelServicesService.listServiceCategories.bind(hotelServicesService),
    createServiceCategory: hotelServicesService.createServiceCategory.bind(hotelServicesService),
    updateServiceCategory: hotelServicesService.updateServiceCategory.bind(hotelServicesService),
    listServiceItems: hotelServicesService.listServiceItems.bind(hotelServicesService),
    createServiceItem: hotelServicesService.createServiceItem.bind(hotelServicesService),
    updateServiceItem: hotelServicesService.updateServiceItem.bind(hotelServicesService),
    listRequests: hotelRequestsService.listRequests.bind(hotelRequestsService),
    getRequestsSummary: hotelRequestsService.getRequestsSummary.bind(hotelRequestsService),
    getRequestDetail: hotelRequestsService.getRequestDetail.bind(hotelRequestsService),
    updateRequestStatus: hotelRequestsService.updateRequestStatus.bind(hotelRequestsService),
    updateRequestAssignment:
      hotelRequestsService.updateRequestAssignment.bind(hotelRequestsService),
    createRequestEvent: hotelRequestsService.createRequestEvent.bind(hotelRequestsService),
  };
}

describe("HotelsService", () => {
  it("tạo khách sạn với mã được sinh tự động", async () => {
    const repository = createRepository();
    const codesService = createCodesService();
    const service = createService(repository, codesService);

    await service.createHotel("actor-1", "active-role", {
      tenantId: "tenant-1",
      name: "Riverside Hotel",
    });

    expect(codesService.generateEntityCode).toHaveBeenCalledWith("HOTEL");
    expect(repository.createHotel).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Riverside Hotel",
        code: "VSH_HOTEL_0001",
        featureEntitlements: {
          create: [
            {
              featureKey: "guest.ai_floating_chat",
              status: HotelFeatureStatus.DISABLED,
            },
            {
              featureKey: "frontdesk.hn2n_cccd_scanner",
              status: HotelFeatureStatus.DISABLED,
            },
            {
              featureKey: "frontdesk.camera_integration",
              status: HotelFeatureStatus.DISABLED,
            },
            {
              featureKey: "hotel.channel_manager",
              status: HotelFeatureStatus.DISABLED,
            },
            {
              featureKey: "hotel.breakfast_ordering",
              status: HotelFeatureStatus.DISABLED,
            },
          ],
        },
      }),
    );
  });

  it("từ chối TENANT_OWNER tạo khách sạn dù tenant thuộc phạm vi của họ", async () => {
    const repository = createRepository();
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "actor-1",
        roleCodes: new Set(["TENANT_OWNER"]),
        tenantIds: new Set(["tenant-1"]),
        isSuperAdmin: false,
        isTenantOwner: true,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);

    await expect(
      service.createHotel("actor-1", "active-role", {
        tenantId: "tenant-1",
        name: "Riverside Hotel",
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(repository.createHotel).not.toHaveBeenCalled();
  });

  it("từ chối tạo khách sạn thứ hai cho cùng tenant", async () => {
    const repository = createRepository({
      findHotelByTenantId: jest.fn().mockResolvedValue({
        id: "hotel-existing",
        name: "Hotel hiện tại",
      }),
    });
    const service = createService(repository, createCodesService());

    await expect(
      service.createHotel("actor-1", "active-role", {
        tenantId: "tenant-1",
        name: "Hotel thứ hai",
      }),
    ).rejects.toThrow("Tenant đã có khách sạn Hotel hiện tại");
    expect(repository.createHotel).not.toHaveBeenCalled();
  });

  it("kiểm tra Google Sheets tùy chọn trước khi tạo khách sạn", async () => {
    const repository = createRepository();
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "admin-1",
        roleCodes: new Set(["SUPER_ADMIN"]),
        tenantIds: new Set<string>(),
        isSuperAdmin: true,
        isTenantOwner: false,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);
    const spreadsheetId = "1Mnq_gk87qlCwXYOMTko4HeMdilOBd5KX_o8etN0SBLk";

    await service.createHotel("admin-1", "active-role", {
      tenantId: "tenant-1",
      name: "Riverside Hotel",
      googleSheetUrl: spreadsheetId,
    });

    expect(service.googleSheetsSyncService.validateSpreadsheet).toHaveBeenCalledWith(spreadsheetId);
    expect(repository.createHotel).toHaveBeenCalledWith(
      expect.objectContaining({ googleSheetId: spreadsheetId }),
    );
  });

  it("lấy chi tiết khách sạn khi người thực hiện có quyền truy cập", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await expect(service.getHotel("actor-1", "active-role", "hotel-1")).resolves.toMatchObject({
      id: "hotel-1",
      tenantId: "tenant-1",
      code: "hotel",
    });
  });

  it("cập nhật các trường hồ sơ khách sạn mà không thay đổi mã đã sinh", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.updateHotel("actor-1", "active-role", "hotel-1", {
      name: " Riverside Hotel ",
      timezone: "Asia/Ho_Chi_Minh",
      brandSettings: null,
    });

    expect(repository.updateHotel).toHaveBeenCalledWith("hotel-1", {
      name: "Riverside Hotel",
      timezone: "Asia/Ho_Chi_Minh",
      brandSettings: expect.any(Object),
      status: undefined,
      googleSheetId: undefined,
    });
  });

  it("validates and stores a hotel-scoped Google spreadsheet id", async () => {
    const repository = createRepository();
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "admin-1",
        roleCodes: new Set(["SUPER_ADMIN"]),
        tenantIds: new Set<string>(),
        isSuperAdmin: true,
        isTenantOwner: false,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);
    const spreadsheetId = "1Mnq_gk87qlCwXYOMTko4HeMdilOBd5KX_o8etN0SBLk";

    await service.updateHotel("actor-1", "active-role", "hotel-1", {
      googleSheetUrl: spreadsheetId,
    });

    expect(service.googleSheetsSyncService.validateSpreadsheet).toHaveBeenCalledWith(spreadsheetId);
    expect(repository.updateHotel).toHaveBeenCalledWith(
      "hotel-1",
      expect.objectContaining({ googleSheetId: spreadsheetId }),
    );
  });

  it("rejects Google Sheets configuration from a tenant actor", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await expect(
      service.updateHotel("actor-1", "active-role", "hotel-1", {
        googleSheetUrl: "1Mnq_gk87qlCwXYOMTko4HeMdilOBd5KX_o8etN0SBLk",
      }),
    ).rejects.toThrow("Chỉ quản trị viên nền tảng được cấu hình Google Sheets cho khách sạn");

    expect(service.googleSheetsSyncService.validateSpreadsheet).not.toHaveBeenCalled();
    expect(repository.updateHotel).not.toHaveBeenCalled();
  });

  it("không lọc danh sách khách sạn của super admin theo tenant khi không truyền tenantId", async () => {
    const repository = createRepository({
      findActorById: jest.fn().mockResolvedValue({
        id: "actor-1",
        userRoles: [{ role: { code: "SUPER_ADMIN" } }],
        tenantUsers: [{ tenantId: "root-tenant" }],
      }),
    });
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "actor-1",
        roleCodes: new Set(["SUPER_ADMIN"]),
        tenantIds: new Set(["root-tenant"]),
        isSuperAdmin: true,
        isTenantOwner: false,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);

    await service.listHotels("actor-1", "active-role", { limit: 100 });

    expect(repository.listHotels).toHaveBeenCalledWith({ status: "ACTIVE" }, 0, 100);
  });

  it("không lọc danh sách khách sạn của PLATFORM_FINANCE theo tenant khi không truyền tenantId dù thuộc nhiều tenant", async () => {
    const repository = createRepository({
      findActorById: jest.fn().mockResolvedValue({
        id: "actor-finance-1",
        userRoles: [{ role: { code: "PLATFORM_FINANCE" } }],
        tenantUsers: [{ tenantId: "tenant-1" }, { tenantId: "tenant-2" }],
      }),
    });
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "actor-finance-1",
        roleCodes: new Set(["PLATFORM_FINANCE"]),
        tenantIds: new Set(["tenant-1", "tenant-2"]),
        isSuperAdmin: false,
        canEnumeratePlatformHotels: true,
        isTenantOwner: false,
        requiresHotelAssignment: true,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);

    await service.listHotels("actor-finance-1", "active-role", { limit: 100 });

    expect(repository.listHotels).toHaveBeenCalledWith({ status: "ACTIVE" }, 0, 100);
  });

  it("tạo danh mục Dịch vụ khách sạn có thể truy cập", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await expect(
      service.createServiceCategory("actor-1", "active-role", "hotel-1", {
        name: "Dining",
        defaultPrice: 100000,
        sortOrder: 1,
      }),
    ).resolves.toMatchObject({
      hotelId: "hotel-1",
      name: "Dining",
      defaultPrice: 100000,
      sortOrder: 1,
    });
  });

  it("chặn quản lý khách sạn ngoài tenant của người thực hiện", async () => {
    const repository = createRepository({
      findHotelById: jest.fn().mockResolvedValue({ id: "hotel-2", tenantId: "tenant-2" }),
    });
    const service = createService(repository);

    await expect(
      service.listServiceCategories("actor-1", "active-role", "hotel-2", {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("mặc định chỉ liệt kê nhóm dịch vụ đang hoạt động", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.listServiceCategories("actor-1", "active-role", "hotel-1", {});

    expect(repository.listServiceCategories).toHaveBeenCalledWith(
      { hotelId: "hotel-1", status: ServiceCatalogStatus.ACTIVE },
      0,
      20,
    );
  });

  it("mặc định chỉ liệt kê dịch vụ đang hoạt động", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.listServiceItems("actor-1", "active-role", "hotel-1", {});

    expect(repository.listServiceItems).toHaveBeenCalledWith(
      { hotelId: "hotel-1", status: ServiceCatalogStatus.ACTIVE },
      0,
      20,
    );
  });

  it("yêu cầu danh mục của dịch vụ phải thuộc về khách sạn", async () => {
    const repository = createRepository({
      findServiceCategoryInHotel: jest.fn().mockResolvedValue(null),
    });
    const service = createService(repository);

    await expect(
      service.createServiceItem("actor-1", "active-role", "hotel-1", {
        categoryId: "missing-category",
        name: "Room cleanup",
        status: ServiceCatalogStatus.ACTIVE,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("cập nhật phân công yêu cầu và thêm sự kiện của nhân sự", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.updateRequestAssignment("actor-1", "active-role", "hotel-1", "request-1", {
      assignedToUserId: "staff-1",
      note: "Taking this",
    });

    expect(repository.findAssignableStaffInTenant).toHaveBeenCalledWith(
      "staff-1",
      "tenant-1",
      "hotel-1",
    );
    expect(repository.updateRequestAssignment).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-1",
        requestId: "request-1",
        actorUserId: "actor-1",
        assignedToUserId: "staff-1",
        note: "Taking this",
        tenantId: "tenant-1",
      }),
    );
  });

  it("từ chối phân công cho người dùng ngoài tenant của khách sạn", async () => {
    const repository = createRepository({
      findAssignableStaffInTenant: jest.fn().mockResolvedValue(null),
    });
    const service = createService(repository);

    await expect(
      service.updateRequestAssignment("actor-1", "active-role", "hotel-1", "request-1", {
        assignedToUserId: "staff-2",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("advances a legacy NEW request through the canonical lifecycle", async () => {
    const statuses = [
      GuestRequestStatus.PENDING,
      GuestRequestStatus.ACKNOWLEDGED,
      GuestRequestStatus.ACKNOWLEDGED,
    ];
    const requestRow = (status: GuestRequestStatus) => ({
      id: "request-1",
      status,
      priority: GuestRequestPriority.NORMAL,
      title: "Extra towels",
      description: null,
      quantity: 1,
      createdAt: new Date("2026-06-21T09:47:17.042Z"),
      room: { id: "room-1", roomNumber: "402" },
      stay: {
        id: "stay-1",
        reservationCode: "RSV-1",
        guestDisplayName: "Jane Guest",
        status: "ACTIVE",
        checkedOutAt: null,
      },
      assignedTo: null,
      serviceItem: null,
      session: null,
      events: [],
    });
    const repository = createRepository({
      findRequestInHotel: jest.fn().mockImplementation(() => requestRow(statuses.shift()!)),
      updateRequestStatus: jest.fn().mockImplementation((input) => requestRow(input.status)),
    });
    const service = createService(repository);

    for (const status of [
      GuestRequestStatus.ACKNOWLEDGED,
      GuestRequestStatus.ACKNOWLEDGED,
      GuestRequestStatus.COMPLETED,
    ] as const) {
      await expect(
        service.updateRequestStatus("actor-1", "active-role", "hotel-1", "request-1", { status }),
      ).resolves.toMatchObject({ status });
    }

    expect(repository.updateRequestStatus.mock.calls.map(([input]) => input.status)).toEqual([
      GuestRequestStatus.ACKNOWLEDGED,
      GuestRequestStatus.ACKNOWLEDGED,
      GuestRequestStatus.COMPLETED,
    ]);
  });

  it("rejects invalid canonical request transitions", async () => {
    const repository = createRepository({
      findRequestInHotel: jest.fn().mockResolvedValue({
        id: "request-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        status: GuestRequestStatus.COMPLETED,
      }),
    });
    const service = createService(repository);

    await expect(
      service.updateRequestStatus("actor-1", "active-role", "hotel-1", "request-1", {
        status: GuestRequestStatus.ACKNOWLEDGED,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.updateRequestStatus).not.toHaveBeenCalled();
  });

  it("maps staff request list to frontend DTOs without raw Prisma fields or events", async () => {
    const createdAt = new Date("2026-06-21T09:47:17.042Z");
    const updatedAt = new Date("2026-06-21T10:00:00.000Z");
    const repository = createRepository({
      listRequests: jest.fn().mockResolvedValue([
        1,
        [
          {
            id: "request-1",
            hotelId: "hotel-1",
            roomId: "room-1",
            stayId: "stay-1",
            sessionId: "session-1",
            serviceItemId: "item-1",
            assignedToUserId: "staff-1",
            status: GuestRequestStatus.PENDING,
            priority: GuestRequestPriority.URGENT,
            title: "Extra towels",
            description: "Two towels please",
            metadata: { internal: true },
            quantity: 2,
            createdAt,
            updatedAt,
            completedAt: null,
            cancelledAt: null,
            room: { id: "room-1", roomNumber: "402" },
            stay: {
              id: "stay-1",
              reservationCode: "RSV-1",
              guestDisplayName: "Jane Guest",
            },
            assignedTo: {
              id: "staff-1",
              fullName: "Minh Staff",
              email: "minh@example.com",
            },
            serviceItem: {
              id: "item-1",
              name: "Extra towels",
              priceOverride: null,
              category: {
                id: "category-1",
                name: "Housekeeping",
                defaultPrice: 0,
                currency: "VND",
              },
            },
            events: [{ note: "We received your request" }],
          },
        ],
      ]),
    });
    const service = createService(repository);

    const response = await service.listRequests("actor-1", "active-role", "hotel-1", {
      page: 1,
      limit: 20,
    });

    const expectedItem = {
      id: "request-1",
      displayName: "Extra towels",
      status: GuestRequestStatus.PENDING,
      priority: GuestRequestPriority.URGENT,
      isOverdue: expect.any(Boolean),
      ackDeadlineAt: expect.any(String),
      quantity: 2,
      description: "Two towels please",
      latestNote: "We received your request",
      createdAt: "2026-06-21T09:47:17.042Z",
      roomNumber: "402",
      guestName: "Jane Guest",
      categoryName: "Housekeeping",
      assignedToName: null,
      actions: ["ACCEPT", "REJECT", "CANCEL"],
      checkedOutAt: null,
      stayStatus: null,
    };

    expect(response).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      items: [expectedItem],
      groups: {
        active: { total: 1, items: [expectedItem] },
        completed: { total: 0, items: [] },
      },
    });
    expect(response.items[0]).not.toHaveProperty("hotelId");
    expect(response.items[0]).not.toHaveProperty("roomId");
    expect(response.items[0]).not.toHaveProperty("stayId");
    expect(response.items[0]).not.toHaveProperty("sessionId");
    expect(response.items[0]).not.toHaveProperty("type");
    expect(response.items[0]).not.toHaveProperty("metadata");
    expect(response.items[0]).not.toHaveProperty("serviceItemId");
    expect(response.items[0]).not.toHaveProperty("assignedToUserId");
    expect(response.items[0]).not.toHaveProperty("completedAt");
    expect(response.items[0]).not.toHaveProperty("cancelledAt");
    expect(response.items[0]).not.toHaveProperty("events");
    expect(response.items[0]).not.toHaveProperty("updatedAt");
    expect(response.items[0]).not.toHaveProperty("room");
    expect(response.items[0]).not.toHaveProperty("guest");
    expect(response.items[0]).not.toHaveProperty("service");
    expect(response.items[0]).not.toHaveProperty("assignedTo");
    expect(response.items[0]).not.toHaveProperty("canAccept");
    expect(response.items[0]).not.toHaveProperty("canStart");
    expect(response.items[0]).not.toHaveProperty("canComplete");
    expect(response.items[0]).not.toHaveProperty("canCancel");
    expect(response.items[0]).not.toHaveProperty("canFail");
  });

  it("filters staff request list by room number", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.listRequests("actor-1", "active-role", "hotel-1", { roomNumber: "402" });

    expect(repository.listRequests).toHaveBeenCalledWith(
      {
        hotelId: "hotel-1",
        room: { is: { roomNumber: "402" } },
        status: {
          in: [GuestRequestStatus.PENDING, GuestRequestStatus.ACKNOWLEDGED],
        },
        stay: {
          is: {
            checkedOutAt: null,
            status: { in: ["CHECKED_IN", "ACTIVE"] },
          },
        },
      },
      0,
      20,
      { sortBy: undefined, sortDirection: undefined },
    );
  });

  it("filters staff request list by priority", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.listRequests("actor-1", "active-role", "hotel-1", {
      priority: GuestRequestPriority.URGENT,
    });

    expect(repository.listRequests).toHaveBeenCalledWith(
      {
        hotelId: "hotel-1",
        priority: {
          in: [GuestRequestPriority.URGENT],
        },
        status: {
          in: [GuestRequestStatus.PENDING, GuestRequestStatus.ACKNOWLEDGED],
        },
        stay: {
          is: {
            checkedOutAt: null,
            status: { in: ["CHECKED_IN", "ACTIVE"] },
          },
        },
      },
      0,
      20,
      { sortBy: undefined, sortDirection: undefined },
    );
  });

  it("maps staff request list actions from request status", async () => {
    const createdAt = new Date("2026-06-21T09:47:17.042Z");
    const repository = createRepository({
      listRequests: jest.fn().mockResolvedValue([
        6,
        [
          GuestRequestStatus.PENDING,
          GuestRequestStatus.ACKNOWLEDGED,
          GuestRequestStatus.ACKNOWLEDGED,
          GuestRequestStatus.COMPLETED,
          GuestRequestStatus.CANCELLED,
          GuestRequestStatus.REJECTED,
        ].map((status, index) => ({
          id: `request-${index + 1}`,
          status,
          priority: GuestRequestPriority.NORMAL,
          title: `Request ${index + 1}`,
          description: null,
          quantity: 1,
          createdAt,
          updatedAt: createdAt,
          room: { id: "room-1", roomNumber: "402" },
          stay: { id: "stay-1", reservationCode: "RSV-1", guestDisplayName: "Jane Guest" },
          assignedTo: null,
          serviceItem: null,
          events: [],
        })),
      ]),
    });
    const service = createService(repository);

    const response = await service.listRequests("actor-1", "active-role", "hotel-1", {});

    expect(response.items.map((item) => item.actions)).toEqual([
      ["ACCEPT", "REJECT", "CANCEL"],
      ["COMPLETE", "REJECT", "CANCEL"],
      ["COMPLETE", "REJECT", "CANCEL"],
      [],
      [],
      [],
    ]);
  });

  it("returns only product-supported staff request priority values", async () => {
    const createdAt = new Date("2026-06-21T09:47:17.042Z");
    const repository = createRepository({
      listRequests: jest.fn().mockResolvedValue([
        2,
        [GuestRequestPriority.NORMAL, GuestRequestPriority.URGENT].map((priority, index) => ({
          id: `request-${index + 1}`,
          status: GuestRequestStatus.PENDING,
          priority,
          title: `Request ${index + 1}`,
          description: null,
          quantity: 1,
          createdAt,
          updatedAt: createdAt,
          room: { id: "room-1", roomNumber: "402" },
          stay: { id: "stay-1", reservationCode: "RSV-1", guestDisplayName: "Jane Guest" },
          assignedTo: null,
          serviceItem: null,
          events: [],
        })),
      ]),
    });
    const service = createService(repository);

    const response = await service.listRequests("actor-1", "active-role", "hotel-1", {});

    expect(response.items.map((item) => item.priority)).toEqual(["NORMAL", "URGENT"]);
  });

  it("summarizes staff requests by status with filters and zero-filled statuses", async () => {
    const repository = createRepository({
      summarizeRequests: jest.fn().mockResolvedValue({
        total: 5,
        statuses: [
          { status: GuestRequestStatus.PENDING, _count: { _all: 4 } },
          { status: GuestRequestStatus.CANCELLED, _count: { _all: 1 } },
        ],
      }),
    });
    const service = createService(repository);

    await expect(
      service.getRequestsSummary("actor-1", "active-role", "hotel-1", {
        roomNumber: "402",
        serviceItemId: "item-1",
        assignedToUserId: "staff-1",
      }),
    ).resolves.toEqual({
      total: 5,
      statuses: {
        PENDING: 4,
        ACKNOWLEDGED: 0,
        COMPLETED: 0,
        CANCELLED: 1,
        REJECTED: 0,
      },
    });
    expect(repository.summarizeRequests).toHaveBeenCalledWith({
      hotelId: "hotel-1",
      room: { is: { roomNumber: "402" } },
      serviceItemId: "item-1",
      assignedToUserId: "staff-1",
      stay: {
        is: {
          checkedOutAt: null,
          status: { in: ["CHECKED_IN", "ACTIVE"] },
        },
      },
    });
  });

  it("giới hạn danh sách khách sạn của TENANT_OWNER theo tất cả thành viên tenant đang hoạt động", async () => {
    const repository = createRepository();
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "actor-1",
        roleCodes: new Set(["TENANT_OWNER"]),
        tenantIds: new Set(["tenant-1", "tenant-2"]),
        isSuperAdmin: false,
        isTenantOwner: true,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);

    await service.listHotels("actor-1", "active-role", { page: 1, limit: 20 });

    expect(repository.listHotels).toHaveBeenCalledWith(
      { tenantId: { in: ["tenant-1", "tenant-2"] }, status: "ACTIVE" },
      0,
      20,
    );
  });

  it("giới hạn danh sách HOTEL_FRONTDESK theo active hotel assignments", async () => {
    const repository = createRepository();
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "frontdesk-1",
        roleCodes: new Set(["HOTEL_FRONTDESK"]),
        tenantIds: new Set(["tenant-1"]),
        assignedHotelIds: new Set(["hotel-1", "hotel-3"]),
        requiresHotelAssignment: true,
        isSuperAdmin: false,
        isTenantOwner: false,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);

    await service.listHotels("frontdesk-1", "frontdesk-role", { page: 1, limit: 20 });

    expect(repository.listHotels).toHaveBeenCalledWith(
      {
        id: { in: ["hotel-1", "hotel-3"] },
        tenantId: "tenant-1",
        status: "ACTIVE",
      },
      0,
      20,
    );
  });

  it("fail-closed danh sách HOTEL_MANAGER khi không có assignment", async () => {
    const repository = createRepository();
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "manager-1",
        roleCodes: new Set(["HOTEL_MANAGER"]),
        tenantIds: new Set(["tenant-1"]),
        assignedHotelIds: new Set(),
        requiresHotelAssignment: true,
        isSuperAdmin: false,
        isTenantOwner: false,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);

    await service.listHotels("manager-1", "manager-role", { page: 1, limit: 20 });

    expect(repository.listHotels).toHaveBeenCalledWith(
      { id: { in: [] }, tenantId: "tenant-1", status: "ACTIVE" },
      0,
      20,
    );
  });

  it("scopes a TENANT_OWNER hotel list to a validated tenant hint", async () => {
    const repository = createRepository();
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "actor-1",
        roleCodes: new Set(["TENANT_OWNER"]),
        tenantIds: new Set(["tenant-1"]),
        isSuperAdmin: false,
        isTenantOwner: true,
      }),
    });
    const service = createService(repository, createCodesService(), accessService);

    await service.listHotels("actor-1", "active-role", {
      tenantId: "tenant-1",
      page: 1,
      limit: 20,
    });

    expect(repository.listHotels).toHaveBeenCalledWith(
      { tenantId: "tenant-1", status: "ACTIVE" },
      0,
      20,
    );
  });

  it("trả về 403 khi TENANT_OWNER tạo khách sạn", async () => {
    const repository = createRepository();
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "actor-1",
        roleCodes: new Set(["TENANT_OWNER"]),
        tenantIds: new Set(["tenant-1"]),
        isSuperAdmin: false,
        isTenantOwner: true,
      }),
      resolveTenantId: jest
        .fn()
        .mockRejectedValue(new ForbiddenException("TENANT_OWNER không thể tạo khách sạn")),
    });
    const service = createService(repository, createCodesService(), accessService);

    await expect(
      service.createHotel("actor-1", "active-role", { name: "Riverside Hotel" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("cập nhật khách sạn của TENANT_OWNER bằng thao tác trong phạm vi tenant", async () => {
    const repository = createRepository({
      updateHotelScoped: jest.fn().mockResolvedValue({
        id: "hotel-1",
        tenantId: "tenant-2",
        tenant: { id: "tenant-2" },
        name: "Updated Hotel",
        code: "hotel",
        timezone: "Asia/Ho_Chi_Minh",
        brandSettings: null,
        status: "ACTIVE",
        createdAt: new Date("2026-06-04T00:00:00.000Z"),
        updatedAt: new Date("2026-06-04T00:00:00.000Z"),
      }),
    });
    const accessService = createAccessService(repository, {
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "actor-1",
        roleCodes: new Set(["TENANT_OWNER"]),
        tenantIds: new Set(["tenant-1", "tenant-2"]),
        isSuperAdmin: false,
        isTenantOwner: true,
      }),
      assertHotelAccess: jest.fn().mockResolvedValue({ id: "hotel-1", tenantId: "tenant-2" }),
    });
    const service = createService(repository, createCodesService(), accessService);

    await service.updateHotel("actor-1", "active-role", "hotel-1", { name: "Updated Hotel" });

    expect(repository.updateHotelScoped).toHaveBeenCalledWith(
      "hotel-1",
      ["tenant-1", "tenant-2"],
      expect.objectContaining({ name: "Updated Hotel" }),
    );
  });

  it("creates service items with effective category pricing", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await expect(
      service.createServiceItem("actor-1", "active-role", "hotel-1", {
        categoryId: "category-1",
        name: "Pho",
      }),
    ).resolves.toMatchObject({
      id: "item-1",
      priceOverride: null,
      effectivePrice: 100000,
      effectiveCurrency: "VND",
      category: { id: "category-1", defaultPrice: 100000, currency: "VND" },
    });

    expect(repository.createServiceItem).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryId: "category-1",
        name: "Pho",
        priceOverride: undefined,
      }),
    );
  });

  it("uses service item override price when present", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await expect(
      service.createServiceItem("actor-1", "active-role", "hotel-1", {
        categoryId: "category-1",
        name: "Pho",
        priceOverride: 120000,
      }),
    ).resolves.toMatchObject({
      priceOverride: 120000,
      effectivePrice: 120000,
      effectiveCurrency: "VND",
    });
  });

  it("keeps item overrides when category price update mode is CATEGORY_ONLY", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.updateServiceCategory("actor-1", "active-role", "hotel-1", "category-1", {
      defaultPrice: 150000,
      priceUpdateMode: CategoryPriceUpdateMode.CATEGORY_ONLY,
    });

    expect(repository.updateServiceCategory).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ defaultPrice: 150000 }),
        overrideAllItems: false,
        overridePrice: 150000,
      }),
    );
  });

  it("overwrites all item overrides when category price update mode is OVERRIDE_ALL_ITEMS", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.updateServiceCategory("actor-1", "active-role", "hotel-1", "category-1", {
      defaultPrice: 150000,
      priceUpdateMode: CategoryPriceUpdateMode.OVERRIDE_ALL_ITEMS,
    });

    expect(repository.updateServiceCategory).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ defaultPrice: 150000 }),
        overrideAllItems: true,
        overridePrice: 150000,
      }),
    );
  });

  it("creates a room with an auto-generated code", async () => {
    const repository = createRepository();
    const codesService = createCodesService({
      generateEntityCode: jest.fn().mockResolvedValue("VSH_ROOM_0001"),
    });
    const service = createService(repository, codesService);

    await expect(
      service.createRoom("actor-1", "active-role", "hotel-1", {
        roomNumber: "101",
        floor: "1",
        type: "Deluxe",
        price: 1200000,
      }),
    ).resolves.toMatchObject({
      id: "room-1",
      code: "VSH_ROOM_0001",
      roomNumber: "101",
      price: 1200000,
    });

    expect(codesService.generateEntityCode).toHaveBeenCalledWith("ROOM");
    expect(repository.createRoomWithQr).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-1",
        code: "VSH_ROOM_0001",
        roomNumber: "101",
        price: 1200000,
      }),
    );
    expect(repository.createRoomWithQr.mock.calls[0][0].publicCode.startsWith("room_")).toBe(false);
  });

  it("creates a list of rooms with prices", async () => {
    const repository = createRepository();
    const codesService = createCodesService({
      generateEntityCode: jest
        .fn()
        .mockResolvedValueOnce("VSH_ROOM_0001")
        .mockResolvedValueOnce("VSH_ROOM_0002"),
    });
    const service = createService(repository, codesService);

    await expect(
      service.createRooms("actor-1", "active-role", "hotel-1", {
        items: [
          { roomNumber: "101", floor: "1", type: "Deluxe", price: 1200000 },
          { roomNumber: "102", floor: "1", type: "Suite", price: 1500000 },
        ],
      }),
    ).resolves.toMatchObject({
      total: 2,
      items: [
        { roomNumber: "101", price: 1200000 },
        { roomNumber: "102", price: 1500000 },
      ],
    });

    expect(codesService.generateEntityCode).toHaveBeenCalledTimes(2);
    expect(repository.createRoomWithQr).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        hotelId: "hotel-1",
        code: "VSH_ROOM_0001",
        roomNumber: "101",
        price: 1200000,
      }),
    );
    expect(repository.createRoomWithQr.mock.calls[0][0].publicCode.startsWith("room_")).toBe(false);
    expect(repository.createRoomWithQr).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        hotelId: "hotel-1",
        code: "VSH_ROOM_0002",
        roomNumber: "102",
        price: 1500000,
      }),
    );
    expect(repository.createRoomWithQr.mock.calls[1][0].publicCode.startsWith("room_")).toBe(false);
  });

  it("rotates QR with a bare opaque token", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await expect(
      service.rotateQr("actor-1", "active-role", "hotel-1", "room-1", {}),
    ).resolves.toMatchObject({
      id: "qr-1",
      publicCode: expect.any(String),
    });

    expect(repository.rotateQr).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-1",
        roomId: "room-1",
        publicCode: expect.any(String),
      }),
    );
    expect(repository.rotateQr.mock.calls[0][0].publicCode.startsWith("room_")).toBe(false);
  });

  it("creates a stay with a backend-generated reservation code", async () => {
    const repository = createRepository();
    const codesService = createCodesService({
      generateEntityCode: jest.fn().mockResolvedValue("VSH_RESERVATION_0001"),
    });
    const service = createService(repository, codesService);

    await expect(
      service.createStay("actor-1", "active-role", "hotel-1", {
        roomId: "room-1",
        guestDisplayName: "Nguyen Van A",
        guestPhone: "0901234567",
        plannedCheckInAt: new Date("2026-06-10T07:00:00.000Z"),
        plannedCheckOutAt: new Date("2026-06-12T05:00:00.000Z"),
      }),
    ).resolves.toMatchObject({
      id: "stay-1",
      reservationCode: "VSH_RESERVATION_0001",
      status: "RESERVED",
    });

    expect(repository.createStay).toHaveBeenCalledWith(
      expect.not.objectContaining({ reservationCode: expect.anything() }),
    );
    expect(codesService.generateEntityCode).toHaveBeenCalledWith(
      "RESERVATION",
      expect.objectContaining({ $transaction: "tx" }),
    );
  });

  it("updates room details with price", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await expect(
      service.updateRoom("actor-1", "active-role", "hotel-1", "room-1", {
        roomNumber: " 102 ",
        floor: "2",
        type: "Suite",
        price: 1500000,
      }),
    ).resolves.toMatchObject({
      id: "room-1",
      roomNumber: "102",
      price: 1500000,
    });

    expect(repository.updateRoomInHotel).toHaveBeenCalledWith(
      "hotel-1",
      "room-1",
      expect.objectContaining({
        roomNumber: "102",
        floor: "2",
        type: "Suite",
        price: 1500000,
      }),
    );
  });

  it("allows staff to block an unoccupied room", async () => {
    const updatedAt = new Date("2026-06-04T00:00:00.000Z");
    const repository = createRepository({
      updateRoomInHotel: jest.fn().mockImplementation((_hotelId, roomId, data) => ({
        id: roomId,
        hotelId: "hotel-1",
        code: "VSH_ROOM_0001",
        roomNumber: "101",
        floor: "1",
        type: "Deluxe",
        price: 900000,
        status: data.status ?? "AVAILABLE",
        createdAt: new Date("2026-06-04T00:00:00.000Z"),
        updatedAt,
        qrCodes: [],
        guestStays: [],
      })),
    });
    const service = createService(repository);

    await expect(
      service.updateRoomStatus("actor-1", "active-role", "hotel-1", "room-1", {
        status: RoomStatus.BLOCKED,
        expectedUpdatedAt: updatedAt,
      }),
    ).resolves.toMatchObject({ status: "BLOCKED" });

    expect(repository.updateRoomInHotel).toHaveBeenCalledWith(
      "hotel-1",
      "room-1",
      expect.objectContaining({ status: "BLOCKED" }),
      { status: RoomStatus.AVAILABLE, updatedAt },
    );
  });

  it("refuses to block a room with an active stay", async () => {
    const repository = createRepository({
      findRoomInHotel: jest.fn().mockResolvedValue({
        id: "room-1",
        hotelId: "hotel-1",
        status: "OCCUPIED",
        guestStays: [{ id: "stay-1", status: "ACTIVE" }],
      }),
    });
    const service = createService(repository);

    await expect(
      service.updateRoomStatus("actor-1", "active-role", "hotel-1", "room-1", {
        status: RoomStatus.BLOCKED,
        expectedUpdatedAt: new Date("2026-06-04T00:00:00.000Z"),
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repository.updateRoomInHotel).not.toHaveBeenCalled();
  });

  it.each([
    [RoomStatus.BLOCKED, "khóa"],
    [RoomStatus.MAINTENANCE, "chuyển bảo trì"],
  ])(
    "refuses to transition a room to %s when an active future reservation exists",
    async (targetStatus, expectedVerb) => {
      const repository = createRepository({
        findActiveFutureReservationsForRoom: jest.fn().mockResolvedValue({
          id: "res-future-1",
          reservationCode: "VSH_RES_0888",
          guestDisplayName: "Pham Van Dat Truoc",
          plannedCheckInAt: new Date("2026-12-20T07:00:00.000Z"),
          plannedCheckOutAt: new Date("2026-12-22T05:00:00.000Z"),
        }),
      });
      const service = createService(repository);

      await expect(
        service.updateRoomStatus("actor-1", "active-role", "hotel-1", "room-1", {
          status: targetStatus,
          expectedUpdatedAt: new Date("2026-06-04T00:00:00.000Z"),
        }),
      ).rejects.toThrow(
        `Không thể ${expectedVerb} phòng khi đang có đơn đặt trước hiệu lực (VSH_RES_0888 - Pham Van Dat Truoc, từ 2026-12-20 đến 2026-12-22). Vui lòng đổi phòng hoặc hủy đơn đặt trước.`,
      );
      expect(repository.updateRoomInHotel).not.toHaveBeenCalled();
    },
  );

  it("allows future stay hold on an OCCUPIED room while rejecting non-sellable rooms and immediate holds on OCCUPIED rooms", async () => {
    const futureCheckIn = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const futureCheckOut = new Date(Date.now() + 9 * 24 * 60 * 60 * 1000);

    const occupiedRepo = createRepository({
      findRoomInHotel: jest.fn().mockResolvedValue({
        id: "room-1",
        hotelId: "hotel-1",
        status: RoomStatus.OCCUPIED,
        guestStays: [{ id: "stay-now", status: "ACTIVE" }],
      }),
    });
    const occupiedService = createService(occupiedRepo);

    await expect(
      occupiedService.createStay("actor-1", "active-role", "hotel-1", {
        roomId: "room-1",
        guestDisplayName: "Khach Tuong Lai",
        plannedCheckInAt: futureCheckIn,
        plannedCheckOutAt: futureCheckOut,
      }),
    ).resolves.toMatchObject({ id: "stay-1", status: "RESERVED" });
    expect(occupiedRepo.createStay).toHaveBeenCalledTimes(1);

    // Immediate/past check-in on OCCUPIED room still rejected with BadRequestException
    await expect(
      occupiedService.createStay("actor-1", "active-role", "hotel-1", {
        roomId: "room-1",
        guestDisplayName: "Khach Ngay Bay Gio",
        plannedCheckInAt: new Date(Date.now() - 60 * 1000),
        plannedCheckOutAt: futureCheckOut,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Future hold on MAINTENANCE room rejected with ConflictException
    const maintenanceRepo = createRepository({
      findRoomInHotel: jest.fn().mockResolvedValue({
        id: "room-1",
        hotelId: "hotel-1",
        status: RoomStatus.MAINTENANCE,
        guestStays: [],
      }),
    });
    const maintenanceService = createService(maintenanceRepo);

    await expect(
      maintenanceService.createStay("actor-1", "active-role", "hotel-1", {
        roomId: "room-1",
        guestDisplayName: "Khach Tuong Lai",
        plannedCheckInAt: futureCheckIn,
        plannedCheckOutAt: futureCheckOut,
      }),
    ).rejects.toThrow(new ConflictException("Phòng đang bảo trì hoặc tạm khóa"));
    expect(maintenanceRepo.createStay).not.toHaveBeenCalled();
  });

  it("refuses manual lifecycle-only room statuses", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await expect(
      service.updateRoomStatus("actor-1", "active-role", "hotel-1", "room-1", {
        status: RoomStatus.OCCUPIED,
        expectedUpdatedAt: new Date("2026-06-04T00:00:00.000Z"),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.updateRoomInHotel).not.toHaveBeenCalled();
  });

  it("ensures metadata endpoint updateRoom does not alter room status", async () => {
    const repository = createRepository();
    const service = createService(repository);

    await service.updateRoom("actor-1", "active-role", "hotel-1", "room-1", {
      price: 1200000,
    });

    expect(repository.updateRoomInHotel).toHaveBeenCalledWith(
      "hotel-1",
      "room-1",
      expect.not.objectContaining({ status: expect.anything() }),
    );
  });

  it("listPriorityAlerts classifies overdue arrivals, overdue checkouts, dirty rooms, turnaround conflicts, and excludes idle blocked rooms", async () => {
    const now = Date.now();
    const repository = createRepository({
      findPriorityAlertInputs: jest.fn().mockResolvedValue({
        reservations: [
          {
            id: "res-overdue",
            roomId: "room-101",
            roomTypeSnapshot: "Deluxe",
            reservationCode: "RES-OVERDUE",
            groupCode: null,
            status: "CONFIRMED",
            guestDisplayName: "Nguyen Van Qua Han",
            guestPhone: "0901000001",
            guestCount: 2,
            plannedCheckInAt: new Date(now - 36 * 60 * 60 * 1000),
            plannedCheckOutAt: new Date(now + 12 * 60 * 60 * 1000),
            room: {
              id: "room-101",
              roomNumber: "101",
              floor: "1",
              zone: "A",
              type: "Deluxe",
              status: RoomStatus.PROCESSING,
              updatedAt: new Date("2026-11-12T00:00:00.000Z"),
            },
          },
          {
            id: "res-due-today",
            roomId: "room-102",
            roomTypeSnapshot: "Standard",
            reservationCode: "RES-TODAY",
            groupCode: null,
            status: "CONFIRMED",
            guestDisplayName: "Tran Thi Hom Nay",
            guestPhone: "0901000002",
            guestCount: 1,
            plannedCheckInAt: new Date(now + 2 * 60 * 60 * 1000),
            plannedCheckOutAt: new Date(now + 26 * 60 * 60 * 1000),
            room: {
              id: "room-102",
              roomNumber: "102",
              floor: "1",
              zone: "A",
              type: "Standard",
              status: RoomStatus.AVAILABLE,
              updatedAt: new Date("2026-11-12T00:00:00.000Z"),
            },
          },
        ],
        reservedStays: [],
        activeStays: [
          {
            id: "stay-overdue",
            roomId: "room-103",
            reservationCode: "RES-STAY-OVERDUE",
            status: "ACTIVE",
            guestDisplayName: "Le Van Checkout Muon",
            guestPhone: "0901000003",
            plannedCheckInAt: new Date(now - 48 * 60 * 60 * 1000),
            plannedCheckOutAt: new Date(now - 3 * 60 * 60 * 1000),
            reservation: { id: "res-stay", groupCode: null },
            room: {
              id: "room-103",
              roomNumber: "103",
              floor: "1",
              zone: "A",
              type: "Deluxe",
              status: RoomStatus.OCCUPIED,
              updatedAt: new Date("2026-11-12T00:00:00.000Z"),
            },
          },
        ],
        operationalRooms: [
          {
            id: "room-101",
            roomNumber: "101",
            floor: "1",
            zone: "A",
            type: "Deluxe",
            status: RoomStatus.PROCESSING,
            updatedAt: new Date("2026-11-12T00:00:00.000Z"),
          },
          {
            id: "room-idle-blocked",
            roomNumber: "104",
            floor: "1",
            zone: "A",
            type: "Standard",
            status: RoomStatus.BLOCKED,
            updatedAt: new Date("2026-11-12T00:00:00.000Z"),
          },
        ],
      }),
    });
    const accessService = {
      ...createAccessService(repository),
      loadActorContext: jest.fn().mockResolvedValue({
        userId: "actor-1",
        isSuperAdmin: true,
        isTenantOwner: false,
        permissions: new Set<string>(),
      }),
      resolveRoomScope: jest.fn().mockResolvedValue({
        hotel: { id: "hotel-1", tenantId: "tenant-1", timezone: "Asia/Ho_Chi_Minh" },
        allowedRoomId: null,
        allowedRoomIds: null,
      }),
    };
    const service = createService(repository, createCodesService(), accessService);
    const result = await service.listPriorityAlerts("actor-1", "active-role", "hotel-1");

    expect(result.summary).toMatchObject({
      overdueArrivals: 1,
      dueTodayArrivals: 1,
      overdueCheckouts: 1,
      dirtyRooms: 1,
      blockedOrMaintenance: 0,
      turnaroundConflicts: 1,
    });
    expect(result.items.some((item) => item.roomId === "room-idle-blocked")).toBe(false);
    expect(result.items[0]).toMatchObject({
      category: "OVERDUE_ARRIVAL",
      blockerCode: "ROOM_PROCESSING",
      reservationCode: "RES-OVERDUE",
    });
  });

  describe("HotelRoomsService room blocks", () => {
    it("creates a room block normalizing startDate (14:00) and endDate (12:00) in hotel timezone", async () => {
      const repository = createRepository({
        findHotelById: jest.fn().mockResolvedValue({
          id: "hotel-1",
          tenantId: "tenant-1",
          timezone: "Asia/Ho_Chi_Minh",
        }),
      });
      const service = createService(repository);

      const created = await service.createRoomBlock("actor-1", "active-role", "hotel-1", "room-1", {
        kind: RoomBlockKind.MAINTENANCE,
        startDate: "2026-12-10",
        endDate: "2026-12-12",
        reason: "Sửa hệ thống điện",
      });

      expect(repository.createRoomBlock).toHaveBeenCalledWith({
        hotelId: "hotel-1",
        roomId: "room-1",
        kind: RoomBlockKind.MAINTENANCE,
        startAt: new Date("2026-12-10T07:00:00.000Z"),
        endAt: new Date("2026-12-12T05:00:00.000Z"),
        reason: "Sửa hệ thống điện",
        actorUserId: "actor-1",
        timezone: "Asia/Ho_Chi_Minh",
      });
      expect(created).toMatchObject({
        id: "block-1",
        hotelId: "hotel-1",
        roomId: "room-1",
        kind: RoomBlockKind.MAINTENANCE,
        startDate: "2026-12-10",
        endDate: "2026-12-12",
        reason: "Sửa hệ thống điện",
      });
    });

    it("lists active room blocks with serialized startDate and endDate", async () => {
      const repository = createRepository({
        listActiveRoomBlocks: jest.fn().mockResolvedValue([
          {
            id: "blk-10",
            hotelId: "hotel-1",
            roomId: "room-1",
            kind: RoomBlockKind.BLOCKED,
            startAt: new Date("2026-12-15T07:00:00.000Z"),
            endAt: new Date("2026-12-18T05:00:00.000Z"),
            reason: "Giữ cho chủ nhà",
            createdByUserId: "actor-1",
            createdAt: new Date("2026-12-01T00:00:00.000Z"),
            updatedAt: new Date("2026-12-01T00:00:00.000Z"),
          },
        ]),
      });
      const service = createService(repository);

      const result = await service.listRoomBlocks("actor-1", "active-role", "hotel-1", "room-1", {
        from: "2026-12-01",
        to: "2026-12-31",
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        id: "blk-10",
        kind: RoomBlockKind.BLOCKED,
        startDate: "2026-12-15",
        endDate: "2026-12-18",
        reason: "Giữ cho chủ nhà",
      });
    });

    it("releases a room block and throws NotFoundException when block does not exist", async () => {
      const repository = createRepository();
      const service = createService(repository);

      const released = await service.releaseRoomBlock(
        "actor-1",
        "active-role",
        "hotel-1",
        "room-1",
        "block-1",
      );
      expect(released).toMatchObject({
        id: "block-1",
        roomId: "room-1",
        releasedAt: expect.any(Date),
      });

      repository.releaseRoomBlock.mockResolvedValueOnce(null);
      await expect(
        service.releaseRoomBlock("actor-1", "active-role", "hotel-1", "room-1", "missing"),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("serializes projectedBlock on listRooms response items", async () => {
      const repository = createRepository({
        listRooms: jest.fn().mockResolvedValue({
          total: 1,
          floors: ["1"],
          types: ["Deluxe"],
          totalAvailable: 0,
          byStatus: {
            available: 0,
            occupied: 0,
            reserved: 0,
            processing: 0,
            maintenance: 1,
            blocked: 0,
          },
          items: [
            {
              id: "room-1",
              hotelId: "hotel-1",
              code: "VSH_ROOM_0001",
              roomNumber: "101",
              floor: "1",
              zone: null,
              type: "Deluxe",
              roomTypeId: "rt-1",
              price: 900000,
              maxActiveGuestDevices: 3,
              activeGuestDeviceCount: 0,
              status: RoomStatus.AVAILABLE,
              physicalStatus: RoomStatus.AVAILABLE,
              projectedStatus: RoomStatus.MAINTENANCE,
              projectedBlock: {
                id: "blk-proj-1",
                hotelId: "hotel-1",
                roomId: "room-1",
                kind: RoomBlockKind.MAINTENANCE,
                startAt: new Date("2026-12-10T07:00:00.000Z"),
                endAt: new Date("2026-12-12T05:00:00.000Z"),
                reason: "Bảo trì",
                createdByUserId: "actor-1",
                createdAt: new Date("2026-12-01T00:00:00.000Z"),
                updatedAt: new Date("2026-12-01T00:00:00.000Z"),
              },
              businessDate: "2026-12-11",
              createdAt: new Date("2026-06-04T00:00:00.000Z"),
              updatedAt: new Date("2026-06-04T00:00:00.000Z"),
              qrCodes: [],
              guestStays: [],
            },
          ],
        }),
      });
      const service = createService(repository);

      const res = await service.listRooms("actor-1", "active-role", "hotel-1", {
        businessDate: "2026-12-11",
      });

      expect(res.items[0].projectedStatus).toBe(RoomStatus.MAINTENANCE);
      expect(res.items[0].projectedBlock).toMatchObject({
        id: "blk-proj-1",
        kind: RoomBlockKind.MAINTENANCE,
        startDate: "2026-12-10",
        endDate: "2026-12-12",
        reason: "Bảo trì",
      });
    });
  });
});
