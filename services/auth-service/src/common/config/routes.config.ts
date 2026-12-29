import { PublicRouteMatcher } from "./public-route.matcher";

// Keep this list minimal. Every route not listed here requires a valid access token.
export const PUBLIC_PATTERNS = [
  "/health",
  "/health/ready",
  // The internal BFF collector verifies its own service credential.
  "/internal/ops/telemetry/bff",
  "/internal/ops/telemetry/nginx",
  "/auth/login",
  "/auth/refresh",
  "/auth/scanner/account/login",
  "/auth/scanner/account/exchange",
  "/auth/scanner/account/refresh",
  "/auth/scanner/account/restore",
  "/auth/scanner/account/restore/preview",
  "/auth/scanner/account/restore/consent",
  "/biometric-workstations/authenticate",
  "/biometric-workstations/enroll",
  "/biometric-workstations/current",
  // StationServiceAlertsController validates the enrolled workstation bearer credential.
  "/biometric-workstations/service-alerts",
  "/camera-events/batch",
  "/camera-events/photo",
  // CameraController validates the enrolled workstation bearer credential.
  "/camera-inventory/sync",
  "/camera-live/station/sessions",
  "/camera-events/photo-tickets/redeem",
  // Bypass global JWT because they are protected by LocalmateKnowledgeKeyGuard
  "/localmate/knowledge",
  "/localmate/tours",
  "/public/localmate/sessions",
  "/public/localmate/session/active",
  "/api/v1/channel-manager/channex/webhook",
  // Public transport only; StripeWebhookController still requires a valid provider signature.
  "/webhooks/stripe",
  "/webhooks/sepay",
  // Public transport for Telegram webhook; TelegramWebhookController verifies X-Telegram-Bot-Api-Secret-Token
  "/integrations/telegram/webhook",
];

// Regex should be exceptional. Prefer exact paths in PUBLIC_PATTERNS.
export const PUBLIC_REGEX: RegExp[] = [
  /^\/guest\/(?:qr\/scan|session\/(?:me|close)|services|service-categories\/[^/]+\/services|requests|requests\/[^/]+\/cancel|messages|messages\/read|messages\/unread-summary|local-partners(?:\/categories|\/[^/]+)?|breakfast(?:\/(?:menu|orders(?:\/[^/]+(?:\/cancel)?)?))?|marketplace\/(?:categories|services(?:\/[^/]+)?|orders(?:\/[^/]+(?:\/(?:payment-session|cancel|conversation(?:\/messages)?))?)?|cart(?:\/(?:items(?:\/[^/]+)?|checkout))?|checkout))$/,
  /^\/breakfast\/media\/[^/]+\/[^/]+$/,
  /^\/emergency\/guest\/calls$/,
  /^\/payments\/webhook\/[^/]+$/,
  /^\/localmate\/(?:ai\/match|guides\/[^/]+|booking-candidate\/[^/]+)$/,
  /^\/public\/localmate\/(?:proposals(?:\/[^/]+\/select)?|candidates\/[^/]+|orders(?:\/[^/]+(?:\/payment-session|\/conversation(?:\/messages)?)?)?)$/,
  /^\/api\/v1\/channel-manager\/ical\/[^/]+(?:\.ics)?$/,
  /^\/(?:api\/v1\/)?channel-manager\/direct-booking(?:\/.*)?$/,
  /^\/api\/v1\/public\/booking(?:\/.*)?$/,
  /^\/camera-live\/station\/sessions\/[^/]+\/answer$/,
];

export const publicMatcher = new PublicRouteMatcher(PUBLIC_PATTERNS, PUBLIC_REGEX);
