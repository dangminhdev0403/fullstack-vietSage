# Production Reliability, Isolation & Canary Runbook

## 1. Five Round-1 Targeted Regression Suites (Fast CI vs. Isolated E2E)

| # | Targeted Case | Fast Scoped Verification (CI-safe) | Isolated Long E2E (Run Separately) |
|---|---|---|---|
| 1 | Upload `413` via Nginx ingress + `x-request-id` echo on `413/502/504` | `python3 scripts/verify-production-nginx.py` & `python3 scripts/verify-production-nginx.test.py` | Local Docker Nginx with `deploy/nginx/docker-vietsage.conf` + 3-image near-ceiling upload test on isolated port/DB |
| 2 | Total-row debt defer & cancel-defer + read-back verification | `pnpm -C services/auth-service test -- --runTestsByPath src/modules/property/tests/revenue-book-total-debt-defer.regression.spec.ts` | Browser flow against isolated fixture DB (`revenue-book`) |
| 3 | `HOTEL_FRONTDESK` QR badge on another tab across 2 hotels | `node --test frontends/front-end-vietsage/src/features/hotel-ops/qr-badge-multi-hotel.regression.test.ts` | Dual-browser-context Playwright run with 2 synthetic hotels on isolated runtime |
| 4 | RBAC `TENANT_OWNER` vs `HOTEL_FRONTDESK` (allow + deny + classification) | `pnpm -C services/auth-service test -- --runTestsByPath src/modules/observability/tests/rbac-owner-frontdesk.regression.spec.ts` | Role sweep across isolated local runtime |
| 5 | `OCCUPIED` room missing active `GuestStay` (Pilot Watchdog) | `pnpm -C services/auth-service test -- --runTestsByPath src/modules/observability/tests/occupied-room-integrity-watchdog.spec.ts` | `node scripts/regression-fixtures.mjs seed --scenario orphaned_occupied` (isolated DB only) |

## 2. Nginx Ingress Structured Telemetry & Raw Error Log Invariant

- **Structured telemetry only (`vietsage_ingress` JSON):** `deploy/nginx/docker-vietsage.conf`, `deploy/nginx/docker-vietsage-tls.conf`, and `deploy/nginx/vietsage.conf` normalize paths through `map $uri $vietsage_route_group` and log allowlisted JSON fields only (`ts`, `request_id`, `host`, `method`, `route_group`, `status`, `bytes_sent`, `request_time`, `upstream_status`, `upstream_time`).
- **No raw `$uri`, no query strings, no client IP:** Client IP (`$remote_addr`, `$http_x_forwarded_for`), raw `$uri`, `$request_uri`, `$args`, and auth headers/cookies are strictly banned from `vietsage_ingress` and verified by `scripts/verify-production-nginx.py` + `scripts/verify-production-nginx.test.py`.
- **Raw stderr / Nginx `error_log` invariant:** Real Nginx verification confirmed Nginx's default error log still emits the full request URI (including query string) on HTTP `413`. Therefore raw stderr / `docker logs` MUST NEVER be ingested as an automated telemetry source or copied into incident payloads/Telegram alerts; raw error log access remains restricted break-glass operational diagnostics only.

## 3. Isolation & Sequential Locking Contract

A separate Git worktree alone is **not sufficient** for safe E2E/fixture testing:
- Every E2E or DB-fixture run MUST either use **isolated runtime + isolated fixture data/DB/ports/browser profile**, OR acquire the repository-wide sequential shared-runtime lock (`vietsage-shared-runtime.lock` inside `git rev-parse --path-format=absolute --git-common-dir`) as defined in `.agents/rules/zero-waste-validation.md#ui-browser-testing-and-hot-reload`.
- Never point local fixture or repro runs at production DBs, VPS hosts, or real BCA origins.

## 4. Explicit Read-Only Production Canary Policy

- Defined in `scripts/prod-canary-allowlist.mjs` and verified by `node --test scripts/prod-canary-allowlist.test.mjs`.
- Production canary runs **only** the explicitly allowlisted read-only `GET`/`HEAD` checks (`CANARY-NGINX-HEALTH`, `CANARY-API-HEALTH`, `CANARY-TRACE-ECHO`).
- **Never** auto-run the entire `safeInProd` set from `docs/testing/regression-catalog.json`.

## 5. Outbound Telegram Ops Alerting, Durable Delivery & Single Bridge Receiver

- **Atomic clustering & durable delivery outbox** (`OpsTelemetryService` on `OpsIncidentCluster`): uses atomic PostgreSQL `INSERT ... ON CONFLICT ("fingerprint") DO UPDATE` (zero lost counts under concurrent failures), persists `alertDeliveryState` (`PENDING` / `SENDING` / `SENT` / `DEAD_LETTER`), `telegramMessageId`, `alertRevision`, `alertDeliveredRevision`, and `alertAttemptCount`, acquires exclusive DB claims via `alertClaimToken` + lease `alertClaimedAt`, enforces bounded retries, and runs an independent periodic scanner (`flushPendingAlerts`) that retries due alerts and reclaims crashed `SENDING` leases without waiting for new HTTP traffic.
- **Outbound VPS/server sender** (`OpsTelegramAlertService`): uses dedicated `OPS_ALERT_TELEGRAM_BOT_TOKEN` (`@viet_sage_bot`) and `OPS_ALERT_TELEGRAM_CHAT_ID=-1005830729638`. Strictly outbound (`sendMessage`/`editMessageText` only); never runs `getUpdates` or `setWebhook`, and never shares the hotel `TELEGRAM_BOT_TOKEN`.
- **Single operational receiver**: `scripts/telegram-antigravity-bridge.mjs` uses `OPS_ALERT_TELEGRAM_CHAT_ID` for incident callbacks and keeps general commands on the separately configured operations groups, validates operator identity + incident/chat binding + double-click dedup on `prod_inc:<id>:<action>`, ignores plain replies to `#PROD_INCIDENT` alerts, and restricts actions strictly to local synthetic diagnosis/repro.

## 6. Pilot Watchdog Expansion Gate

- Only `OccupiedRoomIntegrityWatchdogService` (`OCCUPIED` without active `GuestStay`) is active in this pilot, with explicit `graceWindowMs`, `maxHotelsPerRun`, `maxRoomsPerRun`, and `queryBudgetMs`.
- Enforces read-only execution and query budget directly inside PostgreSQL (`SET TRANSACTION READ ONLY` + `set_config('statement_timeout', ..., true)`) and prevents overlapping runs both in-process and across instances (`pg_try_advisory_xact_lock`).
- Measure real `OPS_WATCHDOG_OCCUPIED_COMPLETED` cost (`scannedHotels`, `scannedRooms`, `queryDurationMs`, `budgetExhausted`) in staging/prod before approving any future money/inventory watchdog expansion.

## 7. Runtime configuration and verification

- Enable the incident recorder with `OPS_TELEMETRY_ENABLED=true` in the auth-service environment. The production image receives `RELEASE_SHA` from the resolved target commit. Leave `OPS_WATCHDOG_OCCUPIED_ENABLED` off until the pilot scope and query cost are approved.
- For BFF-originated incidents, provision the same dedicated `OPS_TELEMETRY_INGEST_TOKEN` at runtime in the frontend and auth-service. The frontend sends only allowlisted metadata to the internal collector. Keep the token out of client bundles and logs.
- Set the existing deploy bot credential in `OPS_ALERT_TELEGRAM_BOT_TOKEN` and the destination in `OPS_ALERT_TELEGRAM_CHAT_ID`. Enable the Windows callback receiver only for explicitly authorized operators.
- After deploying the Nginx and API changes, install the two `deploy/systemd/vietsage-nginx-incidents.*` units under `/etc/systemd/system`. Run `systemctl daemon-reload` and `systemctl enable --now vietsage-nginx-incidents.timer`. The timer uses the existing internal intake credential from the auth-service container. It reads only structured Docker stdout and sends only Nginx-generated 502/504 records with no upstream HTTP headers.
- The collector starts at activation time, retries from a bounded 30-minute cursor, and uses server-generated event receipts to deduplicate replay. The database persists incident delivery. The timer status and journal expose counts without raw access logs. Pause it with `systemctl disable --now vietsage-nginx-incidents.timer`.
- The PostgreSQL E2E regression in `services/auth-service/test/ops-telemetry.e2e-spec.ts` checks concurrent incident counts, persisted retry state, exclusive claim and message ID storage with a mock sender.
