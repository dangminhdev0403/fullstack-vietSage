# PROJECT RULES

## Core Rules

- Before starting implementation, read and follow `docs/RULES.md` plus any relevant file in `docs/` for the task.
- Follow the shared [Type Safety and Review workflow](../../../docs/RULES.md#type-safety-and-review).
- For each implementation task, set a short mission name and keep the working plan aligned to that mission until completion.
- Prefer Server Components by default
- Do not fetch APIs directly inside UI components
- Use TanStack Query for async server state
- Keep business logic outside page components
- Reuse existing UI primitives before creating new ones
- Do not modify unrelated logic during UI redesign

## API Logging Rule (Mandatory)

- Development backend requests emit a redacted response log with prefix `[API_RES]`.
- Production browser consoles MUST NOT log API payloads, auth timing, tokens, session metadata, raw errors, or route context.
- Production server logs keep actionable `WARN`/`ERROR` events only; include request metadata, never response payloads.
- Apply logging centrally in `src/core/http/http-client.ts`; do not duplicate ad-hoc per page.
- If the format or environment policy changes, update this RULES file in the same task.

## API Transport Rule (Mandatory)

- Always use the central HTTP transports for backend API calls.
- Use `src/core/http/http-client.ts` (`httpClient` / `HttpClient`) as a pure browser/public/backend transport. It does not own auth refresh, retry loops, navigation, or browser logout event dispatch.
- Use `src/core/http/internal-api-client.ts` for same-origin authenticated browser BFF flows. It owns one retry through `POST /api/auth/refresh-session` and emits the single logout-required signal when refresh/retry fails.
- Use `src/core/http/http-server.ts` (`httpServer`) as a pure server transport for backend API calls that run in Route Handlers or server-only service paths with explicit `Authorization` or `accessToken`.
- Do not call backend APIs with raw `fetch`, raw `axios`, or ad-hoc request helpers from pages, layouts, UI components, or feature services.
- Keep APIs that do not require authentication in the `httpClient` flow.
- Keep authenticated server calls in the `httpServer` flow.
- Keep refresh + `unstable_update` only in cookie-writable Route Handler or Server Action boundaries.

## Entity Selection & UX Rules (Mandatory)

- **Dropdown Select for Entity IDs**: Forms requiring entity selection (such as Hotel, Room, User) MUST NOT ask the user to type raw UUID strings. You MUST fetch options from an API route and render a `<select>` dropdown displaying human-readable names and entity codes (e.g. `Khách sạn Grand Saigon (HSG)`).
- **Workspace Navigation & Session Fallbacks**: When adding new navigation items to `workspace-registry.ts`, `anyCapabilities` MUST include both the new domain capability (e.g. `platform.billing.view`) AND existing active session capabilities (e.g. `platform.roles.view`, `platform.hotels.view`) so currently logged-in users see the navigation item immediately without needing re-authentication.
- **SweetAlert2 Standard**: All confirm dialogs and alert notifications MUST use `SwalVietSage` (`src/libs/swal.ts`). Confirm dialogs must render with `reverseButtons: false` (Confirm button on left, Cancel button on right). Success alerts must show the OK button (`showConfirmButton: true`, `confirmButtonText: "OK"`). Error alerts must extract human-readable error details from backend response payloads, suppressing raw status codes.
- **Excel & Google Sheets Synchronization Standard**:
  - **Spreadsheet URL Auto-Persistence**: Frontends MUST auto-save entered Google Sheets / Excel URLs via a dedicated Zustand store with `persist` and `safeStorage` (e.g. `useMarketplaceAdminImportStore`) and auto-restore input state on load to eliminate repeated copying & pasting. Never read or write `localStorage` directly in feature components.
  - **Summary Metric Key Fallbacks**: Preview summary metric cards MUST handle backend key variations (`creates`/`create`, `updates`/`update`) with safe fallbacks (`creates ?? create ?? 0`) to prevent undefined or blank preview counts.

## UI Copywriting & Professional UX Text Rules (Mandatory)

When designing screens, building components, or adding modules:
- **Zero Technical & Dev Leakage**:
  - Never display raw backend role enums or codes (e.g. `SUPER_ADMIN` -> must render "Quản trị nền tảng", `TENANT_ADMIN` -> "Chủ cơ sở/Khách sạn").
  - Strictly forbidden to expose developer notes, architecture comments, or internal reminders in JSX/UI (e.g. "Nguồn dữ liệu có thể chuyển sang API...", "tuyệt đối không động đến...").
  - Never display raw HTTP error codes in toasts or dialogs (e.g. `(404 Not Found)`, `(403 Forbidden)`, `Mã lỗi 500`). Extract user-friendly error messages from backend payloads.
  - Never mention internal database or backend system concepts in end-user copy (e.g. "trong DB", "test đẩy lại BCA").
- **Zero Wireframe & Draft Residue**:
  - Never include wireframe numbering prefixes in headings, subtitles, or badges (e.g. `"01 / "`, `"02 / "`, `"03 / "`).
  - Never use developer test strings in placeholders, labels, or demo values (e.g. `"VD: Test, SGSTAR"` -> use `"VD: Grand Saigon, SGSTAR"`; `"dữ liệu kiểm thử"` -> `"dữ liệu vận hành"`).
- **Professional Hospitality Tone & No Hybrid Slang**:
  - Never use informal hybrid slang (e.g. `"full size"` -> `"ảnh gốc / bản gốc"`, `"Service Catalog / Danh mục dịch vụ"` -> `"Danh mục dịch vụ đối tác"`).
  - Eliminate redundant trailing filler phrases (e.g. `"tại đây"`, `"ngay tại đây."`, `"tại đây ạ"`). Phrasing must be crisp, polite, and hospitality-grade.
- **Structured i18n Hygiene**:
  - All public, guest, and multi-lingual flows must use localized dictionary strings, not hardcoded strings.
  - Never create duplicate translation keys with identical values (e.g. `messages.loadError` vs `messages.errorLoad`).
  - New dictionary keys must be defined across all 6 supported locales (`vi`, `en`, `zh`, `ko`, `ru`, `hi`).

## UI Theme Direction, Typography Floor & Ruthless Pruning Standards

The application follows the design language in `@DESIGN.md` and enforces the following rules:

### 1. Typography Floor & Scale
- **Absolute Floor**: Font sizes smaller than 12px (`text-xs` / 0.75rem) are STRICTLY FORBIDDEN. Never use arbitrary micro-classes (`text-[10px]`, `text-[11px]`, `text-[9px]`, sub-0.75rem).
- `text-xs` (12px): Reserved strictly for small status badges, compact timestamps, secondary tags, and short captions. Must meet WCAG AA contrast (>= 4.5:1).
- `text-sm` (14px): Standard body text, descriptions, table cells, filters, secondary labels.
- `text-base` (16px): Primary content, interactive inputs, navigation links, primary buttons.
- `text-xl` - `text-3xl` (20px - 30px): Section headings and main page titles (`font-bold` / `font-extrabold`).

### 2. Ruthless UI Pruning, Vibrant Button Palette & Anti-Clutter
- **Vibrant Button Color Standard**: Primary interactive buttons MUST use fresh, bright emerald (`bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs shadow-emerald-600/20`, matching `SWAL_CONFIRM_BTN_CLASS`). Secondary, Edit, and Close/Cancel buttons MUST use crisp light surfaces (`border border-slate-300 bg-white text-slate-700 hover:bg-slate-50` or soft emerald `border-emerald-200 bg-emerald-50 text-emerald-700`). Strictly avoid dark/murky near-black buttons (`bg-[#24473d]`, `bg-[#1c3831]`, `bg-[#1c5443]`, `bg-slate-900`) on light operational surfaces.
- **No Nested Cards**: Do not wrap cards inside cards purely for visual borders. Use purposeful whitespace and subtle surface elevation.
- **No Duplicate Actions**: Do not place multiple action buttons or links performing the same function in the same viewport.
- **No Giant Decorative Banners**: Avoid huge decorative banners that repeat existing page information.
- **No Blur Overload**: Avoid ambient blur or glow elements (`blur-[160px]`) that reduce contrast and distract users.
- **No Decorative-Only Badges**: Only display badges or indicators when they represent genuine dynamic data.

### 3. Dialog & Modal Layout Standard (Chuẩn Box Ngang - Cấm Tuyệt Đối Box Dọc)
- **BẮT BUỘC DÙNG BOX NGANG (Centered Horizontal Modal / Dialog)**:
  - Mọi màn hình popup thao tác, bảng dữ liệu, form nghiệp vụ, chi tiết đặt phòng, quản lý đoàn hoặc thao tác hàng loạt BẮT BUỘC thiết kế theo dạng **Box Ngang** căn giữa màn hình (`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 md:p-6 bg-slate-900/60 backdrop-blur-xs overflow-y-auto`).
  - Container box ngang: Rộng rãi (`max-w-4xl` đến `max-w-6xl`, chiều cao tối đa `max-h-[90vh]` hoặc `max-h-[92vh]`), bo góc chuẩn `rounded-2xl`, đổ bóng `shadow-2xl`, viền mỏng `border border-slate-200`, có thanh cuộn nội bộ mượt mà khi nội dung dài.
- **NGHIÊM CẤM DÙNG BOX DỌC (Side Drawer / Right Slide-Over Dọc)**:
  - CẤM TUYỆT ĐỐI thiết kế dạng Box Dọc (right-side drawer trượt từ cạnh phải và kéo dài suốt chiều dọc màn hình `fixed inset-y-0 right-0`) cho các màn hình nghiệp vụ, thao tác tác vụ hay hiển thị bảng dữ liệu.
  - Lý do: Box dọc chiếm một dải hẹp dọc toàn màn hình, bóp nghẹt các cột trong bảng dữ liệu, chèn ép thanh công cụ thao tác và để trống lãng phí phần lớn không gian màn hình bên trái.

### 4. Table Lean-Information Standard (Chuẩn Bảng Tinh Gọn - Tách Biệt Table & Detail View)
- **Mục đích của Table (Chỉ quét nhanh & chọn dòng)**:
  - Bảng dữ liệu (Table) CHỈ phục vụ mục đích quét mắt nhanh (fast scan), so sánh tổng quan và chọn dòng để thao tác hàng loạt.
  - **NGHIÊM CẤM nhồi nhét full thông tin hoặc text linh tinh vào Table**:
    - CẤM nhồi mã kỹ thuật/UUID dài ngoằng (`#RES-TC-OTA-Booking-882194...`), số điện thoại, giá phòng chi tiết, danh sách liệt kê số phòng (`P.101, P.102, P.103...`), hoặc diễn giải thời gian cồng kềnh trong các ô của bảng.
    - CẤM chồng 3-4 tầng text (multi-stacking) trong cùng 1 cell khiến hàng table bị phình to, lộn xộn, rối mắt.
    - Mỗi ô cell chỉ hiển thị duy nhất 1 thông tin cốt lõi (primary data point) với tối đa 1 badge/nhãn phân loại ngắn gọn.
- **Trách nhiệm độc quyền của Detail View (Xem chi tiết khi click vào row)**:
  - Mọi thông tin đầy đủ, chi tiết, mã booking dài, số điện thoại liên hệ, email, ghi chú đặc biệt, cấu trúc giá, danh sách phòng chi tiết và lịch sử giao dịch là **trách nhiệm độc quyền của màn hình Xem Chi Tiết (Box Ngang - Centered Modal)** khi người dùng nhấp vào dòng (row click) hoặc nút "Chi tiết".
  - Table chỉ đóng vai trò là "chỉ mục điều hướng" (Index / Overview), tuyệt đối không gánh thay vai trò của Detail View.

### 5. UI Verification Gate & Zero-Waste Protocol
- **Quy tắc miễn trừ kiểm thử khi sửa UI**:
  - Khi chỉnh sửa UI, CSS, Tailwind classes, khoảng cách, màu sắc, JSX layout, copy/text hoặc thêm presentation components:
    - **CẤM CHẠY**: Mọi test suites (`node --test`, `npm test`, `jest`, `vitest`, `playwright`), full-repo lint (`eslint .`), build bundling (`next build`), soi `git diff` file ngoài phạm vi, `node -e`.
    - **CẤM CHẠY**: `tsc --noEmit` khi chỉ chỉnh sửa CSS/styling hoặc đổi text thuần túy.
    - **Lệnh duy nhất được chạy**: `node scripts/verify-ui-rules.cjs` (< 1s). Chỉ chạy thêm `pnpm --dir frontends/front-end-vietsage exec tsc --noEmit` nếu có imports/types mới.
- All frontend changes must be verified clean with:
  ```bash
  node scripts/verify-ui-rules.cjs
  ```
  Auto-upgrade is available via `node scripts/verify-ui-rules.cjs --fix`.

## Data Fetching

- Use queries/\* hooks
- Use feature repositories for backend/BFF calls; existing service loaders may migrate incrementally.
- Avoid duplicate fetching: consolidate overlapping operational data windows on the same endpoint into one shared `@dangminhdev04032005/query-resource` query using backend indexed parameters/flags (such as `includeOverdue` + bounded `limit`), then derive narrower views in `useMemo` instead of issuing parallel `useEffect` `requestInternalApiEnvelope` + duplicate `useQuery` calls. Keep complex client aggregation/sorting only when combining distinct resources already loaded for the workspace (e.g., rooms + arrivals + OTA feed).

## React Query Rule (Mandatory)

- For every new or materially changed client-side API module, declare server-state capabilities with `@dangminhdev04032005/query-resource`, then consume its options through `useQuery`, `useInfiniteQuery`, or `useMutation` in queries/* or feature hooks.
- Do not write raw `queryKey` + `queryFn` or raw `mutationFn` configuration in pages, presentation components, or feature hooks. The only allowed direct TanStack Query configuration is the application-level `QueryClient` provider; hooks consume resource-generated options.
- Do not call backend APIs directly with raw fetch/axios inside page, layout, or presentational components.
- Repositories own transport selection, endpoints, DTO mapping, transforms, and pagination normalization. `@dangminhdev04032005/query-resource` remains independent of `fetch`, Axios, VietSage clients, and backend response envelopes.
- Resources own key factories, query/infinite options, mutations, local invalidation, prefetch/ensure, and cache patch/rollback operations.
- Feature hooks own permission checks, feature flags, enabled guards, filter normalization, cross-resource coordination, navigation, and UI feedback.
- Every response-affecting scope value and input must be represented in `scopeKey` or `inputKey`. Keys must be deterministic and JSON-serializable.
- Declare only supported capabilities. Domain commands are named mutations; do not add an untyped `extra` namespace or assume every module has full CRUD.
- Keep same-resource invalidation declarative in the mutation definition. Cross-resource effects must be explicit in a feature hook.
- Realtime handlers must use resource-generated keys/cache operations when a resource exists; do not duplicate key arrays.
- Use enabled guards for missing params/session to avoid premature requests and unnecessary 401 retries.
- Server-side (RSC/layout) fetches stay in server layers; React Query is the client cache/interaction layer.
- Frontend dependency management is rooted at `front-end-vietsage/package.json`. Do not create nested `package.json`, nested `node_modules`, `packages/*` workspaces, or a local copy of the query-resource package.
- Cross-project reuse is via `@dangminhdev04032005/query-resource`. Each project still writes its own repositories/resources around its own API contract.

## State Management (Zustand Standard)

- **Mandatory Existing Tech Stack Reuse**: Always reuse project-standard state patterns. Never introduce raw browser storage primitives, ad-hoc singletons, or nested React Context chains.
- Use Zustand for global client state, shared UI state, and storage-backed client state.
- Do not introduce ad-hoc global state through React Context, module-level mutable variables, or duplicated `useState` chains when the state must be shared across routes/components.
- **Strict Storage Ban**: Do not read/write `localStorage` or `sessionStorage` directly from feature components, pages, or hooks. Wrap all persistent client state in a Zustand store under `src/features/<feature>/store/` using `persist` / `createJSONStorage` and `safeStorage` (with in-memory fallback for SSR and tests).
- Keep Zustand stores minimal and client-only. Store UI/session preferences, persisted client selections, and cross-component client state there; do not mirror backend resources in Zustand.
- TanStack Query (`@dangminhdev04032005/query-resource`) for all server state.

## Auth & Routing Rules

- Keep route permission policy in one place: `src/lib/rbac.ts`.
- For Next.js 16 auth edge handling, use `src/proxy.ts` (not legacy `middleware.ts`).
- Protected route behavior is mandatory: unauthenticated user -> redirect to `/login?callbackUrl=<current-path>`.
- Protected route behavior is mandatory: authenticated but unauthorized role -> render `404` via `notFound()`.
- Enforce role checks in server layouts for protected route groups (`/guest`, `/staff`, `/admin`).
- Never redirect directly from raw `callbackUrl`; always resolve through `resolveSafeRedirect(...)`.
- Reject external callback URLs and unknown internal paths; fallback to role default path.

## UI Rules

- Use skill `/design-taste-frontend` + `/ui-ux-pro-max` only when creating brand new screens, layouts, or visual concepts
- Use skill `/design-taste-frontend` +`/frontend-design` only when improving or redesigning existing UI
- Keep responsive design mobile-friendly
- Reuse `components/ui/*` primitives first
- Do not modify unrelated business logic during UI redesign
- For synchronization tasks, follow root validation checklist at `docs/FRONTEND_SYNC_VALIDATION.md`

Avoid duplicating query boilerplate already handled by the resource system.

## Change Tracking Rule

- Follow the root `.hermes/plans` lifecycle in `../../../docs/RULES.md` for complex work. Routine fixes do not create planning logs.
- Update permanent documentation only when architecture, API contracts, operating procedures, or repository rules change.
- After completing a module, run a cleanup pass for lint warnings.

## Git Commit Rule (Mandatory)

- Follow the project's git commit rules whenever the user asks to commit or prepare commit-ready work.
- Inspect `git status --short` before committing.
- Do not include unrelated modified/untracked files in a commit.
- Do not revert user changes or generated work unless explicitly requested.
- Keep commits scoped to the mission name and completed plan.
- Use clear conventional commit-style messages when no stricter project-specific commit format is provided, for example `fix: stabilize auth refresh boundary` or `docs: update project rules`.
- Before reporting commit-ready work, list changed files, validation commands, and documentation updates.
