import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { resolveTimeZone, todayYmd, toYmd } from "../../../common/time/vietnam-temporal";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  computeS2dLedger,
  roundInventoryMoney,
  type InventoryCategorySummary,
  type InventoryItemSummary,
  type InventoryLedgerRow,
  type RawInventoryTxForLedger,
} from "../domain/hotel-inventory-ledger";
import type {
  CreateInventoryBatchInput,
  CreateInventoryCategoryInput,
  CreateInventoryItemInput,
  CreateInventoryTransactionInput,
  InventoryLedgerQuery,
  InventoryTransactionType,
  RestoreInventoryTransactionInput,
  UpdateInventoryCategoryInput,
  UpdateInventoryItemInput,
  UpdateInventoryTransactionInput,
  UpsertInventoryOpeningBalanceInput,
  VoidInventoryTransactionInput,
} from "../domain/schemas/hotel-inventory-ledger.schema";
import { HotelAccessService } from "./hotel-access.service";

const plainDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

function toAutoInventoryCode(name: string): string {
  const normalized = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return normalized || "MAT_HANG";
}

export interface InventoryLedgerResponse {
  hotelId: string;
  hotelName: string;
  timeZone: string;
  currency: "VND";
  from: string;
  to: string;
  periodMonth: string;
  canManageItems: boolean;
  canLockPeriod: boolean;
  canInsertTransactions: boolean;
  canImportExcel: boolean;
  selectedItemId: string | null;
  categories: InventoryCategorySummary[];
  items: InventoryItemSummary[];
  rooms: Array<{ id: string; number: string }>;
  ledger: {
    itemId: string;
    itemCode: string;
    itemName: string;
    unit: string;
    openingQty: number;
    openingAmount: number;
    rows: InventoryLedgerRow[];
    periodImportQty: number;
    periodImportAmount: number;
    periodExportQty: number;
    periodExportAmount: number;
    closingQty: number;
    closingAmount: number;
    isLocked: boolean;
  } | null;
}

@Injectable()
export class HotelInventoryLedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
  ) {}

  private handleStorageError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2021" || error.code === "P2022")
    ) {
      throw new ServiceUnavailableException(
        "Bảng dữ liệu Sổ xuất nhập kho chưa được khởi tạo trên cơ sở dữ liệu.",
      );
    }
    throw error;
  }

  private isManagerOrOwner(actor: {
    isSuperAdmin?: boolean;
    roleCode?: string | null;
    permissions?: Set<string>;
  }): boolean {
    if (actor.isSuperAdmin) return true;
    const role = actor.roleCode?.toUpperCase() ?? "";
    return (
      role === "TENANT_OWNER" ||
      role === "HOTEL_OWNER" ||
      role === "HOTEL_MANAGER" ||
      role === "ADMIN" ||
      role === "SUPER_ADMIN" ||
      actor.permissions?.has("hotel.staff.manage") === true
    );
  }

  private async assertPeriodUnlocked(hotelId: string, itemId: string, recordDate: string) {
    const periodMonth = recordDate.slice(0, 7);
    const balance = await this.prisma.hotelInventoryOpeningBalance.findUnique({
      where: { hotelId_itemId_periodMonth: { hotelId, itemId, periodMonth } },
      select: { isLocked: true },
    });
    if (balance?.isLocked) {
      throw new ForbiddenException(
        `Kỳ sổ ${periodMonth} của mặt hàng này đã được khóa. Không thể thêm hoặc chỉnh sửa phát sinh.`,
      );
    }
  }

  async getLedger(
    userId: string,
    roleId: string,
    hotelId: string,
    query: InventoryLedgerQuery,
  ): Promise<InventoryLedgerResponse> {
    const scope = await this.access.resolveRoomScope(userId, roleId, hotelId);
    const actor = await this.access.loadActorContext(userId, roleId);
    const timeZone = resolveTimeZone(scope.hotel.timezone);
    const today = todayYmd(timeZone);
    const from = query.from ?? `${today.slice(0, 7)}-01`;
    const to = query.to ?? today;
    if (from > to) {
      throw new BadRequestException("Ngày bắt đầu không được lớn hơn ngày kết thúc.");
    }
    const periodMonth = from.slice(0, 7);

    try {
      const [categories, items, rooms, openingBalances, transactions] =
        await this.prisma.$transaction([
          this.prisma.hotelInventoryCategory.findMany({
            where: { hotelId },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          }),
          this.prisma.hotelInventoryItem.findMany({
            where: query.includeInactive ? { hotelId } : { hotelId, isActive: true },
            include: { categoryRef: { select: { id: true, name: true } } },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          }),
          this.prisma.room.findMany({
            where: { hotelId },
            select: { id: true, roomNumber: true },
            orderBy: { roomNumber: "asc" },
          }),
          this.prisma.hotelInventoryOpeningBalance.findMany({
            where: { hotelId, periodMonth: { lte: periodMonth } },
            orderBy: { periodMonth: "desc" },
          }),
          this.prisma.hotelInventoryTransaction.findMany({
            where: {
              hotelId,
              recordDate: { lte: plainDate(to) },
            },
            include: {
              item: { select: { name: true, code: true, defaultImportPrice: true } },
              room: { select: { roomNumber: true } },
            },
            orderBy: [{ recordDate: "asc" }, { createdAt: "asc" }],
          }),
        ]);

      const balanceByItem = new Map<
        string,
        { periodMonth: string; openingQty: number; openingAmount: number; isLocked: boolean }
      >();
      for (const bal of openingBalances) {
        if (!balanceByItem.has(bal.itemId)) {
          balanceByItem.set(bal.itemId, {
            periodMonth: bal.periodMonth,
            openingQty: Number(bal.openingQty),
            openingAmount: Number(bal.openingAmount),
            isLocked: bal.periodMonth === periodMonth ? bal.isLocked : false,
          });
        }
      }

      const txByItem = new Map<string, RawInventoryTxForLedger[]>();
      for (const tx of transactions) {
        const recordYmd = toYmd(tx.recordDate, "UTC");
        const bal = balanceByItem.get(tx.itemId);
        // Ignore transactions older than the latest explicit opening-balance month
        if (bal && recordYmd < `${bal.periodMonth}-01`) {
          continue;
        }
        const list = txByItem.get(tx.itemId) ?? [];
        list.push({
          id: tx.id,
          itemId: tx.itemId,
          itemName: tx.item.name,
          itemCode: tx.item.code,
          defaultImportPrice: Number(tx.item.defaultImportPrice),
          type: tx.type as InventoryTransactionType,
          recordDate: recordYmd,
          voucherNo: tx.voucherNo,
          voucherDate: tx.voucherDate ? toYmd(tx.voucherDate, "UTC") : null,
          roomId: tx.roomId,
          roomNumber: tx.room?.roomNumber ?? tx.roomNumberSnapshot,
          description: tx.description,
          unitSnapshot: tx.unitSnapshot,
          quantity: Number(tx.quantity),
          unitPrice: Number(tx.unitPrice),
          totalAmount: Number(tx.totalAmount),
          notes: tx.notes,
          createdByName: tx.createdByName,
          version: tx.version,
          voidedAt: tx.voidedAt ? tx.voidedAt.toISOString() : null,
          voidReason: tx.voidReason,
        });
        txByItem.set(tx.itemId, list);
      }

      const itemSummaries: InventoryItemSummary[] = [];
      const computedByItemId = new Map<string, ReturnType<typeof computeS2dLedger>>();

      for (const item of items) {
        const bal = balanceByItem.get(item.id);
        const computed = computeS2dLedger({
          openingQty: bal?.openingQty ?? 0,
          openingAmount: bal?.openingAmount ?? 0,
          from,
          defaultImportPrice: Number(item.defaultImportPrice),
          transactions: txByItem.get(item.id) ?? [],
          typeFilter: query.type,
        });
        computedByItemId.set(item.id, computed);
        itemSummaries.push({
          id: item.id,
          code: item.code,
          name: item.name,
          unit: item.unit,
          categoryId: item.categoryId,
          category: item.categoryRef?.name ?? item.category ?? "",
          defaultImportPrice: Number(item.defaultImportPrice),
          defaultExportPrice: Number(item.defaultExportPrice),
          minStockAlert: item.minStockAlert,
          sortOrder: item.sortOrder,
          isActive: item.isActive,
          openingQty: computed.openingQty,
          openingAmount: computed.openingAmount,
          periodImportQty: computed.periodImportQty,
          periodImportAmount: computed.periodImportAmount,
          periodExportQty: computed.periodExportQty,
          periodExportAmount: computed.periodExportAmount,
          closingQty: computed.closingQty,
          closingAmount: computed.closingAmount,
          isLowStock: item.minStockAlert > 0 && computed.closingQty <= item.minStockAlert,
          isLocked: bal?.periodMonth === periodMonth ? bal.isLocked : false,
        });
      }

      const selectedItem =
        (query.itemId ? items.find((i) => i.id === query.itemId) : null) ?? items[0] ?? null;
      const selectedComputed = selectedItem ? computedByItemId.get(selectedItem.id) : null;

      const buildItemLedger = (
        item: (typeof items)[number],
        computed: ReturnType<typeof computeS2dLedger>,
      ) => {
        const bal = balanceByItem.get(item.id);
        return {
          itemId: item.id,
          itemCode: item.code,
          itemName: item.name,
          unit: item.unit,
          openingQty: computed.openingQty,
          openingAmount: computed.openingAmount,
          rows: computed.rows,
          periodImportQty: computed.periodImportQty,
          periodImportAmount: computed.periodImportAmount,
          periodExportQty: computed.periodExportQty,
          periodExportAmount: computed.periodExportAmount,
          closingQty: computed.closingQty,
          closingAmount: computed.closingAmount,
          isLocked: bal?.periodMonth === periodMonth ? bal.isLocked : false,
        };
      };

      const canManage =
        actor.isSuperAdmin || actor.permissions?.has("hotel.billing.manage") === true;
      const canLock = this.isManagerOrOwner(actor);
      const canImportExcel =
        actor.isSuperAdmin ||
        actor.isTenantOwner ||
        actor.permissions?.has("hotel.billing.manage") === true;

      return {
        hotelId,
        hotelName: scope.hotel.name,
        timeZone,
        currency: "VND",
        from,
        to,
        periodMonth,
        canManageItems: canManage,
        canLockPeriod: canLock,
        canInsertTransactions: canManage,
        canImportExcel,
        selectedItemId: selectedItem?.id ?? null,
        categories: categories.map((c) => ({
          id: c.id,
          name: c.name,
          sortOrder: c.sortOrder,
        })),
        items: itemSummaries,
        rooms: rooms.map((r) => ({ id: r.id, number: r.roomNumber })),
        ledger:
          selectedItem && selectedComputed ? buildItemLedger(selectedItem, selectedComputed) : null,
        ...(query.includeAllLedgers
          ? {
              ledgers: items.flatMap((item) => {
                const computed = computedByItemId.get(item.id);
                return computed ? [buildItemLedger(item, computed)] : [];
              }),
            }
          : {}),
      };
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async createCategory(
    userId: string,
    roleId: string,
    hotelId: string,
    input: CreateInventoryCategoryInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    const name = input.name.trim();
    try {
      const existing = await this.prisma.hotelInventoryCategory.findUnique({
        where: { hotelId_name: { hotelId, name } },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException(`Nhóm hàng "${name}" đã tồn tại.`);
      }
      return await this.prisma.hotelInventoryCategory.create({
        data: { hotelId, name, sortOrder: input.sortOrder },
      });
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async updateCategory(
    userId: string,
    roleId: string,
    hotelId: string,
    categoryId: string,
    input: UpdateInventoryCategoryInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const current = await this.prisma.hotelInventoryCategory.findUnique({
        where: { id_hotelId: { id: categoryId, hotelId } },
      });
      if (!current) {
        throw new NotFoundException("Không tìm thấy nhóm hàng.");
      }
      const nextName = input.name?.trim();
      if (nextName && nextName !== current.name) {
        const dup = await this.prisma.hotelInventoryCategory.findUnique({
          where: { hotelId_name: { hotelId, name: nextName } },
          select: { id: true },
        });
        if (dup) {
          throw new ConflictException(`Nhóm hàng "${nextName}" đã tồn tại.`);
        }
      }
      const updated = await this.prisma.hotelInventoryCategory.update({
        where: { id_hotelId: { id: categoryId, hotelId } },
        data: {
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        },
      });
      if (nextName && nextName !== current.name) {
        await this.prisma.hotelInventoryItem.updateMany({
          where: { hotelId, categoryId },
          data: { category: nextName },
        });
      }
      return updated;
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async deleteCategory(userId: string, roleId: string, hotelId: string, categoryId: string) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const current = await this.prisma.hotelInventoryCategory.findUnique({
        where: { id_hotelId: { id: categoryId, hotelId } },
        select: { id: true },
      });
      if (!current) {
        throw new NotFoundException("Không tìm thấy nhóm hàng.");
      }
      await this.prisma.hotelInventoryItem.updateMany({
        where: { hotelId, categoryId },
        data: { categoryId: null, category: "" },
      });
      await this.prisma.hotelInventoryCategory.delete({
        where: { id_hotelId: { id: categoryId, hotelId } },
      });
      return { id: categoryId };
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async createItem(
    userId: string,
    roleId: string,
    hotelId: string,
    input: CreateInventoryItemInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    const manualCode = input.code?.trim().toUpperCase().replace(/\s+/g, "_");
    try {
      let finalCode = manualCode || toAutoInventoryCode(input.name);
      if (manualCode) {
        const existing = await this.prisma.hotelInventoryItem.findUnique({
          where: { hotelId_code: { hotelId, code: finalCode } },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictException(`Mã hàng hóa "${finalCode}" đã tồn tại.`);
        }
      } else {
        const base = finalCode;
        let suffix = 1;
        while (
          await this.prisma.hotelInventoryItem.findUnique({
            where: { hotelId_code: { hotelId, code: finalCode } },
            select: { id: true },
          })
        ) {
          suffix += 1;
          finalCode = `${base.slice(0, 48)}_${suffix}`;
        }
      }
      const cat = input.categoryId
        ? await this.prisma.hotelInventoryCategory.findUnique({
            where: { id_hotelId: { id: input.categoryId, hotelId } },
          })
        : null;
      return await this.prisma.hotelInventoryItem.create({
        data: {
          hotelId,
          code: finalCode,
          name: input.name.trim(),
          unit: input.unit.trim(),
          categoryId: cat?.id ?? null,
          category: cat?.name ?? input.category?.trim() ?? "",
          defaultImportPrice: input.defaultImportPrice,
          defaultExportPrice: input.defaultExportPrice,
          minStockAlert: input.minStockAlert,
          sortOrder: input.sortOrder,
        },
      });
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async updateItem(
    userId: string,
    roleId: string,
    hotelId: string,
    itemId: string,
    input: UpdateInventoryItemInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const current = await this.prisma.hotelInventoryItem.findUnique({
        where: { id_hotelId: { id: itemId, hotelId } },
      });
      if (!current) {
        throw new NotFoundException("Không tìm thấy mặt hàng trong kho.");
      }
      const nextCode = input.code
        ? input.code.trim().toUpperCase().replace(/\s+/g, "_")
        : undefined;
      if (nextCode && nextCode !== current.code) {
        const dup = await this.prisma.hotelInventoryItem.findUnique({
          where: { hotelId_code: { hotelId, code: nextCode } },
          select: { id: true },
        });
        if (dup) {
          throw new ConflictException(`Mã hàng hóa "${nextCode}" đã tồn tại.`);
        }
      }
      const cat =
        input.categoryId !== undefined
          ? input.categoryId
            ? await this.prisma.hotelInventoryCategory.findUnique({
                where: { id_hotelId: { id: input.categoryId, hotelId } },
              })
            : null
          : undefined;
      return await this.prisma.hotelInventoryItem.update({
        where: { id_hotelId: { id: itemId, hotelId } },
        data: {
          ...(nextCode ? { code: nextCode } : {}),
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.unit !== undefined ? { unit: input.unit.trim() } : {}),
          ...(cat !== undefined
            ? { categoryId: cat?.id ?? null, category: cat?.name ?? "" }
            : input.category !== undefined
              ? { category: input.category.trim() }
              : {}),
          ...(input.defaultImportPrice !== undefined
            ? { defaultImportPrice: input.defaultImportPrice }
            : {}),
          ...(input.defaultExportPrice !== undefined
            ? { defaultExportPrice: input.defaultExportPrice }
            : {}),
          ...(input.minStockAlert !== undefined ? { minStockAlert: input.minStockAlert } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async deleteItem(userId: string, roleId: string, hotelId: string, itemId: string) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const current = await this.prisma.hotelInventoryItem.findUnique({
        where: { id_hotelId: { id: itemId, hotelId } },
        include: { _count: { select: { transactions: true } } },
      });
      if (!current) {
        throw new NotFoundException("Không tìm thấy mặt hàng trong kho.");
      }
      if (current._count.transactions > 0) {
        await this.prisma.hotelInventoryItem.update({
          where: { id_hotelId: { id: itemId, hotelId } },
          data: { isActive: false },
        });
        return { id: itemId, archived: true };
      }
      await this.prisma.hotelInventoryItem.delete({
        where: { id_hotelId: { id: itemId, hotelId } },
      });
      return { id: itemId, archived: false };
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async createTransaction(
    userId: string,
    roleId: string,
    hotelId: string,
    input: CreateInventoryTransactionInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const existing = await this.prisma.hotelInventoryTransaction.findUnique({
        where: { hotelId_idempotencyKey: { hotelId, idempotencyKey: input.idempotencyKey } },
      });
      if (existing) {
        return { id: existing.id, version: existing.version };
      }

      const [item, room, user] = await Promise.all([
        this.prisma.hotelInventoryItem.findUnique({
          where: { id_hotelId: { id: input.itemId, hotelId } },
        }),
        input.roomId
          ? this.prisma.room.findFirst({
              where: { id: input.roomId, hotelId },
              select: { id: true, roomNumber: true },
            })
          : Promise.resolve(null),
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { fullName: true, email: true },
        }),
      ]);

      if (!item) {
        throw new NotFoundException("Không tìm thấy mặt hàng đã chọn.");
      }
      if (input.roomId && !room) {
        throw new NotFoundException("Không tìm thấy phòng đã chọn.");
      }
      await this.assertPeriodUnlocked(hotelId, item.id, input.recordDate);

      const effectiveUnitPrice =
        input.type === "EXPORT_FREE" ? 0 : roundInventoryMoney(input.unitPrice);
      const totalAmount = roundInventoryMoney(input.quantity * effectiveUnitPrice);

      const created = await this.prisma.hotelInventoryTransaction.create({
        data: {
          hotelId,
          itemId: item.id,
          type: input.type,
          recordDate: plainDate(input.recordDate),
          voucherNo: input.voucherNo?.trim() || null,
          voucherDate: input.voucherDate ? plainDate(input.voucherDate) : null,
          roomId: room?.id ?? null,
          roomNumberSnapshot: room?.roomNumber ?? null,
          description: input.description.trim(),
          unitSnapshot: item.unit,
          quantity: roundInventoryMoney(input.quantity),
          unitPrice: effectiveUnitPrice,
          totalAmount,
          notes: input.notes?.trim() || null,
          idempotencyKey: input.idempotencyKey,
          createdByUserId: userId,
          createdByName: user?.fullName || user?.email || null,
        },
      });
      return { id: created.id, version: created.version };
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async createBatchTransactions(
    userId: string,
    roleId: string,
    hotelId: string,
    input: CreateInventoryBatchInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const [items, room, user] = await Promise.all([
        this.prisma.hotelInventoryItem.findMany({
          where: { hotelId, id: { in: input.lines.map((l) => l.itemId) } },
        }),
        input.roomId
          ? this.prisma.room.findFirst({
              where: { id: input.roomId, hotelId },
              select: { id: true, roomNumber: true },
            })
          : Promise.resolve(null),
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { fullName: true, email: true },
        }),
      ]);

      if (input.roomId && !room) {
        throw new NotFoundException("Không tìm thấy phòng đã chọn.");
      }

      const itemMap = new Map(items.map((i) => [i.id, i]));
      for (const line of input.lines) {
        if (!itemMap.has(line.itemId)) {
          throw new NotFoundException("Có mặt hàng không tồn tại trong kho.");
        }
        await this.assertPeriodUnlocked(hotelId, line.itemId, input.recordDate);
      }

      const createdIds = await this.prisma.$transaction(async (tx) => {
        const ids: string[] = [];
        for (let idx = 0; idx < input.lines.length; idx += 1) {
          const line = input.lines[idx];
          const item = itemMap.get(line.itemId)!;
          const lineKey = `${input.idempotencyKey}:${idx}`;
          const existing = await tx.hotelInventoryTransaction.findUnique({
            where: { hotelId_idempotencyKey: { hotelId, idempotencyKey: lineKey } },
            select: { id: true },
          });
          if (existing) {
            ids.push(existing.id);
            continue;
          }
          const effectiveUnitPrice =
            line.type === "EXPORT_FREE" ? 0 : roundInventoryMoney(line.unitPrice);
          const totalAmount = roundInventoryMoney(line.quantity * effectiveUnitPrice);
          const row = await tx.hotelInventoryTransaction.create({
            data: {
              hotelId,
              itemId: item.id,
              type: line.type,
              recordDate: plainDate(input.recordDate),
              voucherNo: input.voucherNo?.trim() || null,
              voucherDate: input.voucherDate ? plainDate(input.voucherDate) : null,
              roomId: room?.id ?? null,
              roomNumberSnapshot: room?.roomNumber ?? null,
              description: line.description.trim(),
              unitSnapshot: item.unit,
              quantity: roundInventoryMoney(line.quantity),
              unitPrice: effectiveUnitPrice,
              totalAmount,
              notes: line.notes?.trim() || null,
              idempotencyKey: lineKey,
              createdByUserId: userId,
              createdByName: user?.fullName || user?.email || null,
            },
          });
          ids.push(row.id);
        }
        return ids;
      });

      return { count: createdIds.length, ids: createdIds };
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async updateTransaction(
    userId: string,
    roleId: string,
    hotelId: string,
    txId: string,
    input: UpdateInventoryTransactionInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const current = await this.prisma.hotelInventoryTransaction.findUnique({
        where: { id_hotelId: { id: txId, hotelId } },
      });
      if (!current) {
        throw new NotFoundException("Không tìm thấy bút toán kho.");
      }
      if (current.voidedAt) {
        throw new BadRequestException("Bút toán đã hủy, không thể chỉnh sửa.");
      }
      if (current.version !== input.version) {
        throw new ConflictException(
          "Bút toán kho đã được cập nhật bởi người khác. Vui lòng tải lại trang.",
        );
      }
      await this.assertPeriodUnlocked(hotelId, current.itemId, toYmd(current.recordDate, "UTC"));
      await this.assertPeriodUnlocked(hotelId, current.itemId, input.recordDate);

      const room = input.roomId
        ? await this.prisma.room.findFirst({
            where: { id: input.roomId, hotelId },
            select: { id: true, roomNumber: true },
          })
        : null;
      if (input.roomId && !room) {
        throw new NotFoundException("Không tìm thấy phòng đã chọn.");
      }

      const effectiveUnitPrice =
        input.type === "EXPORT_FREE" ? 0 : roundInventoryMoney(input.unitPrice);
      const totalAmount = roundInventoryMoney(input.quantity * effectiveUnitPrice);

      const updated = await this.prisma.hotelInventoryTransaction.update({
        where: { id_hotelId: { id: txId, hotelId } },
        data: {
          type: input.type,
          recordDate: plainDate(input.recordDate),
          voucherNo: input.voucherNo?.trim() || null,
          voucherDate: input.voucherDate ? plainDate(input.voucherDate) : null,
          roomId: room?.id ?? null,
          roomNumberSnapshot: room?.roomNumber ?? null,
          description: input.description.trim(),
          quantity: roundInventoryMoney(input.quantity),
          unitPrice: effectiveUnitPrice,
          totalAmount,
          notes: input.notes?.trim() || null,
          version: { increment: 1 },
        },
      });
      return { id: updated.id, version: updated.version };
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async voidTransaction(
    userId: string,
    roleId: string,
    hotelId: string,
    txId: string,
    input: VoidInventoryTransactionInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const current = await this.prisma.hotelInventoryTransaction.findUnique({
        where: { id_hotelId: { id: txId, hotelId } },
      });
      if (!current) {
        throw new NotFoundException("Không tìm thấy bút toán kho.");
      }
      if (current.voidedAt) {
        return { id: current.id, version: current.version };
      }
      if (current.version !== input.version) {
        throw new ConflictException("Bút toán kho đã thay đổi. Vui lòng tải lại trước khi hủy.");
      }
      await this.assertPeriodUnlocked(hotelId, current.itemId, toYmd(current.recordDate, "UTC"));

      const updated = await this.prisma.hotelInventoryTransaction.update({
        where: { id_hotelId: { id: txId, hotelId } },
        data: {
          voidedAt: new Date(),
          voidReason: input.reason.trim(),
          version: { increment: 1 },
        },
      });
      return { id: updated.id, version: updated.version };
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async restoreTransaction(
    userId: string,
    roleId: string,
    hotelId: string,
    txId: string,
    input: RestoreInventoryTransactionInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    try {
      const current = await this.prisma.hotelInventoryTransaction.findUnique({
        where: { id_hotelId: { id: txId, hotelId } },
      });
      if (!current) {
        throw new NotFoundException("Không tìm thấy bút toán kho.");
      }
      if (!current.voidedAt) {
        return { id: current.id, version: current.version };
      }
      if (current.version !== input.version) {
        throw new ConflictException(
          "Bút toán kho đã thay đổi. Vui lòng tải lại trước khi hoàn tác.",
        );
      }
      await this.assertPeriodUnlocked(hotelId, current.itemId, toYmd(current.recordDate, "UTC"));

      const updated = await this.prisma.hotelInventoryTransaction.update({
        where: { id_hotelId: { id: txId, hotelId } },
        data: {
          voidedAt: null,
          voidReason: null,
          version: { increment: 1 },
        },
      });
      return { id: updated.id, version: updated.version };
    } catch (error) {
      this.handleStorageError(error);
    }
  }

  async upsertOpeningBalance(
    userId: string,
    roleId: string,
    hotelId: string,
    input: UpsertInventoryOpeningBalanceInput,
  ) {
    await this.access.resolveRoomScope(userId, roleId, hotelId);
    const actor = await this.access.loadActorContext(userId, roleId);
    if (input.isLocked !== undefined && !this.isManagerOrOwner(actor)) {
      throw new ForbiddenException(
        "Chỉ chủ khách sạn hoặc quản lý mới có quyền khóa/mở khóa kỳ sổ.",
      );
    }
    try {
      const item = await this.prisma.hotelInventoryItem.findUnique({
        where: { id_hotelId: { id: input.itemId, hotelId } },
        select: { id: true },
      });
      if (!item) {
        throw new NotFoundException("Không tìm thấy mặt hàng trong kho.");
      }
      const saved = await this.prisma.hotelInventoryOpeningBalance.upsert({
        where: {
          hotelId_itemId_periodMonth: {
            hotelId,
            itemId: input.itemId,
            periodMonth: input.periodMonth,
          },
        },
        create: {
          hotelId,
          itemId: input.itemId,
          periodMonth: input.periodMonth,
          openingQty: roundInventoryMoney(input.openingQty),
          openingAmount: roundInventoryMoney(input.openingAmount),
          isLocked: input.isLocked ?? false,
          updatedByUserId: userId,
        },
        update: {
          openingQty: roundInventoryMoney(input.openingQty),
          openingAmount: roundInventoryMoney(input.openingAmount),
          ...(input.isLocked !== undefined ? { isLocked: input.isLocked } : {}),
          updatedByUserId: userId,
        },
      });
      return {
        id: saved.id,
        periodMonth: saved.periodMonth,
        openingQty: Number(saved.openingQty),
        openingAmount: Number(saved.openingAmount),
        isLocked: saved.isLocked,
      };
    } catch (error) {
      this.handleStorageError(error);
    }
  }
}
