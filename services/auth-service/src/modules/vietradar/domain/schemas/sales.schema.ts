import { z } from "zod";

export const salesStatusSchema = z.enum([
  "NEW",
  "CLAIMED",
  "CONTACTED",
  "DEMO_BOOKED",
  "WON",
  "CLOSED",
]);
export const salesUpdateStatusSchema = salesStatusSchema.exclude(["NEW"]);
export const salesIdSchema = z
  .string()
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

const filterText = z
  .string()
  .trim()
  .max(120)
  .refine((value) => !value.includes("\0"));
const positiveInteger = (max: number) =>
  z.union([z.string().regex(/^\d+$/).transform(Number), z.number()]).pipe(z.int().min(1).max(max));

export const salesQuerySchema = z.strictObject({
  q: filterText.optional(),
  market: filterText.optional(),
  status: salesStatusSchema.or(z.literal("")).optional(),
  batchId: salesIdSchema.or(z.literal("")).optional(),
  page: positiveInteger(1_000_000).default(1),
  limit: positiveInteger(100).default(25),
});

export const salesMutationSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("claim") }),
  z.strictObject({
    action: z.literal("update"),
    status: salesUpdateStatusSchema,
    notes: z
      .string()
      .trim()
      .max(2000)
      .refine((value) => !value.includes("\0"))
      .nullish(),
    nextFollowUpAt: z.iso.datetime({ offset: true }).nullish(),
  }),
]);

export type SalesQuery = z.infer<typeof salesQuerySchema>;
export type SalesMutation = z.infer<typeof salesMutationSchema>;
export type SalesStatus = z.infer<typeof salesStatusSchema>;
