import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { resolveBusinessPermissionMenuPath } from "../../../common/config/business-permission-menu.util";
import { PrismaService } from "../../../prisma/prisma.service";
import { REQUIRED_ACTIVE_ROLE_KEY } from "../../../shared/decorators/require-active-role.decorator";
import { REQUIRED_PERMISSION_KEY } from "../../../shared/decorators/require-permission.decorator";
import { VietRadarSalesController } from "../api/sales.controller";
import { VietRadarSalesService } from "../application/sales.service";
import {
  salesIdSchema,
  salesMutationSchema,
  salesQuerySchema,
} from "../domain/schemas/sales.schema";
import { VietRadarSalesRepository, type SalesLead } from "../infrastructure/sales.repository";

const actor = {
  userId: "sales-1",
  roleId: "role-1",
  email: "anh@example.test",
  fullName: "Minh Anh",
  userType: "VIETSAGE_ADMIN",
};

const lead: SalesLead = {
  id: "lead-1",
  batchId: "batch-1",
  overtureId: "ov-1",
  hotelName: "Hạ Long",
  market: "Quảng Ninh",
  address: null,
  phone: null,
  website: null,
  firstSeen: new Date("2026-12-10T00:00:00Z"),
  roomCount: null,
  roomCountSourceUrl: null,
  businessStatus: null,
  status: "CLAIMED",
  assigneeId: actor.userId,
  assigneeName: actor.fullName,
  notes: null,
  nextFollowUpAt: null,
};

describe("VietRadar sales access and input", () => {
  it("requires a platform role and maps the read and write permissions to the sales menu", () => {
    expect(Reflect.getMetadata(REQUIRED_ACTIVE_ROLE_KEY, VietRadarSalesController)).toEqual([
      "PLATFORM_SALES",
      "SUPER_ADMIN",
    ]);
    const methods = VietRadarSalesController.prototype;
    expect(Reflect.getMetadata(REQUIRED_PERMISSION_KEY, methods.listLeads)).toBe(
      "platform.radar.view",
    );
    expect(Reflect.getMetadata(REQUIRED_PERMISSION_KEY, methods.changeLead)).toBe(
      "platform.radar.manage",
    );
    for (const key of ["platform.radar.view", "platform.radar.manage"]) {
      expect(resolveBusinessPermissionMenuPath(key)).toBe("/sales/radar");
    }
  });

  it("accepts empty filters and rejects invalid IDs, unknown filters and unbounded pages", () => {
    expect(salesQuerySchema.parse({ q: "", market: "", batchId: "", status: "" })).toMatchObject({
      page: 1,
      limit: 25,
    });
    expect(salesIdSchema.safeParse("../lead").success).toBe(false);
    for (const input of [
      { status: "ALL" },
      { page: 0 },
      { limit: "101" },
      { q: ["x"] },
      { actorId: "x" },
    ]) {
      expect(salesQuerySchema.safeParse(input).success).toBe(false);
    }
  });

  it("rejects forged identity, status resets and ambiguous follow-up times", () => {
    const update = { action: "update", status: "CONTACTED" };
    for (const input of [
      { action: "claim", actorId: "another" },
      { ...update, assigneeId: "another" },
      { ...update, status: "NEW" },
      { ...update, notes: "n".repeat(2001) },
      { ...update, nextFollowUpAt: "2026-12-10T13:45" },
    ]) {
      expect(salesMutationSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("VietRadar sales operations", () => {
  const reads = { findMany: jest.fn(), count: jest.fn(), findUnique: jest.fn() };
  const write = jest.fn();
  const record = jest.fn();
  const tx = {
    vietRadarLead: { updateManyAndReturn: write },
    vietRadarActivity: { create: record },
  };
  const prisma = {
    vietRadarLead: reads,
    $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  };
  let sales: VietRadarSalesService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        VietRadarSalesService,
        VietRadarSalesRepository,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    sales = module.get(VietRadarSalesService);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("blocks missing users, unknown account types and tenant users before querying leads", async () => {
    await expect(sales.list(undefined, salesQuerySchema.parse({}))).rejects.toThrow(
      UnauthorizedException,
    );
    for (const userType of [undefined, "HOTEL_STAFF", "PARTNER"]) {
      const user = { ...actor, userType };
      await expect(sales.list(user, salesQuerySchema.parse({}))).rejects.toThrow(
        ForbiddenException,
      );
      await expect(sales.change(user, lead.id, { action: "claim" })).rejects.toThrow(
        ForbiddenException,
      );
    }
    expect(reads.findMany).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("filters before paging and uses the same matching rows for totals", async () => {
    reads.findMany.mockResolvedValueOnce([lead, { ...lead, id: "lead-2", assigneeId: "other" }]);
    reads.count.mockResolvedValueOnce(7);
    const query = salesQuerySchema.parse({
      q: " 50% ",
      market: lead.market,
      batchId: lead.batchId,
      status: lead.status,
      firstSeenFrom: "2026-12-01",
      firstSeenTo: "2026-12-31",
      page: "2",
      limit: "2",
    });
    const result = await sales.list(actor, query);
    const search = { contains: "50\\%", mode: "insensitive" };
    const where = {
      status: lead.status,
      market: lead.market,
      batchId: lead.batchId,
      firstSeen: {
        gte: new Date("2026-12-01T00:00:00.000Z"),
        lte: new Date("2026-12-31T00:00:00.000Z"),
      },
      OR: [{ hotelName: search }, { address: search }, { phone: search }],
    };
    expect(reads.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where,
        skip: 2,
        take: 2,
        orderBy: [{ firstSeen: "desc" }, { id: "desc" }],
      }),
    );
    expect(reads.count).toHaveBeenCalledWith({ where });
    expect(result).toMatchObject({
      page: 2,
      limit: 2,
      total: 7,
      items: [{ firstSeen: "2026-12-10", ownedByMe: true }, { ownedByMe: false }],
    });
  });

  it("checks availability in the claim write and never logs a losing claim", async () => {
    write.mockResolvedValueOnce([lead]).mockResolvedValueOnce([]);
    reads.findUnique.mockResolvedValueOnce({ id: lead.id });
    await expect(sales.change(actor, lead.id, { action: "claim" })).resolves.toMatchObject({
      ownedByMe: true,
    });
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: lead.id, status: "NEW", assigneeId: null },
        data: { status: "CLAIMED", assigneeId: actor.userId, assigneeName: actor.fullName },
      }),
    );
    await expect(
      sales.change({ ...actor, userId: "other" }, lead.id, { action: "claim" }),
    ).rejects.toThrow(ConflictException);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("denies non-owner writes and distinguishes a missing lead", async () => {
    write.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    reads.findUnique.mockResolvedValueOnce({ id: lead.id }).mockResolvedValueOnce(null);
    const update = { action: "update", status: "WON" } as const;
    await expect(sales.change(actor, lead.id, update)).rejects.toThrow(ForbiddenException);
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: lead.id, assigneeId: actor.userId } }),
    );
    await expect(sales.change(actor, "missing", update)).rejects.toThrow(NotFoundException);
    expect(record).not.toHaveBeenCalled();
  });

  it("stores the resulting snapshot including retained fields and returns UTC timestamps", async () => {
    const nextFollowUpAt = new Date("2026-12-11T02:00:00Z");
    write.mockResolvedValueOnce([
      { ...lead, status: "CONTACTED", notes: "Gọi lại", nextFollowUpAt },
    ]);
    const update = salesMutationSchema.parse({
      action: "update",
      status: "CONTACTED",
      nextFollowUpAt: "2026-12-11T09:00:00+07:00",
    });
    const result = await sales.change(actor, lead.id, update);
    expect(result.nextFollowUpAt).toBe(nextFollowUpAt.toISOString());
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          leadId: lead.id,
          actorId: actor.userId,
          action: "update",
          status: "CONTACTED",
          notes: "Gọi lại",
          nextFollowUpAt,
        },
      }),
    );
  });

  it("propagates a history failure so the transaction rolls back", async () => {
    write.mockResolvedValueOnce([lead]);
    record.mockRejectedValueOnce(new Error("history unavailable"));
    await expect(sales.change(actor, lead.id, { action: "claim" })).rejects.toThrow(
      "history unavailable",
    );
  });
});
