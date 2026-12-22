import { z } from "zod";

export const collectionPolicySchema = z.object({
  depositPercent: z.union([z.literal(30), z.literal(50), z.literal(100)]),
  holdMinutes: z.number().int().min(5).max(30),
  bankCode: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,24}$/),
  accountNumber: z.string().trim().regex(/^\d{4,32}$/),
  accountName: z.string().trim().min(2).max(120),
  environment: z.enum(["sandbox", "production"]),
  updatedAt: z.string().datetime().nullable(),
}).strict();

export const depositsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  tab: z.enum(["hotels", "pending", "settled", "review"]).default("hotels"),
  hotelId: z.string().trim().min(1).max(100).optional(),
}).refine((q) => !["pending", "settled"].includes(q.tab) || Boolean(q.hotelId));

export const depositSettlementItemSchema = z.object({
  code: z.string().trim().min(1).max(80),
  amount: z.number().int().positive(),
}).strict();

export const depositSettlementSchema = z.object({
  hotelId: z.string().trim().min(1).max(100).optional(),
  all: z.boolean().optional(),
  code: z.string().trim().min(1).max(80).optional(),
  amount: z.number().int().positive().optional(),
  items: z.array(depositSettlementItemSchema).min(1).max(100).optional(),
  reference: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._/-]{2,119}$/),
  environment: z.enum(["sandbox", "production"]),
}).strict().superRefine((data, ctx) => {
  const hasBatch = Array.isArray(data.items) && data.items.length > 0;
  const hasSingle = Boolean(data.code) && data.amount !== undefined;
  if (!data.all && !hasBatch && !hasSingle) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["items"],
      message: "Vui lòng chọn ít nhất một đơn thu hộ để chốt chi trả.",
    });
  }
  if (!data.all && !data.hotelId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["hotelId"], message: "Vui lòng chọn khách sạn." });
  }
});

export type CollectionPolicy = z.infer<typeof collectionPolicySchema>;
export type DepositsQuery = z.infer<typeof depositsQuerySchema>;
export type DepositSettlement = z.infer<typeof depositSettlementSchema>;
