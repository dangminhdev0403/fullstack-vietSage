import { z } from "zod";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const adminHotelReportsOverviewQuerySchema = z
  .object({
    range: z
      .enum(["today", "yesterday", "7d", "30d", "this_month"])
      .optional()
      .default("today"),
    from: z
      .string()
      .trim()
      .regex(DATE_REGEX, "Ngày bắt đầu (from) phải có định dạng YYYY-MM-DD")
      .optional(),
    to: z
      .string()
      .trim()
      .regex(DATE_REGEX, "Ngày kết thúc (to) phải có định dạng YYYY-MM-DD")
      .optional(),
    search: z.string().trim().max(120).optional(),
    activityLevel: z
      .enum(["all", "busy", "normal", "quiet", "inactive"])
      .optional()
      .default("all"),
    sortBy: z
      .enum(["occupancy", "checkIns", "checkOuts", "name", "lastActivity"])
      .optional()
      .default("occupancy"),
    sortDir: z.enum(["asc", "desc"]).optional().default("desc"),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  })
  .strict()
  .refine(
    (data) => {
      if (data.from && data.to) {
        return data.from <= data.to;
      }
      return true;
    },
    {
      message: "Ngày bắt đầu (from) không được lớn hơn ngày kết thúc (to)",
      path: ["from"],
    },
  );

export type AdminHotelReportsOverviewQuery = z.infer<
  typeof adminHotelReportsOverviewQuerySchema
>;

export const adminHotelReportDetailQuerySchema = z
  .object({
    range: z.enum(["7d", "14d", "30d"]).optional().default("14d"),
    from: z
      .string()
      .trim()
      .regex(DATE_REGEX, "Ngày bắt đầu (from) phải có định dạng YYYY-MM-DD")
      .optional(),
    to: z
      .string()
      .trim()
      .regex(DATE_REGEX, "Ngày kết thúc (to) phải có định dạng YYYY-MM-DD")
      .optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (data.from && data.to) {
        return data.from <= data.to;
      }
      return true;
    },
    {
      message: "Ngày bắt đầu (from) không được lớn hơn ngày kết thúc (to)",
      path: ["from"],
    },
  );

export type AdminHotelReportDetailQuery = z.infer<
  typeof adminHotelReportDetailQuerySchema
>;
