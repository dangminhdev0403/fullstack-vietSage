import { z } from "zod";
import type { RadarCommand } from "../types/radar-contract";

export const radarId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

export const radarCommand = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("claim") }),
  z.strictObject({
    action: z.literal("update"),
    status: z.enum(["CLAIMED", "CONTACTED", "DEMO_BOOKED", "WON", "CLOSED"]),
    notes: z.string().trim().max(2000).nullish(),
    nextFollowUpAt: z.iso.datetime({ offset: true }).nullish(),
  }),
]) satisfies z.ZodType<RadarCommand>;
