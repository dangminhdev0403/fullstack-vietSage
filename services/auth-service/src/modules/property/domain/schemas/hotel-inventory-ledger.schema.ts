import { z } from "zod";

const ymdRegex = /^\d{4}-\d{2}-\d{2}$/;
const ymRegex = /^\d{4}-\d{2}$/;

export const INVENTORY_TX_TYPES = ["IMPORT", "EXPORT_SALE", "EXPORT_FREE", "ADJUSTMENT"] as const;
export type InventoryTransactionType = (typeof INVENTORY_TX_TYPES)[number];

export const inventoryCategoryIdParamSchema = z.string().trim().min(1).max(120);
export const inventoryItemIdParamSchema = z.string().trim().min(1).max(120);
export const inventoryTxIdParamSchema = z.string().trim().min(1).max(120);

export const createInventoryCategorySchema = z.object({
  name: z.string().trim().min(1, "Vui lòng nhập tên nhóm hàng").max(120),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});
export type CreateInventoryCategoryInput = z.infer<typeof createInventoryCategorySchema>;

export const updateInventoryCategorySchema = createInventoryCategorySchema.partial();
export type UpdateInventoryCategoryInput = z.infer<typeof updateInventoryCategorySchema>;

export const inventoryLedgerQuerySchema = z.object({
  from: z.string().regex(ymdRegex, "Ngày bắt đầu phải có định dạng YYYY-MM-DD").optional(),
  to: z.string().regex(ymdRegex, "Ngày kết thúc phải có định dạng YYYY-MM-DD").optional(),
  itemId: z.string().trim().min(1).max(120).optional(),
  type: z.enum(INVENTORY_TX_TYPES).optional(),
  includeInactive: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .transform((v) => v === true || v === "true")
    .optional(),
  includeAllLedgers: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .transform((v) => v === true || v === "true")
    .optional(),
});
export type InventoryLedgerQuery = z.infer<typeof inventoryLedgerQuerySchema>;

export const createInventoryItemSchema = z.object({
  code: z.string().trim().max(60).optional(),
  name: z.string().trim().min(1, "Vui lòng nhập tên hàng hóa").max(160),
  unit: z.string().trim().min(1, "Vui lòng nhập đơn vị tính").max(40),
  categoryId: z.string().trim().max(120).nullable().optional(),
  category: z.string().trim().max(120).optional(),
  defaultImportPrice: z.coerce.number().finite().min(0).default(0),
  defaultExportPrice: z.coerce.number().finite().min(0).default(0),
  minStockAlert: z.coerce.number().int().min(0).default(0),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});
export type CreateInventoryItemInput = z.infer<typeof createInventoryItemSchema>;

export const updateInventoryItemSchema = createInventoryItemSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdateInventoryItemInput = z.infer<typeof updateInventoryItemSchema>;

export const createInventoryTransactionSchema = z.object({
  itemId: z.string().trim().min(1, "Vui lòng chọn mặt hàng").max(120),
  type: z.enum(INVENTORY_TX_TYPES),
  recordDate: z.string().regex(ymdRegex, "Ngày ghi sổ phải có định dạng YYYY-MM-DD"),
  voucherNo: z.string().trim().max(40).nullable().optional(),
  voucherDate: z
    .union([
      z.string().regex(ymdRegex, "Ngày chứng từ phải có định dạng YYYY-MM-DD"),
      z.literal(""),
      z.null(),
    ])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  roomId: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().min(1, "Vui lòng nhập diễn giải").max(300),
  quantity: z.coerce.number().finite().positive("Số lượng phải lớn hơn 0"),
  unitPrice: z.coerce.number().finite().min(0, "Đơn giá không được âm").default(0),
  notes: z.string().trim().max(500).nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(120),
});
export type CreateInventoryTransactionInput = z.infer<typeof createInventoryTransactionSchema>;

export const createInventoryBatchSchema = z.object({
  recordDate: z.string().regex(ymdRegex, "Ngày ghi sổ phải có định dạng YYYY-MM-DD"),
  voucherNo: z.string().trim().max(40).nullable().optional(),
  voucherDate: z
    .union([
      z.string().regex(ymdRegex, "Ngày chứng từ phải có định dạng YYYY-MM-DD"),
      z.literal(""),
      z.null(),
    ])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  roomId: z.string().trim().max(120).nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(120),
  lines: z
    .array(
      z.object({
        itemId: z.string().trim().min(1).max(120),
        type: z.enum(INVENTORY_TX_TYPES),
        description: z.string().trim().min(1).max(300),
        quantity: z.coerce.number().finite().positive("Số lượng phải lớn hơn 0"),
        unitPrice: z.coerce.number().finite().min(0).default(0),
        notes: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1, "Vui lòng thêm ít nhất 1 dòng hàng hóa")
    .max(30, "Tối đa 30 dòng mỗi lần ghi sổ"),
});
export type CreateInventoryBatchInput = z.infer<typeof createInventoryBatchSchema>;

export const updateInventoryTransactionSchema = z.object({
  type: z.enum(INVENTORY_TX_TYPES),
  recordDate: z.string().regex(ymdRegex, "Ngày ghi sổ phải có định dạng YYYY-MM-DD"),
  voucherNo: z.string().trim().max(40).nullable().optional(),
  voucherDate: z
    .union([
      z.string().regex(ymdRegex, "Ngày chứng từ phải có định dạng YYYY-MM-DD"),
      z.literal(""),
      z.null(),
    ])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  roomId: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().min(1, "Vui lòng nhập diễn giải").max(300),
  quantity: z.coerce.number().finite().positive("Số lượng phải lớn hơn 0"),
  unitPrice: z.coerce.number().finite().min(0, "Đơn giá không được âm").default(0),
  notes: z.string().trim().max(500).nullable().optional(),
  version: z.coerce.number().int().min(0),
});
export type UpdateInventoryTransactionInput = z.infer<typeof updateInventoryTransactionSchema>;

export const voidInventoryTransactionSchema = z.object({
  reason: z.string().trim().min(1, "Vui lòng nhập lý do hủy phiếu").max(500),
  version: z.coerce.number().int().min(0),
});
export type VoidInventoryTransactionInput = z.infer<typeof voidInventoryTransactionSchema>;

export const restoreInventoryTransactionSchema = z.object({
  version: z.coerce.number().int().min(0),
});
export type RestoreInventoryTransactionInput = z.infer<typeof restoreInventoryTransactionSchema>;

export const upsertInventoryOpeningBalanceSchema = z.object({
  itemId: z.string().trim().min(1).max(120),
  periodMonth: z.string().regex(ymRegex, "Kỳ sổ phải có định dạng YYYY-MM"),
  openingQty: z.coerce.number().finite().min(0, "Số lượng đầu kỳ không được âm"),
  openingAmount: z.coerce.number().finite().min(0, "Thành tiền đầu kỳ không được âm"),
  isLocked: z.boolean().optional(),
});
export type UpsertInventoryOpeningBalanceInput = z.infer<
  typeof upsertInventoryOpeningBalanceSchema
>;

export const inventoryExcelTemplateQuerySchema = z.object({
  periodMonth: z.string().regex(ymRegex, "Kỳ sổ phải có định dạng YYYY-MM").optional(),
});
export type InventoryExcelTemplateQuery = z.infer<typeof inventoryExcelTemplateQuerySchema>;
