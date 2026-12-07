import { z } from "zod";
import { canonicalGuestRequestStatuses } from "../guest-request-status";

export const jsonRecordSchema = z.record(z.string(), z.unknown());
export const hotelIdParamSchema = z.string().trim().min(1, "hotelId là bắt buộc");
export const requestIdParamSchema = z.string().trim().min(1, "requestId là bắt buộc");

export const guestRequestPriorityValues = ["NORMAL", "URGENT"] as const;
export const guestRequestPrioritySchema = z.enum(guestRequestPriorityValues);
export const staffRequestSortFields = [
  "room",
  "guest",
  "service",
  "priority",
  "status",
  "created",
] as const;

export const listStaffRequestsQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(160).optional(),
    roomNumber: z.string().trim().min(1).optional(),
    serviceItemId: z.string().trim().min(1).optional(),
    priority: guestRequestPrioritySchema.optional(),
    status: z.enum(canonicalGuestRequestStatuses).optional(),
    assignedToUserId: z.string().trim().min(1).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    sortBy: z.enum(staffRequestSortFields).optional(),
    sortDirection: z.enum(["asc", "desc"]).optional(),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export const requestSummaryQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(160).optional(),
    roomNumber: z.string().trim().min(1).optional(),
    serviceItemId: z.string().trim().min(1).optional(),
    priority: guestRequestPrioritySchema.optional(),
    assignedToUserId: z.string().trim().min(1).optional(),
  })
  .strict();

export const updateRequestStatusBodySchema = z
  .object({
    status: z.enum(canonicalGuestRequestStatuses),
    note: z.string().trim().max(1000).optional(),
    assignedToUserId: z.string().trim().min(1).nullable().optional(),
    priority: guestRequestPrioritySchema.optional(),
  })
  .strict();

export const updateRequestAssignmentBodySchema = z
  .object({
    assignedToUserId: z.string().trim().min(1).nullable().optional(),
    priority: guestRequestPrioritySchema.optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const createRequestEventBodySchema = z
  .object({
    note: z.string().trim().min(1).max(1000),
    visibility: z.enum(["GUEST", "INTERNAL"]).default("INTERNAL"),
    metadata: jsonRecordSchema.optional(),
  })
  .strict();

export const messageThreadIdParamSchema = z.string().trim().min(1, "threadId là bắt buộc");
export const listHotelMessagesQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(160).optional(),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    before: z.string().trim().min(1).optional(),
    cursor: z.string().trim().min(1).optional(),
  })
  .strict();
export const sendHotelMessageBodySchema = z
  .object({ body: z.string().trim().min(1).max(1000) })
  .strict();
export const markHotelMessageReadBodySchema = z
  .object({ readThroughMessageId: z.string().trim().min(1) })
  .strict();

export type ListStaffRequestsQueryInput = z.infer<typeof listStaffRequestsQuerySchema>;
export type RequestSummaryQueryInput = z.infer<typeof requestSummaryQuerySchema>;
export type UpdateRequestStatusBodyInput = z.infer<typeof updateRequestStatusBodySchema>;
export type UpdateRequestAssignmentBodyInput = z.infer<typeof updateRequestAssignmentBodySchema>;
export type CreateRequestEventBodyInput = z.infer<typeof createRequestEventBodySchema>;
export type ListHotelMessagesQueryInput = z.infer<typeof listHotelMessagesQuerySchema>;
export type SendHotelMessageBodyInput = z.infer<typeof sendHotelMessageBodySchema>;
export type MarkHotelMessageReadBodyInput = z.infer<typeof markHotelMessageReadBodySchema>;
