import { z } from "zod";

export const nginxIngressSchema = z.strictObject({
  eventId: z.string().regex(/^[a-f0-9]{32}$/),
  requestId: z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/),
  status: z.union([z.literal(502), z.literal(504)]),
  routeTemplate: z.enum([
    "/other",
    "/api/health",
    "/webhooks/stripe",
    "/webhooks/sepay",
    "/payments/webhook/stripe",
    "/api/v1/channel-manager/channex/webhook",
    "/api/auth/:route",
    "/api/cccd-mobile/:route",
    "/api/v1/channel-manager/hotels/:hotelId/direct-booking/media",
    "/api/hotels/:hotelId/channel-manager/direct-booking/media",
    "/api/v1/channel-manager/:route",
    "/api/v1/public/booking/:route",
    "/api/v1/hotels/:hotelId/reports/:route",
    "/api/v1/hotels/:hotelId/stays",
    "/api/v1/hotels/:hotelId/reservations",
    "/api/v1/hotels/:hotelId/billing",
    "/api/v1/hotels/:hotelId/requests",
    "/api/v1/hotels/:hotelId/rooms",
    "/api/v1/hotels/:hotelId/:route",
    "/api/hotel-ops/:route",
    "/api/:route",
    "/socket.io/",
  ]),
});

export type NginxIngressEvent = z.infer<typeof nginxIngressSchema>;
