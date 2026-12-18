import { ForbiddenException } from "@nestjs/common";
import { Prisma, RoomStatus } from "@prisma/client";
import { HotelCoreRepository } from "../infrastructure/repositories/hotel-core.repository";
import { HotelsService } from "../application/hotels.service";
import { RequestRealtimeEmitter } from "../../../request-realtime.emitter";

// Simulate row-lock lifetime and rollback, without claiming database integration proof.
function harness(count = 1) {
  let settings: Record<string, unknown> = {
    color: "blue",
    operationalResetCount: count,
    lastOperationalResetAt: "original",
  };
  let tail = Promise.resolve();
  const backupWrite = jest.fn().mockResolvedValue(1);
  const deletes = jest.fn().mockResolvedValue({ count: 1 });
  const deletedModels: Array<{ model: string; args: unknown }> = [];
  const update = jest.fn();
  const lock = jest.fn();
  const changedRooms = jest.fn().mockResolvedValue([]);
  const readRooms = jest.fn().mockResolvedValue([]);
  const committed = jest.fn();
  const prisma = {
    room: { findMany: readRooms },
    $transaction: async (callback: (tx: any) => Promise<unknown>) => {
      let release!: () => void;
      let locked = false;
      let staged = settings;
      const tx: any = new Proxy(
        {
          $executeRaw: backupWrite,
          $queryRaw: async (sql: TemplateStringsArray, id: string) => {
            if (sql.join("?").includes('FROM "Room"')) {
              expect(locked).toBe(true);
              expect(id).toBe("hotel-1");
              return [];
            }
            expect(sql.join("?")).toContain('FROM "Hotel" WHERE id = ? FOR UPDATE');
            expect(id).toBe("hotel-1");
            const previous = tail;
            tail = new Promise<void>((resolve) => {
              release = resolve;
            });
            await previous;
            locked = true;
            staged = settings;
            lock();
            return [{ id }];
          },
          room: {
            findMany: changedRooms,
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          },
          hotel: {
            findFirst: jest.fn(async ({ where }) => {
              expect(locked).toBe(true);
              if (where.tenantId && !where.tenantId.in.includes("tenant-1")) return null;
              return { id: "hotel-1", brandSettings: staged };
            }),
            update: async ({ data }) => {
              expect(locked).toBe(true);
              update(data);
              if (data.brandSettings !== undefined) staged = data.brandSettings;
              return { id: "hotel-1", brandSettings: staged };
            },
          },
        },
        {
          get(target, key) {
            if (key in target) return target[key];
            return {
              deleteMany: async (args: unknown) => {
                expect(locked).toBe(true);
                expect(JSON.stringify(args)).toContain("hotel-1");
                deletedModels.push({ model: String(key), args });
                return deletes(args);
              },
              updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            };
          },
        },
      );
      try {
        const result = await callback(tx);
        settings = staged;
        committed();
        return result;
      } finally {
        if (locked) release();
      }
    },
  };
  return {
    repository: new HotelCoreRepository(prisma as never),
    deletes,
    backupWrite,
    deletedModels,
    update,
    lock,
    changedRooms,
    readRooms,
    committed,
    settings: () => settings,
  };
}

describe("hotel operational reset safety", () => {
  afterEach(() => jest.restoreAllMocks());

  it("emits only changed rooms after commit using their persisted status and timestamp", async () => {
    const h = harness();
    const updatedAt = new Date("2026-11-06T00:00:00.000Z");
    h.changedRooms.mockResolvedValue([{ id: "room-dirty", status: RoomStatus.PROCESSING }]);
    h.readRooms.mockImplementation(async ({ where }) => {
      expect(h.committed).toHaveBeenCalledTimes(1);
      expect(where).toEqual({ hotelId: "hotel-1", id: { in: ["room-dirty"] } });
      return [{ id: "room-dirty", roomNumber: "101", status: RoomStatus.AVAILABLE, updatedAt }];
    });
    const emit = jest
      .spyOn(RequestRealtimeEmitter, "emitRoomStatusUpdated")
      .mockImplementation(() => {
        expect(h.committed).toHaveBeenCalledTimes(1);
      });

    await expect(h.repository.resetHotelOperationalData("hotel-1")).resolves.toEqual({
      operationalResetCount: 2,
      remainingResets: 999,
    });
    expect(h.changedRooms).toHaveBeenCalledWith({
      where: { hotelId: "hotel-1", status: { not: RoomStatus.AVAILABLE } },
      select: { id: true, status: true },
    });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith({
      hotelId: "hotel-1",
      roomId: "room-dirty",
      roomNumber: "101",
      status: RoomStatus.AVAILABLE,
      previousStatus: RoomStatus.PROCESSING,
      updatedAt,
    });
  });

  it("does not fail a committed reset if the room readback fails", async () => {
    const h = harness();
    h.changedRooms.mockResolvedValue([{ id: "room-1", status: RoomStatus.PROCESSING }]);
    h.readRooms.mockRejectedValue(new Error("read unavailable"));
    const emit = jest.spyOn(RequestRealtimeEmitter, "emitRoomStatusUpdated");
    await expect(h.repository.resetHotelOperationalData("hotel-1")).resolves.toEqual({
      operationalResetCount: 2,
      remainingResets: 999,
    });
    expect(h.committed).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalled();
  });

  it("continues room delivery if an emission fails and preserves newer persisted state", async () => {
    const h = harness();
    const updatedAt = new Date("2026-11-06T00:00:00.000Z");
    h.changedRooms.mockResolvedValue([
      { id: "room-1", status: RoomStatus.PROCESSING },
      { id: "room-2", status: RoomStatus.OCCUPIED },
    ]);
    h.readRooms.mockResolvedValue([
      { id: "room-1", roomNumber: "101", status: RoomStatus.AVAILABLE, updatedAt },
      { id: "room-2", roomNumber: "102", status: RoomStatus.MAINTENANCE, updatedAt },
    ]);
    const emit = jest
      .spyOn(RequestRealtimeEmitter, "emitRoomStatusUpdated")
      .mockImplementationOnce(() => {
        throw new Error("emit unavailable");
      })
      .mockImplementation(() => undefined);
    await expect(h.repository.resetHotelOperationalData("hotel-1")).resolves.toEqual({
      operationalResetCount: 2,
      remainingResets: 999,
    });
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenLastCalledWith({
      hotelId: "hotel-1",
      roomId: "room-2",
      roomNumber: "102",
      status: RoomStatus.MAINTENANCE,
      previousStatus: undefined,
      updatedAt,
    });
  });

  it("captures and verifies the snapshot before the first delete", async () => {
    const h = harness();
    await h.repository.resetHotelOperationalData("hotel-1", { actorUserId: "admin" });
    expect(h.backupWrite.mock.calls[0].slice(1)).toContain("admin");
    expect(h.backupWrite.mock.calls[0][0].join("")).toContain("720 hours");
    expect(h.backupWrite.mock.invocationCallOrder[2]).toBeLessThan(
      h.deletes.mock.invocationCallOrder[0],
    );
    const snapshot = h.backupWrite.mock.calls[1][2].sql;
    for (const { model } of h.deletedModels) {
      const table =
        {
          bcaSubmissionQueue: "bca_submission_queues",
          bcaSubmissionAuditLog: "bca_submission_audit_logs",
        }[model] ?? model[0].toUpperCase() + model.slice(1);
      expect(snapshot).toContain('FROM "' + table + '"');
    }
    for (const child of [
      "MarketplaceOrderItem",
      "MarketplaceOrderEvent",
      "GuestCartItem",
      "MarketplaceConversationMessage",
      "Room",
    ]) {
      expect(snapshot).toContain('FROM "' + child + '"');
    }
  });

  it("stops before deletion when the backup cannot be verified", async () => {
    const h = harness();
    h.backupWrite.mockResolvedValueOnce(1).mockResolvedValueOnce(20).mockResolvedValueOnce(0);
    await expect(h.repository.resetHotelOperationalData("hotel-1")).rejects.toThrow(
      "Không xác minh",
    );
    expect(h.deletes).not.toHaveBeenCalled();
    expect(h.committed).not.toHaveBeenCalled();
  });

  it("allows operational reset without quota limit", async () => {
    const h = harness(2);
    await expect(h.repository.resetHotelOperationalData("hotel-1")).resolves.toEqual({
      operationalResetCount: 3,
      remainingResets: 999,
    });
    expect(h.deletes).toHaveBeenCalled();
    expect(h.update).toHaveBeenCalled();
  });

  it.each([
    {},
    null,
    { color: "red" },
    {
      operationalResetCount: 0,
      lastOperationalResetAt: "forged",
      color: "red",
    },
  ])("preserves server metadata for profile settings %j", async (settings) => {
    const h = harness(2);
    await h.repository.updateHotel("hotel-1", {
      brandSettings: settings === null ? Prisma.JsonNull : settings,
    });
    expect(h.settings()).toMatchObject({
      operationalResetCount: 2,
      lastOperationalResetAt: "original",
    });
    expect(h.settings().color).toBe(settings?.color);
  });

  it("does not introduce forged metadata when none exists", async () => {
    const h = harness();
    delete h.settings().operationalResetCount;
    delete h.settings().lastOperationalResetAt;
    await h.repository.updateHotel("hotel-1", {
      brandSettings: { operationalResetCount: 0, lastOperationalResetAt: "forged" },
    });
    expect(h.settings()).toEqual({});
  });

  it("serializes concurrent resets safely without quota restriction", async () => {
    const h = harness(1);
    const results = await Promise.allSettled([
      h.repository.resetHotelOperationalData("hotel-1"),
      h.repository.resetHotelOperationalData("hotel-1"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(0);
    expect(h.settings().operationalResetCount).toBe(3);
    expect(h.update).toHaveBeenCalledTimes(2);
  });

  it("preserves a concurrent reset increment when profile settings are replaced", async () => {
    const h = harness(0);
    await Promise.all([
      h.repository.resetHotelOperationalData("hotel-1"),
      h.repository.updateHotelScoped("hotel-1", ["tenant-1"], { brandSettings: Prisma.JsonNull }),
    ]);
    expect(h.settings().operationalResetCount).toBe(1);
    expect(h.settings().lastOperationalResetAt).not.toBe("original");
  });

  it("propagates deletion failure without committing quota and permits retry", async () => {
    const h = harness(1);
    h.deletes.mockRejectedValueOnce(new Error("delete failed"));
    await expect(h.repository.resetHotelOperationalData("hotel-1")).rejects.toThrow(
      "delete failed",
    );
    expect(h.settings().operationalResetCount).toBe(1);
    expect(h.update).not.toHaveBeenCalled();
    await expect(h.repository.resetHotelOperationalData("hotel-1")).resolves.toEqual({
      operationalResetCount: 2,
      remainingResets: 999,
    });
  });

  it("propagates counter-write failure within the same transaction", async () => {
    const h = harness(1);
    h.changedRooms.mockResolvedValue([{ id: "room-1", status: RoomStatus.PROCESSING }]);
    const emit = jest.spyOn(RequestRealtimeEmitter, "emitRoomStatusUpdated");
    h.update.mockImplementationOnce(() => {
      throw new Error("write failed");
    });
    await expect(h.repository.resetHotelOperationalData("hotel-1")).rejects.toThrow("write failed");
    expect(h.settings().operationalResetCount).toBe(1);
    expect(h.readRooms).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("allows super-admin resets beyond quota while preserving unrelated settings", async () => {
    const h = harness(2);
    await expect(
      h.repository.resetHotelOperationalData("hotel-1", { unlimited: true }),
    ).resolves.toEqual({ operationalResetCount: 3, remainingResets: 999 });
    expect(h.settings().color).toBe("blue");
  });

  it("denies cross-tenant repository reset and profile writes before mutation", async () => {
    const h = harness();
    await expect(
      h.repository.resetHotelOperationalData("hotel-1", { tenantIds: ["other"] }),
    ).rejects.toThrow();
    await expect(
      h.repository.updateHotelScoped("hotel-1", ["other"], { brandSettings: {} }),
    ).resolves.toBeNull();
    expect(h.deletes).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
  });

  function serviceHarness(superAdmin = false) {
    const repository = {
      listResetBackups: jest.fn().mockResolvedValue([{ id: "backup" }]),
      restoreResetBackup: jest.fn().mockResolvedValue({ id: "backup" }),
      deleteResetBackup: jest.fn().mockResolvedValue({ id: "backup" }),
      resetHotelOperationalData: jest
        .fn()
        .mockResolvedValue({ operationalResetCount: 3, remainingResets: 999 }),
    };
    const access = {
      loadActorContext: jest.fn().mockResolvedValue({
        roleCodes: new Set([superAdmin ? "SUPER_ADMIN" : "TENANT_OWNER"]),
        isSuperAdmin: superAdmin,
        isTenantOwner: !superAdmin,
        tenantIds: new Set(["tenant-1"]),
      }),
      assertHotelAccess: jest.fn().mockResolvedValue({ id: "hotel-1" }),
      assertHotelAccessWithActor: jest.fn(),
    };
    access.assertHotelAccessWithActor.mockImplementation(async () => ({
      actor: await access.loadActorContext(),
      hotel: await access.assertHotelAccess(),
    }));
    const service = new HotelsService(
      repository as never,
      {} as never,
      access as never,
      {} as never,
      { info: jest.fn() } as never,
    );
    return { service, repository, access };
  }

  it("blocks all backup actions for a tenant owner", async () => {
    const { service, repository } = serviceHarness();
    const args = ["actor", "role", "hotel-1"] as const;
    await expect(service.listResetBackups(...args)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.restoreResetBackup(...args, "backup")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.deleteResetBackup(...args, "backup")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repository.listResetBackups).not.toHaveBeenCalled();
    expect(repository.restoreResetBackup).not.toHaveBeenCalled();
    expect(repository.deleteResetBackup).not.toHaveBeenCalled();
  });

  it("scopes super-admin backups to the selected hotel and attributes mutations", async () => {
    const { service, repository, access } = serviceHarness(true);
    const args = ["actor", "role", "hotel-1"] as const;
    expect(await service.listResetBackups(...args)).toEqual([{ id: "backup" }]);
    expect(repository.listResetBackups).toHaveBeenCalledWith("hotel-1");
    for (const action of ["restoreResetBackup", "deleteResetBackup"] as const) {
      expect(await service[action](...args, "backup")).toEqual({ id: "backup" });
      expect(repository[action]).toHaveBeenCalledWith("hotel-1", "backup", "actor");
    }
    expect(access.assertHotelAccessWithActor).toHaveBeenCalledWith(...args);
    expect(access.assertHotelAccessWithActor).toHaveBeenCalledTimes(3);
  });

  it("denies tenant owners even for their own hotel", async () => {
    const h = serviceHarness();
    await expect(h.service.resetOperationalData("actor", "role", "hotel-1")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(h.repository.resetHotelOperationalData).not.toHaveBeenCalled();
  });

  it("denies roles derived from SUPER_ADMIN", async () => {
    const h = serviceHarness(true);
    h.access.loadActorContext.mockResolvedValue({
      roleCodes: new Set(["CUSTOM_ADMIN"]),
      isSuperAdmin: true,
    });
    await expect(h.service.resetOperationalData("actor", "role", "hotel-1")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(h.repository.resetHotelOperationalData).not.toHaveBeenCalled();
  });

  it("retains the super-admin HTTP result shape and unlimited policy", async () => {
    const h = serviceHarness(true);
    expect(await h.service.resetOperationalData("actor", "role", "hotel-1")).toEqual({
      hotelId: "hotel-1",
      operationalResetCount: 3,
      remainingResets: 999,
      message: expect.any(String),
    });
    expect(h.repository.resetHotelOperationalData).toHaveBeenCalledWith("hotel-1", {
      unlimited: true,
      actorUserId: "actor",
    });
  });

  it("stops service reset and profile mutation after cross-tenant access denial", async () => {
    const h = serviceHarness();
    h.access.assertHotelAccess.mockRejectedValue(new ForbiddenException());
    await expect(h.service.resetOperationalData("actor", "role", "hotel-1")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      h.service.updateHotel("actor", "role", "hotel-1", { brandSettings: null }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(h.repository.resetHotelOperationalData).not.toHaveBeenCalled();
  });

  it("resets all operational/ledger/inventory/folio calculations to 0 while preserving all configurations", async () => {
    const h = harness();
    await h.repository.resetHotelOperationalData("hotel-1");

    const models = h.deletedModels.map((entry) => entry.model);

    // Must clear operational / financial / ledger / inventory / channel-sync calculations
    for (const requiredModel of [
      "receivableCollection",
      "hotelReceivable",
      "hotelRevenueCollection",
      "hotelRevenueEntry",
      "hotelRevenueNote",
      "hotelRevenueDebtCarryover",
      "hotelExpensePayment",
      "hotelExpense",
      "hotelInventoryTransaction",
      "hotelInventoryOpeningBalance",
      "bookingPaymentAllocation",
      "bookingPayment",
      "invoice",
      "payment",
      "folioItem",
      "folio",
      "housekeepingNotification",
      "housekeepingTaskHistory",
      "housekeepingTask",
      "cameraEvent",
      "bcaSubmissionAuditLog",
      "bcaSubmissionQueue",
      "kbttStayOperation",
      "kbttGuestDeclaration",
      "kbttAutoSubmitRun",
      "guestSession",
      "guestStayOccupant",
      "guestStay",
      "reservationChargeLine",
      "reservation",
      "reservationGroup",
      "roomBlock",
      "channelDailyAvailability",
      "channelSyncLog",
      "marketplaceConversation",
    ]) {
      expect(models).toContain(requiredModel);
    }

    // FK safety: BcaSubmissionQueue has onDelete: Restrict on sourceStay & occupant
    expect(models.indexOf("bcaSubmissionQueue")).toBeLessThan(models.indexOf("guestStayOccupant"));
    expect(models.indexOf("bcaSubmissionQueue")).toBeLessThan(models.indexOf("guestStay"));

    // Channel/Channex mapping: only booking mappings are cleared; property/room_type/rate_plan mappings are preserved
    const channexDeletes = h.deletedModels.filter((entry) => entry.model === "channexMapping");
    expect(channexDeletes).toEqual([
      { model: "channexMapping", args: { where: { hotelId: "hotel-1", kind: "booking" } } },
    ]);

    // Must preserve all hotel configurations, hardware pairings, mappings, and catalogs
    for (const preservedConfigModel of [
      "kbttHotelConnection",
      "bcaSubmissionConfig",
      "bcaCccdException",
      "roomType",
      "room",
      "roomQRCode",
      "channelConnection",
      "channelRoomMapping",
      "channelDailyRestriction",
      "hotelInventoryCategory",
      "hotelInventoryItem",
      "biometricWorkstation",
      "biometricWorkstationPairing",
      "hotelCamera",
      "hotelCameraRoomAssignment",
      "hotelStaffAssignment",
      "hotelRoomStaffAssignment",
      "bookingSourcePartner",
      "hotelConfirmationTemplate",
      "hotelDirectBookingConfig",
      "hotelServiceCategory",
      "hotelServiceItem",
      "notificationRoute",
      "localPartner",
      "hotelServiceLink",
      "hotelFeatureEntitlement",
      "emergencyLocation",
    ]) {
      expect(models).not.toContain(preservedConfigModel);
    }

    // Brand settings preserved (only operationalResetCount & lastOperationalResetAt updated)
    expect(h.settings().color).toBe("blue");
  });
});

describe("hotel reset backup restoration", () => {
  function restoreHarness() {
    const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const write = jest.fn().mockResolvedValue(1);
    const transaction = jest.fn(async (run) => run({ $queryRaw: query, $executeRaw: write }));
    const repo = new HotelCoreRepository({ $transaction: transaction } as never);
    return { query, write, restore: () => repo.restoreResetBackup("hotel-1", "backup", "actor") };
  }

  it.each([
    ["missing, expired or foreign", [], 404],
    ["already restored", [{ rowCount: 1, restoredAt: new Date() }], 409],
  ] as const)("rejects a %s backup before writing", async (_, rows, status) => {
    const h = restoreHarness();
    h.query.mockResolvedValueOnce(rows);
    await expect(h.restore()).rejects.toMatchObject({ status });
    expect(h.write).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "refuses conflicting or incomplete snapshots (conflict=%s)",
    async (conflict) => {
      const h = restoreHarness();
      h.query
        .mockResolvedValueOnce([{ rowCount: 2, restoredAt: null }])
        .mockResolvedValueOnce([{ conflict }])
        .mockResolvedValueOnce([{ source: "GuestStay", count: 1 }]);
      await expect(h.restore()).rejects.toMatchObject({ status: 409 });
      expect(h.write).not.toHaveBeenCalled();
    },
  );

  it("rolls back when the restored records differ from the snapshot", async () => {
    const h = restoreHarness();
    h.query
      .mockResolvedValueOnce([{ rowCount: 1, restoredAt: null }])
      .mockResolvedValueOnce([{ conflict: false }])
      .mockResolvedValueOnce([{ source: "HotelRevenueEntry", count: 1 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ matched: 0 }]);
    await expect(h.restore()).rejects.toThrow("không khớp");
  });
});
