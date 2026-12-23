import { z } from "zod";

export const collectionPolicySchema = z
  .object({
    depositPercent: z.union([z.literal(30), z.literal(50), z.literal(100)]),
    holdMinutes: z.number().int().min(5).max(30),
    bankCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z][A-Z0-9]{1,24}$/),
    accountNumber: z
      .string()
      .trim()
      .regex(/^\d{4,32}$/),
    accountName: z.string().trim().min(2).max(120),
    environment: z.enum(["sandbox", "production"]),
    updatedAt: z.string().datetime().nullable(),
  })
  .strict();

export const depositsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    tab: z
      .enum(["requests", "hotels", "batches", "pending", "settled", "review"])
      .default("hotels"),
    hotelId: z.string().trim().min(1).max(100).optional(),
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
  })
  .refine((q) => !["pending", "settled"].includes(q.tab) || Boolean(q.hotelId));

export const depositSettlementItemSchema = z
  .object({
    code: z.string().trim().min(1).max(80),
    amount: z.number().int().positive(),
  })
  .strict();

const optionalReferenceSchema = z
  .string()
  .trim()
  .transform((val) => (val === "" ? undefined : val.toUpperCase()))
  .pipe(
    z
      .string()
      .regex(/^[A-Z0-9][A-Z0-9._/-]{2,119}$/)
      .optional(),
  )
  .optional();

export const depositSettlementSchema = z
  .object({
    hotelId: z.string().trim().min(1).max(100).optional(),
    all: z.boolean().optional(),
    code: z.string().trim().min(1).max(80).optional(),
    amount: z.number().int().positive().optional(),
    items: z.array(depositSettlementItemSchema).min(1).max(100).optional(),
    reference: optionalReferenceSchema,
    environment: z.enum(["sandbox", "production"]),
  })
  .strict()
  .superRefine((data, ctx) => {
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
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["hotelId"],
        message: "Vui lòng chọn khách sạn.",
      });
    }
  });

export const adminPayoutBatchIdParamSchema = z.string().trim().min(1).max(80);
export const adminHotelIdParamSchema = z.string().trim().min(1).max(80);

export const adminUpdateHotelPayoutAccountSchema = z
  .object({
    bankCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9._-]{1,24}$/, "Mã ngân hàng không hợp lệ."),
    accountNumber: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{4,32}$/, "Số tài khoản từ 4–32 ký tự."),
    accountName: z.string().trim().min(2, "Vui lòng nhập tên chủ tài khoản.").max(120),
  })
  .strict();

export const adminPayPayoutBatchSchema = z
  .object({
    environment: z.enum(["sandbox", "production"]),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const adminCancelPayoutBatchSchema = z
  .object({
    environment: z.enum(["sandbox", "production"]),
    reason: z.string().trim().min(1, "Vui lòng nhập lý do từ chối.").max(500),
  })
  .strict();

export const adminDirectPayHotelSchema = z
  .object({
    hotelId: z.string().trim().min(1).max(100),
    environment: z.enum(["sandbox", "production"]),
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    holdCodes: z.array(z.string().trim().min(1).max(80)).min(1).max(500).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export type CollectionPolicy = z.infer<typeof collectionPolicySchema>;
export type DepositsQuery = z.infer<typeof depositsQuerySchema>;
export type DepositSettlement = z.infer<typeof depositSettlementSchema>;
export type AdminUpdateHotelPayoutAccount = z.infer<typeof adminUpdateHotelPayoutAccountSchema>;
export type AdminPayPayoutBatch = z.infer<typeof adminPayPayoutBatchSchema>;
export type AdminCancelPayoutBatch = z.infer<typeof adminCancelPayoutBatchSchema>;
export type AdminDirectPayHotel = z.infer<typeof adminDirectPayHotelSchema>;
