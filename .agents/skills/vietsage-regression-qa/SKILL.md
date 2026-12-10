---
name: vietsage-regression-qa
description: Execute VietSage regression testing, UI browser verification, local DB conflict fixture seeding/cleanup, and automatic bug harvesting into docs/testing/regression-catalog.json. Use whenever the user asks to test UI, re-test previous bugs, run regression checks, test recent edits, or log newly fixed operational bugs.
---

# VietSage Regression QA Playbook

Use this playbook to verify VietSage regressions with minimum wasted runtime, deterministic DB fixtures (when authorized), smart browser driver selection, and living bug memory in `docs/testing/regression-catalog.json`.

---

## 1. Trigger & Scope Routing

Translate natural-language user requests directly into scoped `node scripts/regression-catalog.mjs query` commands before inspecting files or launching browsers:

| User Prompt Pattern | Catalog Query Command | Notes |
| :--- | :--- | :--- |
| `"test lại phần vừa sửa"`, `"test commit mới"`, `"test thay đổi vừa rồi"` | `node scripts/regression-catalog.mjs query --changed --include-p0-smoke` | Targets cases intersecting changed files plus P0 smoke checks |
| `"test lại <module>"` (checkout, sơ đồ phòng, sổ doanh thu, OTA, KBTT, RBAC, admin, auth) | `node scripts/regression-catalog.mjs query --domain <domain>` | Domain slugs: `checkout`, `rooms_booking`, `reports_ledger`, `channel_rbac`, `kbtt_mobile`, `admin_ops`, `auth_visual` |
| `"test lại UI"`, `"test lại các lỗi trước đó"`, `"test lại lỗi cũ"`, `"rà lỗi regression"` | `node scripts/regression-catalog.mjs query --priority P0,P1 --status active,open_bug` | Default high-signal regression sweep |
| `"test lại toàn bộ"`, `"full regression"` | `node scripts/regression-catalog.mjs query --status active,open_bug,known_open_audit` (all non-retired cases) | Enforce BCA real-origin gate (require explicit user permission if project uses real BCA link) and local-only DB guard |

**Domain Alias Map**:
- `checkout`: trả phòng, checkout, thanh toán, hóa đơn, folio, phụ thu.
- `rooms_booking`: sơ đồ phòng, tape chart, đặt phòng, booking, gán phòng, đổi phòng, xung đột phòng.
- `reports_ledger`: sổ doanh thu, báo cáo, công nợ, dòng tiền, thống kê, xuất Excel.
- `channel_rbac`: OTA, Channex, đồng bộ kênh, phân quyền, RBAC, scope phòng/khách sạn.
- `kbtt_mobile`: KBTT, BCA, khai báo tạm trú, CCCD/OCR, Guest OS, mobile/app.
- `admin_ops`: quản trị nền tảng, super admin, marketplace, danh mục dịch vụ, cài đặt khách sạn.
- `auth_visual`: đăng nhập, phiên/cookie, điều hướng, visual/layout baseline.

**Mode Check**:
- **Verify-only** (`"test lại..."`, `"rà lỗi..."`): run checks, report findings, update catalog verification status (unless read-only audit mode forbids file edits). Do not edit application source.
- **Test & Fix** (`"test & fix UI"`, `"rà lỗi & fix"`): finish the sweep, batch root-cause fixes, re-run Tier 1 + failed Tier 3 checks, and harvest/update catalog entries. Do not commit or push unless explicitly authorized.

---

## 2. Pre-Flight Runtime & Lock Check

Before any browser check or DB fixture operation:

1. **Verify Local Services**: Confirm local ports are alive:
   - Frontend: port `3000` (`https://vietsage.localhost`, `https://booking.vietsage.localhost`)
   - Backend API: port `8080` (`https://api.vietsage.localhost` / `http://localhost:8080`)
   - Local Postgres: port `5433` (`localhost:5433/vietsage_auth`)
   - If a required service is down and starting it is within scope, start from repo root (`pnpm db:up`, `pnpm dev:api`, `pnpm dev:front`; never `cd` into subdirs).
2. **Acquire Shared Runtime Lock**: Follow [zero-waste-validation.md](../../rules/zero-waste-validation.md#ui-browser-testing-and-hot-reload):
   - Resolve common Git dir: `git rev-parse --path-format=absolute --git-common-dir`.
   - Atomically create `vietsage-shared-runtime.lock` inside it (`New-Item -ItemType Directory -Path $lockPath -ErrorAction Stop` in PowerShell, without `-Force`).
   - Record task/runner, purpose (`test` / `write` / `runtime`), checkout path, affected URLs/paths, and start timestamp in `owner.txt` inside the lock.
   - If already held, coordinate handoff with its owner or use an isolated worktree runtime; never steal a lock based on elapsed time.
3. **Record Evidence Baseline**: Note checkout path, git revision + relevant dirty files, frontend URL, and API target.
4. **Read Local Credentials (`account.json`)**:
   - The **main agent** reads root `account.json` (gitignored) directly for local dev login credentials.
   - Never ask the user to type local dev credentials.
   - Never copy, log, print, or commit passwords or tokens into docs, catalog files, screenshots, or reports.
   - When delegating to a browser subagent, pass only the specific role credentials needed for that batch.
5. **BCA Real-Origin Pre-Check Gate (Mandatory for any `REG-KBTT-*` / BCA case)**:
   - Whenever the selected scope includes any case marked `requiresUserApprovalOnRealBca: true` (`REG-KBTT-*` or any live BCA/KBTT flow), inspect the active BCA base URL / hotel KBTT origin configuration first (without printing credentials).
   - Treat **every origin other than the approved demo origin `https://api-kbtt.ai-vlab.com` (`demo_tich_hop`)** as a **real BCA link**.
   - If the project/hotel is currently configured with a real BCA link and the user has **not** explicitly approved running BCA cases on that real link in the current request: **DO NOT execute** live BCA cases (no login, connection check, refresh, sync, export/submit, extend, or checkout on BCA). Mark them `BLOCKED — real BCA link active; requires explicit user approval`, continue other non-BCA cases, and ask the user for explicit approval before executing any BCA case.
   - Pure offline unit tests in Tier 1 that do not send network requests to BCA endpoints remain safe to run.

---

## 3. 3-Tier Execution Pipeline (Zero-Waste + Maximum Reliability)

Execute tiers in order so broken invariants fail fast before spending browser turns.

### Tier 1 — Fast Static & Unit Lock (< 30s)

Run from repository root:

1. **Catalog & Doc Integrity**:
   ```bash
   node scripts/regression-catalog.mjs validate --check-md
   ```
2. **UI Static Gate**:
   ```bash
   node scripts/verify-ui-rules.cjs
   ```
3. **Mapped Automated Unit Tests**: Collect unique `unitTests` paths from the selected catalog entries and run only those targeted files:
   - Backend (Jest):
     ```bash
     pnpm -C services/auth-service test -- <backend-spec-files...>
     ```
   - Frontend (Node test runner):
     ```bash
     node frontends/front-end-vietsage/scripts/run-unit-tests.mjs <frontend-test-files...>
     ```
     (Or `node --experimental-strip-types --test <files...>` for standalone test files without path-alias loaders.)

### Tier 2 — Local DB Fixture Seeding (Authorized Only)

Run this tier **only** when the selected cases require reproducible DB states (e.g. room conflicts, overdue checkouts, ledger edge cases) **and** the user has explicitly authorized local DB intervention (e.g. *"được phép can thiệp db để tái hiện lại"*). If not authorized, mark DB-fixture-dependent cases `BLOCKED` and continue unaffected cases.

1. Seed only the required scenarios:
   ```bash
   node scripts/regression-fixtures.mjs seed --scenario <needed-scenarios|all>
   ```
2. **Capture Seeded Identifiers**: Record the exact room numbers, reservation codes, and IDs output by the fixture script. Pass those exact identifiers into Tier 3 browser prompts so verification never guesses data.
3. **Hard Safety Lock**: `scripts/regression-fixtures.mjs` is strictly locked to local `localhost:5433/vietsage_auth`. **NEVER** override connection targets to VPS, staging, or production databases.

### Tier 3 — Browser Verification (Smart Driver Selection + Role Batching)

#### Driver Decision Matrix

| Environment / Target | Primary Driver | Notes |
| :--- | :--- | :--- |
| Web UI in Antigravity IDE (`https://vietsage.localhost`, `https://booking.vietsage.localhost`) | **Built-in IDE `browser` subagent** (`invoke_subagent`, `TypeName="browser"`, `Model="flash"`) | Fastest, live IDE browser pane, DOM + network + console + screenshots; verify all claimed origins, verdicts, and screenshots against `BROWSER_HOST_FACTS` |
| Native desktop app (`app-local-VietSage`), audio overlap, Windows tray/notifications, explicit `agent-desktop` request, or CLI runner without IDE browser | **`agent-desktop`** (MCP `desktop_*` tools or `cmd /c agent-desktop ...`) | On Windows PowerShell, invoke via `cmd /c agent-desktop ...` to bypass `.ps1` execution policy blocks; keep headless by default unless user explicitly asks `--headed` |
| Deep CDP network trace, cookie/session metadata, or YOLO visual verification | **Chrome DevTools MCP** + `tools/visual-tests/analyze.py` | Use for catalog entries with `visualCaseId` mapped to `tools/visual-tests/cases.json` |

#### Role Batching Order (1 Login Per Role)

Group selected browser cases by role and execute in this order using accounts from root `account.json` (never include passwords in reports):

1. `TENANT_OWNER` (`tenant@vietsage.vn`)
2. `HOTEL_FRONTDESK` (`frontdesk@vietsage.vn`)
3. `HOTEL_FRONTDESK_ROOM_SCOPED` (`vsh.room101@vietsage.vn`)
4. `HOTEL_HOUSEKEEPING` (`housekeeping@vietsage.vn`)
5. `GUEST_PUBLIC` (`https://booking.vietsage.localhost`)

#### Browser Execution Guardrails

- Wait for route compilation and API readiness before the first click/assertion.
- For UI layout, typography, modal structure (Box Ngang), table legibility, or responsive regressions, align assertions with [ui-quality-promax](../ui-quality-promax/SKILL.md).
- If an unexpected Next.js Fast Refresh, full reload, or API restart interrupts a step, invalidate the affected capture/assertion, restore starting state after services settle, and rerun that step.
- For BCA/KBTT cases (`REG-KBTT-*` / `requiresUserApprovalOnRealBca: true`), enforce the **BCA Real-Origin Pre-Check Gate**: auto-run live browser/API steps **only** when verified on the approved demo origin `https://api-kbtt.ai-vlab.com` (`demo_tich_hop`) with synthetic guests. If the project is currently using a real BCA link, **stop and require explicit user permission** before executing any BCA case (report `BLOCKED` until approved). Never replay real guest queues into demo.

---

## 4. Cleanup, Fix Loop & Auto-Harvest Protocol

### Mandatory Cleanup (Always Run — Even on Failure)

1. If Tier 2 seeded any fixtures:
   ```bash
   node scripts/regression-fixtures.mjs clean
   ```
2. Release `vietsage-shared-runtime.lock`: delete `owner.txt` inside the lock directory, then remove the empty lock directory.

### Root-Cause Fix Loop (Only When Fixes Are Authorized)

When the user asked to test and fix (e.g. `"rà lỗi & fix"`, `"test & fix UI"`):

1. Complete the current verification sweep first so defects are cataloged cleanly.
2. Group confirmed `FAIL` items by root cause and apply minimal, root-cause fixes as one coherent batch (never mask symptoms, swallow errors, or hide backend crashes in UI).
3. Re-run Tier 1 validation (`verify-ui-rules.cjs`, mapped `unitTests`, plus scoped typecheck if types/imports changed).
4. Re-acquire `vietsage-shared-runtime.lock` (re-seed Tier 2 if required), re-verify every previously failed case in Tier 3 against the final candidate, then clean fixtures and release the lock.
5. Leave commits and pushes pending unless explicitly authorized by the user.

### Catalog Verification & Auto-Harvest

1. **Record Run Verdicts** (skip file edits in read-only audit mode):
   ```bash
   node scripts/regression-catalog.mjs verify --id <ID> --result <pass|fail|gap|blocked>
   ```
2. **Harvest Newly Discovered or Newly Fixed Bugs**:
   - First query `docs/testing/regression-catalog.json` (`node scripts/regression-catalog.mjs query ...`) to check for an existing match.
   - **New real bug** (operational, UI interaction, billing/calculation, conflict, RBAC, sync, or workflow): add an entry via `node scripts/regression-catalog.mjs add ...` (or edit JSON directly) with `symptom`, `rootCause`, `affectedFiles`, `roles`, `routes`, `steps`, `expectedInvariants`, and `automation`.
   - **Recurring bug**: increment `regressionCount`, elevate priority to `P0`, update context/affected files, and add or schedule permanent `unitTests`.
   - **Skip noise**: do not log typos, formatting/Prettier diffs, draft compile errors, or subjective styling tweaks.
   - **Regenerate & Validate**:
     ```bash
     node scripts/regression-catalog.mjs render
     node scripts/regression-catalog.mjs validate --check-md
     ```
   - In read-only audit mode, emit the proposed JSON entry directly in the report without modifying files.

### Bug Graduation Ladder (`none -> partial -> unit -> e2e`)

| Level | Meaning |
| :--- | :--- |
| `none` | Reproducible via manual/browser checklist only (temporary state for newly harvested low-risk or env-only bugs). |
| `partial` | Covered only by static gates or partial helper tests; core path still depends on live browser verification. |
| `unit` | Root-cause invariant is locked by automated Jest or Node unit/integration tests executed in Tier 1. |
| `e2e` | End-to-end automated flow or visual regression case (`tools/visual-tests/cases.json`) verifies full wiring. |

**Mandatory Graduation Policy**: Any `P0` financial/billing, RBAC/tenant-isolation, or booking-conflict bug — and **any** bug with `regressionCount >= 2` — MUST graduate to at least `unit` (and `e2e` if UI wiring caused the recurrence) so a third regression is blocked automatically in Tier 1.

---

## 5. Concise Report Template

Keep final reports structured and strictly evidence-backed. Separate Tier 1 code-test evidence from Tier 3 live-browser evidence; never report `PASS` for skipped, unrun, or blocked cases.

```markdown
### Regression QA Summary
- **Scope / Query**: `<command or domain>`
- **Baseline**: checkout `<path>`, rev `<sha>`, frontend `<url>`, API `<url>`
- **DB Fixtures**: `not used` | `seeded (<scenarios>) -> cleaned`
- **Tier 1 Static & Unit**: `validate --check-md` (<PASS/FAIL>), `verify-ui-rules.cjs` (<PASS/FAIL>), unit suites (<N passed / M failed>)

| ID | Domain | Driver (Unit / IDE Browser / agent-desktop) | Verdict | Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `REG-XXX` | `checkout` | Unit + IDE Browser | `PASS` | Unit `<spec>` passed; verified on `<route>` (`BROWSER_HOST_FACTS`) |
| `REG-YYY` | `rooms_booking` | IDE Browser | `BLOCKED` | Needs authorized DB conflict fixture (`--scenario ...`) |

### Catalog & Follow-ups
- **Harvested / Updated**: `<REG-IDs or none>`
- **Blockers / Gaps**: `<exact blocker or none>`
```
