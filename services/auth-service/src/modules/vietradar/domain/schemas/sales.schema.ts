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

export const businessStatusFilterSchema = z.enum([
  "OPERATIONAL",
  "FUTURE_OPENING",
  "CLOSED_TEMPORARILY",
  "CLOSED_PERMANENTLY",
  "UNKNOWN",
]);

export const BUSINESS_STATUS_LABELS: Record<
  z.infer<typeof businessStatusFilterSchema>,
  string
> = {
  OPERATIONAL: "Đang hoạt động",
  FUTURE_OPENING: "Sắp khai trương",
  CLOSED_TEMPORARILY: "Tạm đóng",
  CLOSED_PERMANENTLY: "Đã đóng",
  UNKNOWN: "Chưa xác định",
};

export function formatBusinessStatus(value: string | null | undefined): string {
  const raw = value?.trim();
  if (!raw) return BUSINESS_STATUS_LABELS.UNKNOWN;
  const upper = raw.toUpperCase() as keyof typeof BUSINESS_STATUS_LABELS;
  if (Object.hasOwn(BUSINESS_STATUS_LABELS, upper)) {
    return BUSINESS_STATUS_LABELS[upper];
  }
  if (Object.values(BUSINESS_STATUS_LABELS).includes(raw)) {
    return raw;
  }
  return BUSINESS_STATUS_LABELS.UNKNOWN;
}

const isoDateFilter = z.iso.date().or(z.literal("")).optional();

export const salesQuerySchema = z.strictObject({
  q: filterText.optional(),
  market: filterText.optional(),
  status: salesStatusSchema.or(z.literal("")).optional(),
  businessStatus: businessStatusFilterSchema.or(z.literal("")).optional(),
  firstSeenFrom: isoDateFilter,
  firstSeenTo: isoDateFilter,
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
