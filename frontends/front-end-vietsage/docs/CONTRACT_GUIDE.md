# Frontend API Integration Guide

## Purpose

This guide describes how frontend code should consume backend APIs, generated contracts, route handlers, and auth/session-sensitive flows.

## Standard API Flow

```txt
Route / UI
  ↓
Feature Hook or Query
  ↓
Feature Service
  ↓
Core HTTP Utility or Route Handler
  ↓
Backend API
```

## Contract Rules

- Generated API artifacts should live under `src/generated/`.
- Backend-backed feature types should use generated contracts or narrow wrappers around them.
- Do not invent response shapes that are not backed by a backend contract.
- Contract changes should be synchronized through the agreed API sync workflow before frontend assumptions change.

## HTTP Rules

- Do not introduce raw backend `fetch` calls in pages, layouts, or reusable UI components.
- Use feature services for domain API calls.
- Use core HTTP utilities for shared transport concerns.
- Use route handlers for BFF/proxy behavior and session-sensitive calls.
- Identity-document OCR uses the hotel-scoped authenticated BFF and the internal production OpenMRZ service; browsers never call an OCR host directly.
- Camera event photo viewing uses short-lived one-use tickets generated via POST /api/owner/hotels/:hotelId/camera/events/:eventId/photo-ticket; the browser exchanges the ticket directly with the local workstation loopback (127.0.0.1:8765) on-demand to keep image bytes off server proxies and caches.
- Feature services should not contain UI display decisions.

## Auth and Session Rules

- Backend remains the authentication and authorization source of truth.
- Frontend session state is a UX/session bridge, not the security authority.
- Server-rendered management workspaces load `GET /auth/me` through the auth feature service and
  treat `activeRole`, `permissions`, and `accessibleHotels` as one fail-closed context.
- Do not merge capabilities from the compatibility `roles` list. Use only the session-bound
  `activeRole` capability set returned by the backend.
- Do not persist the full capability or hotel-scope payload in the Auth.js cookie. Resolve it in a
  server-only boundary and require an explicit hotel ID from route or URL state.
- Refresh tokens and cookie persistence must stay in server-safe boundaries.
- Do not rotate refresh tokens in arbitrary Server Components.
- Client components must not access backend refresh tokens directly.
- Route protection must be consistent with backend authorization.

## Error Contract Rules

- Map API/backend errors before displaying them to users.
- Do not show raw provider, database, or backend error objects directly.
- Preserve stable backend error codes/titles where the UI needs deterministic handling.
- UI copy for errors should be user-facing and localized when required.

## KBTT Connection (Phase 1)

- BFF: `/api/hotel-ops/hotels/{hotelId}/kbtt/connection` supports GET, PUT, DELETE; POST uses `/connection/check` (with backwards-compatible `/api/owner` proxy). Backend paths omit `/api/hotel-ops` or `/api/owner`.
- GET reads stored status only. Provider authentication/checks happen only after an explicit connect, check, or re-login action; no polling, background reconnect, or guest submission.
- Read capability: `hotel.kbtt.view`; write capability: `hotel.kbtt.manage`. Navigation also accepts `hotel.dashboard.view` for active-session compatibility; this does not grant API access.
- PUT accepts only username (trimmed, 1–120 characters) and password (1–256 characters, whitespace preserved). Password is never prefilled, persisted to browser storage, or returned; completed mutation variables are scrubbed.
- Connection responses include the saved `username` for display and copying; `maskedUsername` remains for older clients. A missing or unreadable username is `null`; never display or copy the mask as the account. Passwords, tokens and encrypted credential fields are never returned.
- Responses contain only the confirmed KBTT status/CSLT metadata contract. Unknown fields are stripped; provider errors are translated through an allowlist; BFF responses use `Cache-Control: no-store`.
- Focused contract check: `node --test src/features/kbtt/kbtt-contract.test.mjs`.

## KBTT Declaration States

- Declaration submit acknowledges a local queue entry: `READY` with `providerCode: LOCAL_QUEUED`. Render “Đã xếp hàng” and prevent duplicate queue actions; this response does not confirm BCA acceptance. The backend worker owns transmission and Telegram delivery summaries.
- GET declarations optionally includes room-scoped `delivery` status with local queue counters and at most 20 recent issues, including departed stays. Preserve it through the BFF, validation, repository and query cache. The configured declarations tab refreshes this local GET while visible; it does not submit from a countdown or poll the provider. Missing or failed status reads never imply successful synchronization; `lifecycleEnabled: false` shows extension/checkout synchronization paused.
- Declaration status preserves `DRAFT`, `READY`, `SENDING`, `SUBMITTED`, `FAILED`, `UNKNOWN`, and `CANCELLED`; derived status additionally supports `MISSING_PROFILE`. List and detail contracts must accept the same backend states without coercing failures into drafts or success.
- Normal UI submission allows only missing profiles, drafts, ready declarations, or corrected failures. Public draft-save and submit operations reject `SENDING`, `UNKNOWN`, and `CANCELLED` with HTTP 409 / `KBTT_DECLARATION_LOCKED`, before changing data or contacting BCA. Unknown outcomes require reconciliation, not blind resubmission.
- Loading, failed reads, empty pages, and empty filtered results never imply successful submission. Success banners describe only the loaded page and require every row on that page to be `SUBMITTED`; filters must not change that conclusion. Client submission pauses while list data is unavailable or refreshing.

## Front desk validation and settlement

- KBTT search/status/nationality/check-in-date filters are sent through the existing resource/repository/BFF to the local declarations endpoint; filtering precedes pagination and totals match the filtered set. Changing a filter resets page 1. LOCAL_VALIDATION renders “Cần sửa dữ liệu”, separately from a provider rejection.
- Check-in validates entered document and birth-date values before confirmation and preserves values on error. Backend calendar/future-date validation also applies to primary/co-guests and reservation check-in. Year-only DOB remains YYYY locally and is mapped to BCA Y encoding only at the provider boundary; missing foreign residence validity is not filled from hotel departure.
- Settlement uses the existing folio summary invoice balance once issued (including prior invoice payments); only a pre-invoice view estimates from deposits. It compares entered amount with loaded remaining balance before issuing an invoice. It passes optional expectedBalanceAmount to the invoice endpoint for authoritative transactional checking, then rechecks the returned balance before payment. A mismatch must not be reported as successful checkout.
- Open room details resolve current room data after query invalidation. Extension UI requires a future departure later than the current one; the backend rejects shortening under its stay lock.

## Public LocalMate chat

- `/trangchu` calls same-origin `POST /api/localmate/public-chat`; browser code never receives the n8n webhook URL, chat key, or Knowledge API key.
- The BFF accepts a bounded message, stated location, supported locale, and at most eight bounded recent chat entries; it applies request-size and rate limits before forwarding server-to-server.
- Recent chat is untrusted conversational context only. The current Knowledge API result remains the sole factual source for every turn.
- The public n8n flow has no hotel or guest-session context. Missing location produces a follow-up question; supplied location is forwarded as `destination`, while the backend remains canonical for destination/province resolution and knowledge filtering.
- Empty knowledge returns deterministic clarification without spending a model call. Ambiguous grounded questions may ask one clarification with up to three suggestions.
- n8n may return bounded canonical `tourCode` references, never `proposalKey`, `candidateKey`, price, availability, or order success. The BFF exchanges those references with the backend for opaque, session-bound proposal tokens.
- Raw public-session tokens stay only in the `httpOnly` BFF cookie. Backend storage contains SHA-256 hashes. Proposal/candidate tokens are bound to the session, location, knowledge version, and expiry; changing location invalidates both.
- A proposal selection resolves directly through the backend and returns typed guide actions. Order creation requires both opaque `proposalKey` and `candidateKey`; the backend resolves service, guide, price, availability again and stores the canonical itinerary snapshot.
- The BFF validates n8n and backend response shapes, uses `Cache-Control: no-store`, and fails closed. It never synthesizes proposal/order success when an upstream fails.
- Telegram notification & bidirectional chat: When an order is paid (PAID status), the backend triggers Telegram notification to the assigned guide with inline action buttons (`mo:a:{orderId}` and `mo:r:{orderId}`). Guide acceptance transitions order to ACKNOWLEDGED. Replies from Telegram route to the customer's active web conversation box, and messages from the customer web box forward to the guide's Telegram chat. For development/testing, `simulate-payment` allows instant payment completion and triggers the guide notification loop without external payment gateways.

## Channex channel manager

- Owner room creation uses the private hotel-scoped room-type catalog through
  `/api/owner/hotels/{hotelId}/room-types`. Selecting a READY type defaults new room
  prices from its saved VND base; creating a type requires an explicit positive base
  price. Per-room price edits and dated ARI overrides do not change catalog prices.
  Owner room saves confirm local persistence only. Catalog price changes return
  `channexSync: "NOT_PUSHED"` and require a separate authorized Channex sync.

- `/channel-manager` consumes same-origin role-scoped BFF routes through the channel-manager repository/resource/hooks. Browser payloads never contain `CHANNEX_API_KEY` or the webhook secret.
- Every inventory row must include `channexMappingBlockers`; omission is a failed grid read, never an implicit ready state. Any blocker keeps read-only values/navigation available but disables availability, rate, open/close-sale, quick, and bulk mutation controls. Human-readable Vietnamese labels replace raw blocker codes. Bulk selection includes only rows with an explicit empty blocker array and never treats an empty selection as all rooms. Backend HTTP `409` / `CHANNEX_MAPPING_REQUIRED` remains authoritative against direct API bypass.
- Platform admins run idempotent Content Sync. Admin/owner users edit and save PMS ARI before explicitly pushing it to Channex. Readback is displayed as matched only when sampled availability and rate/restriction values equal the values sent.
- VietSage stores room prices in VND. A GBP Booking.com staging property uses the explicit `CHANNEX_STAGING_VND_TO_GBP_RATE` calibration, converted to Channex minor units; this calibration is rejected outside `staging.channex.io`. Existing Channex properties keep their live currency during Content Sync.
- The OTA tab reads the complete provider catalog from Channex `GET /channels/list` and connected-channel status from property-scoped `GET /channels`; do not hardcode a small test-provider list.
- Adapters using the common `room_rate_multioccupancy` contract and known rate fields render a native dynamic wizard from `params`/`rate_params`: test connection, load mapping details, map local rate plans, create inactive, run readiness, then require a separate confirmed activation. OAuth/listing/tree or unknown mapping fields fall back to the official Channex iframe. The one-time iframe URL stays only in component state; it is never stored in local/session storage.
- Manual booking-feed polling, Doctor results, and raw mappings stay under admin operational tools. The backend minute poller and authenticated webhook are the normal inbound paths.
- Real inbound certification tests use Channex Booking CRS or an official OTA test channel; the normal UI does not present PMS-local synthetic reservations as Channex-created bookings.
- A provider modification remains unacknowledged and creates a hotel-scoped reconciliation warning. Staff review the proposed dates, update PMS manually, then explicitly mark the warning resolved; the next feed pass acknowledges that revision. The UI never claims dates were automatically changed.

## Anti-patterns

- Raw `fetch` scattered in components.
- Route handlers that duplicate feature service logic without a session/proxy reason.
- Frontend-only authorization as the only protection layer.
- Handwritten API types that drift from generated backend contracts.
