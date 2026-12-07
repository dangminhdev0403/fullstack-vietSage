import { z } from "zod";

export const publicProposalKeySchema = z
  .string()
  .trim()
  .regex(/^trip_[A-Za-z0-9][A-Za-z0-9_-]{1,79}$/);
export const publicCandidateKeySchema = z
  .string()
  .trim()
  .regex(/^cand_[A-Za-z0-9][A-Za-z0-9_-]{0,74}$/);

export const CANONICAL_PUBLIC_PHONE_REGEX = /^\+?[0-9][0-9 .()-]{5,30}$/;

export const publicPhoneSchema = z
  .string()
  .trim()
  .regex(CANONICAL_PUBLIC_PHONE_REGEX, "Invalid phone number format");

export const createMarketplaceOrderSchema = z.object({
  serviceId: z.string().trim().min(1).max(80),
  quantity: z.number().int().min(1).max(100),
  requestedStartAt: z.string().trim().datetime().nullish(),
  partySize: z.number().int().min(1).max(100).nullish(),
  guestNote: z.string().trim().max(500).nullish(),
  idempotencyKey: z.string().trim().min(8).max(120),
});

export const createLocalMateOrderSchema = z.object({
  serviceId: z.string().trim().min(1).max(80),
  quantity: z.number().int().min(1).max(100).default(1),
  requestedStartAt: z
    .string()
    .trim()
    .datetime({ message: "requestedStartAt must be a valid ISO datetime" }),
  partySize: z.number().int().min(1).max(100),
  guestNote: z.string().trim().max(500).nullish(),
  idempotencyKey: z.string().trim().min(8).max(120),
});

export const createPublicLocalMateOrderSchema = z.object({
  proposalKey: publicProposalKeySchema,
  candidateKey: publicCandidateKeySchema,
  partySize: z.number().int().min(1).max(100),
  idempotencyKey: z.string().trim().min(8).max(120),
});

export type LocalMateOrderRequest = z.infer<typeof createLocalMateOrderSchema>;
export type PublicLocalMateOrderRequest = z.infer<typeof createPublicLocalMateOrderSchema>;

export const checkoutCartSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(120),
  guestNote: z.string().trim().max(500).nullish(),
});

export const marketplaceOrderIdSchema = z.string().trim().min(1).max(80);

export const marketplaceTransitionSchema = z.object({
  toStatus: z.enum(["ACKNOWLEDGED", "COMPLETED", "CANCELLED", "REJECTED"]),
  note: z.string().trim().max(500).nullish(),
});

export const cancelGuestOrderBodySchema = z
  .object({
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export type CancelGuestOrderBody = z.infer<typeof cancelGuestOrderBodySchema>;

export const marketplaceRevenueQuerySchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    serviceTenantId: z.string().trim().min(1).max(80).optional(),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, "from must be before to");

export const marketplaceSettlementStatusSchema = z.enum([
  "UNSETTLED",
  "READY_FOR_SETTLEMENT",
  "SETTLED",
]);

const marketplacePageFields = {
  page: z.coerce.number().int().min(1).max(1_000_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const marketplaceOrderListQuerySchema = z.object({
  ...marketplacePageFields,
  id: marketplaceOrderIdSchema.optional(),
  q: z.string().trim().max(160).optional(),
  roomNumber: z.string().trim().max(80).optional(),
  status: z
    .enum(["PENDING", "ACKNOWLEDGED", "COMPLETED", "CANCELLED", "REJECTED", "CLOSED"])
    .optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  sortBy: z
    .enum(["created", "orderNumber", "service", "quantity", "amount", "status"])
    .default("created"),
  sortDirection: z.enum(["asc", "desc"]).default("desc"),
});

export type MarketplaceOrderListQuery = z.infer<typeof marketplaceOrderListQuerySchema>;

export const settlementIdSchema = z.string().trim().min(1).max(80);

export const partnerSettlementQuerySchema = z.object({
  ...marketplacePageFields,
  status: marketplaceSettlementStatusSchema.optional(),
  serviceTenantId: z.string().trim().min(1).max(80).optional(),
});

export type PartnerSettlementQuery = z.infer<typeof partnerSettlementQuerySchema>;

export const batchSettleSchema = z.object({
  settlementIds: z.array(z.string().trim().min(1).max(80)).min(1).max(100),
});

export type CreateMarketplaceOrder = z.infer<typeof createMarketplaceOrderSchema>;
export type CheckoutCart = z.infer<typeof checkoutCartSchema>;
export type MarketplaceTransition = z.infer<typeof marketplaceTransitionSchema>;
