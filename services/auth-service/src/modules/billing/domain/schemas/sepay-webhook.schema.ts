import { z } from "zod";
import { plainDateAtTime, VIETNAM_TIME_ZONE } from "../../../../common/time/vietnam-temporal";

// The webhook and API v2 both use local Vietnamese wall time unless ISO was requested.
const transactionDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  .transform((value, ctx) => {
    try {
      return plainDateAtTime(value.slice(0, 10), value.slice(11), VIETNAM_TIME_ZONE);
    } catch {
      ctx.addIssue({ code: "custom", message: "Ngày giao dịch không hợp lệ" });
      return z.NEVER;
    }
  });
const text = z.string().trim().min(1).max(80);
const optionalText = z
  .union([z.string().trim().max(120), z.literal(0)])
  .nullish()
  .transform((value) => value || null);
const amount = z.number().int().nonnegative();

export const sepayWebhookPayloadSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^[1-9]\d{0,19}$/)]).transform(String),
  gateway: text,
  transactionDate,
  accountNumber: text,
  code: optionalText,
  content: optionalText,
  description: optionalText,
  transferType: z.enum(["in", "out"]),
  transferAmount: amount,
  referenceCode: optionalText,
});

export type SePayWebhookPayload = z.output<typeof sepayWebhookPayloadSchema>;

export const sepayTransactionPageSchema = z.object({
  status: z.literal("success"),
  data: z
    .array(
      z.object({
        id: z.guid(),
        transaction_date: transactionDate,
        account_number: text,
        bank_brand_name: text,
        transfer_type: z.enum(["in", "out"]),
        amount_in: amount,
        amount_out: amount,
        reference_number: optionalText,
        code: optionalText,
      }),
    )
    .max(100),
  meta: z.object({
    pagination: z.object({ current_page: z.number().int().positive(), has_more: z.boolean() }),
  }),
});
