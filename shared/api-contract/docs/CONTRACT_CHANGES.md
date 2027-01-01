## 2027-01-01 — VietRadar trạng thái hoạt động cơ sở

- `GET /vietradar/leads` bổ sung tham số lọc tùy chọn `businessStatus` (`OPERATIONAL`, `FUTURE_OPENING`, `CLOSED_TEMPORARILY`, `CLOSED_PERMANENTLY`, `UNKNOWN`), khoảng thời gian ghi nhận `firstSeenFrom` / `firstSeenTo` (`YYYY-MM-DD`), và trường `businessStatus` trên `VietRadarLeadDto` hiển thị trạng thái hoạt động cơ sở từ dữ liệu quét BigQuery.

## 2026-12-31 — Đơn ăn sáng QR, lễ tân và Sổ doanh thu

- `GET /guest/breakfast/menu` và `GET /hotels/{hotelId}/breakfast/schedule` trả `serverNow`, `timezone`, `slotCutoffs` (mốc ISO cho từng ca). Ngày của khách có `slots`. Lịch lễ tân trả `availableSlots` và `allowance` theo phòng. `kitchenPrepSummary` chỉ tính các đơn đã duyệt còn cần phục vụ theo ngày và ca. Phiếu khách có `lockAt`, `canModify`, `canCancel`, `withdrawn` và lý do công khai. Không trả ghi chú nội bộ trên đường đặt của khách.
- `PUT /hotels/{hotelId}/breakfast/config` thêm `preparationMinutes` (0–240, mặc định 30), `includePerGuest` (mặc định false) và `includedValue` (VND mỗi suất, mặc định 0 nghĩa là bao gồm toàn bộ giá món chính hoặc combo). Giá thực đơn mới phải là số nguyên VND. Các ca không chồng lấn và nằm trong giờ phục vụ.
- `PUT /guest/breakfast/orders` và `PUT /hotels/{hotelId}/breakfast/orders` yêu cầu `expectedUpdatedAt` bằng `updatedAt` đã đọc, hoặc null khi chưa có bản ghi, và `expectedTotalAmount` bằng phụ thu sau đối trừ. Khi đặt lại sau khi rút, dùng phiên bản đơn đã rút từ phiếu khách hoặc `unorderedStays[].expectedUpdatedAt`. Lễ tân có thể gửi `confirm` để lưu và duyệt, `overrideReason` bắt buộc khi điều chỉnh sau chốt. Đặt hộ mới tự duyệt. Thay đổi từ QR đưa đơn về chờ xác nhận.
- `PATCH /guest/breakfast/orders/{orderId}/cancel` yêu cầu `expectedUpdatedAt`. Chỉ khách có đơn `SUBMITTED` còn hạn được rút. Đơn được đánh dấu `withdrawnAt`, không tính là từ chối.
- `PATCH /hotels/{hotelId}/breakfast/orders/{orderId}/status` yêu cầu `expectedUpdatedAt`. Chỉ nhận `SUBMITTED → CONFIRMED | CANCELLED` và `CONFIRMED → SERVED | NO_SHOW`. Hai kết quả âm cần `cancelReason`. Đơn `PREPARING` cũ được hiển thị và xử lý như đã duyệt, tiếp tục khóa khách sửa. Lỗi xung đột trả 409, tải lại đơn trước khi tiếp tục. Chỉ ghi phụ thu khi hoàn tất. Trên lịch, `billingPostStatus=VOIDED` phản ánh dòng đã bị đảo tiền.
- `GET /hotels/{hotelId}/folios/{folioId}/summary` thêm `breakfastCheckout` với `serviceDate`, `servingSlot`, `requiresResolution` hoặc null. Phải xử lý đơn đến hạn trước quyết toán. Đơn tương lai được rút khi trả sớm.
- Sổ doanh thu thêm nhóm hệ thống `system:breakfast` trong `serviceCategories` và `serviceCategoryRevenues`. Dùng `serviceCategoryId=system:breakfast` để lọc. `revenueLines[].breakfastDetails` giữ chi tiết phát sinh và đảo tiền. Excel xuất cột Ăn sáng, khi nhập bỏ qua và cảnh báo các dòng có khoản ăn sáng khác 0 để tránh nhập lại phát sinh tự động.
- **Tương thích triển khai** — Áp dụng migration `20261230171000_breakfast_frontdesk` trước khi chạy API mới. Cập nhật API, BFF và frontend cùng đợt. Màn hình đang mở từ phiên bản cũ cần tải lại vì các trường kiểm tra phiên bản và giá là bắt buộc.

## 2026-12-23 — Theo dõi đặt phòng OTA thu hộ

- `GET /channel-manager/hotels/{hotelId}/channex/ota-bookings?paymentCollect=OTA` lọc các booking Channex xác nhận OTA thu hộ trước khi tính số lượng, kênh và phân trang. Giá trị trả về là giá trị booking từ Channex. Bỏ tham số để giữ phạm vi truy vấn hiện tại.

## 2026-12-23 — Nhập đặt phòng Excel cho khách sạn

- `GET /hotels/{hotelId}/reservations/excel/template` tải mẫu Excel. `POST /hotels/{hotelId}/reservations/excel/preview` báo dòng tạo mới, cập nhật và lỗi. Chỉ `SUPER_ADMIN` có quyền `platform.hotels.manage` được dùng.
- `POST /hotels/{hotelId}/reservations/excel/commit` nhận lại file và phiên bản xem trước, kiểm tra lại dữ liệu rồi lưu cả file trong một giao dịch. Gửi lại cùng file đã nhập sẽ trả kết quả đã lưu.
- Mẫu mới có danh sách chọn kênh, hướng dẫn và hai dòng ví dụ được bỏ qua khi nhập. `preview.rows[].bookingSourceLabel` hiển thị kênh đã chọn. Danh mục gồm Tự đặt, các kênh từ danh mục công khai của Channex và đối tác đang hoạt động của khách sạn. File mẫu cũ vẫn nhập được.

## 2026-12-18 — Đặt phòng khi khởi tạo khách sạn

- Mẫu Excel khởi tạo có thêm trang tùy chọn `4_DatPhong`. Mỗi dòng là một đặt phòng đã gán số phòng trong `3_SoDoPhong`, tối đa 500 dòng. Giờ nhận và trả theo giờ Việt Nam, định dạng `dd/MM/yyyy HH:mm`.
- `POST /hotels/onboarding-excel/preview` và `commit` nhận thêm `payload.bookingRows`. Máy chủ kiểm tra lại lịch và sức chứa khi lưu. Lỗi đặt phòng chặn toàn bộ giao dịch kể cả khi chọn bỏ qua dòng phòng lỗi. Kết quả khởi tạo có thêm `createdBookingCount`. File cũ không có trang này vẫn hợp lệ.

## 2026-12-17 — Sổ doanh thu

- `PATCH /hotels/{hotelId}/reports/revenue-book/frontdesk-edit-permission` cho phép chủ tài khoản bật hoặc tắt quyền sửa ô của lễ tân.
- `PATCH /hotels/{hotelId}/reports/revenue-book/inline-cell` cập nhật một ô sổ doanh thu. Máy chủ kiểm tra quyền sửa và phạm vi khách sạn.

## 2026-12-17 — VietRadar

- `GET /vietradar/leads` trả danh sách theo `batchId`, thị trường, trạng thái và từ khóa. Mặc định 25 dòng, tối đa 100 dòng mỗi trang. Cần quyền `platform.radar.view`.
- `PATCH /vietradar/leads/{id}` nhận phụ trách hoặc cập nhật trạng thái, ghi chú và ngày hẹn. Cần `platform.radar.manage`. Máy chủ lấy người thao tác từ phiên. Trả 409 nếu đã có người nhận và 403 khi người khác muốn cập nhật.
- Hai tuyến dành cho tài khoản nền tảng với vai trò hiện hành `PLATFORM_SALES` hoặc `SUPER_ADMIN`. Thông tin xác thực BigQuery và Zalo chỉ nằm ở máy chủ.

## 2026-12-14 — Ghi nhận người đi qua vùng phòng

- Mỗi lần một người được theo dõi xuất hiện trong vùng phòng được coi là một lượt vào phòng, theo quy tắc vận hành. Sự kiện mới dùng `direction: IN`. Người còn trong cùng vùng chỉ tạo một lượt. Một lượt mới cần người đó đã được quan sát ngoài vùng ít nhất một giây.
- Cảnh báo chỉ áp dụng khi phòng được xác nhận Trống. Phòng đang dọn hoặc đang khóa tiếp tục được loại khỏi cảnh báo.
- `stats.roomEstimates` trả mảng rỗng để duy trì tương thích. Giao diện hiển thị nhật ký lượt qua vùng và giữ nguyên hướng của các sự kiện lịch sử.

## 2026-12-14 — Giám sát cửa phòng từ hành lang

- Mỗi vùng cửa đồng bộ một mã `door_<32 ký tự hex thường>` cố định để gán phòng độc lập. Mỗi lượt qua cửa có một `eventId`. Gửi lại cùng mã trong khách sạn chỉ ghi một lần.
- `GET /hotels/{hotelId}/camera/events` hỗ trợ `vacantEntryOnly=true`, trả thêm `events[].vacantEntry`, `stats.vacantEntryCount` và `stats.roomEstimates[]` gồm `roomNumber`, `estimatedPeople` trong kỳ.
- Cảnh báo chỉ áp dụng với lượt vào khi phòng vẫn Trống từ lúc xảy ra sự kiện. Máy chủ kiểm tra lại trước khi chuyển ảnh tới Telegram qua `POST /camera-events/photo`. Các lượt khác vẫn có trong nhật ký.

## 2026-12-09 — Bộ lọc phòng đặt trước

- `GET /hotels/{hotelId}/rooms?status=RESERVED` lọc phòng đặt trước. Khi bỏ qua `businessDate`, `byStatus.reserved` đếm phòng đặt trước và phòng trống có đặt trước hiệu lực trong toàn bộ phạm vi phòng được phép xem, kể cả phòng nằm ngoài trang kết quả hiện tại.

## 2026-12-08 — Mobile Intake Webhook Push (Stateless Check-in Auto-fill)

- Added stateless, hotel-scoped endpoints for the VietSage Mobile App under `/mobile-intake`:
  - `POST /mobile-intake/hotels/{hotelId}/push` (BFF proxy: `POST /api/mobile-intake/hotels/{hotelId}/push`): accepts Bearer token auth (`hotel.stays.manage` / `hotel.stays.check-in` + `HotelAccessService`), permissive partial guest payloads (`rawQr`, `guest`, or batch `items[]` up to 20), and delivers realtime `mobile_intake.received` exclusively to the latest active Check-in Box registered on Socket.IO `/request-realtime` (`mobile_intake.enter` / `mobile_intake.leave`). Drops cleanly (`delivered: false`, zero PII persisted) when no Check-in Box is open.
  - `GET /mobile-intake/hotels/{hotelId}/status` (BFF proxy: `GET /api/mobile-intake/hotels/{hotelId}/status`): reports active open Check-in Box count and targets for the hotel/operator.
- Retired legacy browser-pairing `/cccd-mobile` and `/api/cccd-mobile/**/sessions` endpoints while retaining `/api/cccd-mobile/hotels/{hotelId}/ocr` for PC document OCR.
- Synchronized `shared/api-contract/openapi/v1/openapi.json`, `openapi.yaml`, and `frontends/front-end-vietsage/src/generated/openapi/v1.ts` (402 paths verified).

## 2026-12-08 — Thông báo yêu cầu dịch vụ trên Trạm lễ tân

- `GET /biometric-workstations/service-alerts` và BFF `/api/biometric-workstations/service-alerts` dùng bearer token của trạm đã ghép. Khách sạn được xác định từ thông tin xác thực của trạm. API đọc dữ liệu và không gia hạn phiên trạm.
- Lần gọi đầu trả danh sách rỗng và `nextCursor`. Gửi đồng thời `after` (ISO 8601) và `afterId` (có thể rỗng) từ cursor để lấy tối đa 50 yêu cầu dịch vụ mới của khách còn chờ tiếp nhận. Trang rỗng giữ cursor hiện tại. Kết quả chỉ gồm mã yêu cầu, thời điểm, số phòng và cờ khẩn cấp.

## 2026-12-06 — Lock checkout price adjustments on unpaid/receivable checkout

- Extended `POST /hotels/{hotelId}/folios/{folioId}/checkout/issue-invoice` with optional additive boolean field `forReceivable` (default `false`):
  - When `forReceivable: true`, backend ignores checkout `adjustments` (`MANUAL_CHARGE` / `DISCOUNT`), disables `isEarlyDeparture` recalculation, and forces `hourlyCheckoutMode` to `"ON_TIME"` so receivable balances reflect strictly the authoritative base room and service charges; mismatched `expectedBalanceAmount` still fails closed with `CHECKOUT_BALANCE_CHANGED`.
  - Synchronized `shared/api-contract/openapi/v1/openapi.json`, `openapi.yaml`, and `frontends/front-end-vietsage/src/generated/openapi/v1.ts`.

## 2026-12-06 — Tenant-scoped BCA Submission Configuration (`Cấu hình gửi BCA`)

- Added hotel/tenant-scoped endpoints under `/hotels/{hotelId}/kbtt`:
  - `GET / PATCH /hotels/{hotelId}/kbtt/submission-config`: read and configure per-tenant daily submission limit (`null` = unlimited default), FIFO backlog processing toggle, date normalization policy (`STRICT_WINDOW` default or `CLAMP_OUTBOUND_TO_WINDOW`), and worker bounds (`batchSize`, `maxConcurrency`, `rateLimitPerMinute`, `maxRetryAttempts`, `retryBaseDelaySeconds`, `retryMaxDelaySeconds`).
  - `GET /hotels/{hotelId}/kbtt/submissions`, `GET /hotels/{hotelId}/kbtt/submissions/statistics`, `GET /hotels/{hotelId}/kbtt/submissions/{id}`: inspect persistent submission queue (`PENDING`, `PROCESSING`, `SUCCESS`, `FAILED`, `RETRY_WAIT`, `MANUAL_REVIEW`, `SKIPPED_EXEMPT`), immutable `originalCheckInAt`/`originalCheckOutAt`, daily quota usage (`Asia/Ho_Chi_Minh`), expired-window warnings, and append-only audit logs.
  - `POST /hotels/{hotelId}/kbtt/submissions/{id}/retry` and `POST /hotels/{hotelId}/kbtt/submissions/{id}/reconcile`: retry eligible failures (requiring explicit confirmation for ambiguous `RECONCILIATION_REQUIRED` items; optional audited `bypassDailyLimit`) or manually reconcile expired/ambiguous records (`MARK_SUBMITTED` | `DISMISS`).
  - `GET / POST /hotels/{hotelId}/kbtt/cccd-exceptions`, `PATCH /hotels/{hotelId}/kbtt/cccd-exceptions/{id}/approval`, `DELETE /hotels/{hotelId}/kbtt/cccd-exceptions/{id}`: manage tenant-isolated, keyed HMAC-SHA256 CCCD exemptions (masked display only; no plaintext storage; `DELETE` soft-revokes to `REVOKED` to preserve audit history).
- Extended `POST /hotels/{hotelId}/kbtt/declarations/{occupantId}/submit` with optional `{ bypassDailyLimit?: boolean }` request body while preserving zero-body compatibility.
- Applied additive Prisma migration `20261206090000_add_bca_submission_config` (`bca_submission_configs`, `bca_submission_queues`, `bca_cccd_exceptions`, `bca_submission_audit_logs`).
- Synchronized `shared/api-contract/openapi/v1/openapi.json`, `openapi.yaml`, and `frontends/front-end-vietsage/src/generated/openapi/v1.ts` (381 paths verified).

## 2026-11-30 — Xem ảnh lượt đếm trên Trạm lễ tân

- `POST /camera-inventory/sync` trả thêm `photoContexts` để xác nhận quyền sở hữu camera của trạm và cung cấp tên phòng hiện tại. Trạm cũ vẫn đọc được phản hồi `success`.
- `POST /hotels/{hotelId}/camera/events/{eventId}/photo-ticket` cấp vé xem ảnh một lần cho sự kiện thuộc khách sạn mà người dùng có quyền xem.
- `POST /camera-events/photo-tickets/redeem` xác thực vé và thông tin kết nối trạm, rồi trả `hotelId` và `eventId`. Trình duyệt đọc JPEG từ trạm cục bộ.

## 2026-11-30 — Đồng bộ camera Trạm lễ tân và gán phòng

- `POST /camera-inventory/sync` dùng bearer token của trạm đã ghép nối. Gửi danh sách đầy đủ gồm `cameraId`, `name`, `status`. Danh sách rỗng xác nhận trạm không còn camera. Đường dẫn nguồn hình và thông tin đăng nhập ở lại app.
- `GET /hotels/{hotelId}/cameras` trả thêm `assignment` và `connectionStatus`. Tình trạng camera dựa trên báo cáo từ trạm, độc lập với lượt đếm. `connectionStatus: null` biểu thị camera chưa đồng bộ hoặc đã được gỡ khỏi trạm.
- `PATCH /hotels/{hotelId}/cameras` yêu cầu quyền `hotel.stays.manage` và lưu cả danh sách gán trong một giao dịch. `roomId` bắt buộc khi `assignment` là `ROOM`, và là `null` với `AREA` hoặc `UNASSIGNED`.
- Sự kiện đồng bộ trễ dùng phòng có hiệu lực tại `occurredAt`. Migration bổ sung `20261130040000_camera_station_inventory` lưu tình trạng trạm và lịch sử gán phòng.
- Migration `20261130050000_scope_camera_events_by_hotel` giới hạn chống đếm trùng theo cặp khách sạn và mã sự kiện.
- Phiên xem trực tiếp dùng API `/hotels/{hotelId}/cameras/{cameraId}/live-sessions` và giới hạn theo camera, trạm đang chạy và quyền khách sạn. Trạm phản hồi SDP qua `/camera-live/station/sessions/{sessionId}/answer`.
- Production tạm dừng tạo và gia hạn phiên xem trực tiếp cho đến khi xác minh đóng được luồng hình trên trạm.

## 2026-11-30 — VietSage Scanner enrollment and account handoff

- A signed-in operator can approve a desktop scanner for a hotel they can access. The enrollment endpoint exchanges a short-lived, one-use code and its PKCE verifier for a workstation credential.
- New workstation credentials survive reopening, inactivity and ordinary staff sign-out. The current-workstation endpoint revokes the presented device credential. The legacy pairing path retains its expiration policy.
- A hotel with a valid connected workstation must explicitly disconnect it before enrolling another one. A conflicting enrollment leaves the current workstation active.
- Workstation status distinguishes a registered workstation from a live connection, so hotel staff can revoke an offline device. Only one workstation scan can wait for the same hotel at a time. A retransmission of a completed scan confirms the same transfer without overwriting it.
- Scanner account routes use a separate user session. Trusted browser restoration uses a short-lived one-use ticket. Explicit logout blocks further restoration for the linked session.

## 2026-11-28 — Service category revenue columns and individual booking lookup

- Revenue book adds serviceCategoryId filtering, ordered active serviceCategories, per-category serviceCategoryRevenues, and otherServiceRevenue for uncategorized or inactive categories. The response includes channelRevenue and removes openingBalance from displayed revenue aggregates.
- Arrivals view accepts individual-bookings alongside bookings and group-bookings. Individual bookings exclude group members while preserving hotel and assigned-room scope.
- OpenAPI JSON/YAML and frontend generated types synchronized. These changes use existing tables and require no database migration.

## 2026-11-26 — Cash movements ledger, receivable detail & submission idempotency, expense payment legs, revenue book notes, and unified booking lookup

- **Daily cash movements & receivable detail (`GET /hotels/{hotelId}/billing/cash-movements`, `GET /hotels/{hotelId}/billing/receivables/{receivableId}`, `POST /hotels/{hotelId}/billing/receivables/{receivableId}/collect`)**:
  - Added hotel-scoped `GET /hotels/{hotelId}/billing/cash-movements` with query filters (`from`, `to`, `paymentMethod`, `destinationAccount`, `movementType`, `page`, `pageSize`, `q`), returning business-day (`Asia/Ho_Chi_Minh`) actual receipts/disbursements, account breakdown with explicit unknown legacy bucket, and separated `undatedExpensePayments`.
  - Added `GET /hotels/{hotelId}/billing/receivables/{receivableId}` and extended `POST .../collect` with separate `idempotencyKey` (`submissionKey`/`legIndex`/`requestHash`), per-leg `destinationAccount`, and `collectedAt`.
  - Added optional `destinationAccount` across booking deposits (`BookingPayment`), counter checkout (`Payment.metadataJson`), and supplemental manual collections (`HotelRevenueCollection`).
- **Hotel expenses (`POST/PATCH /hotels/{hotelId}/expenses`, `POST /hotels/{hotelId}/expenses/{expenseId}/pay`)**:
  - Added `paymentAccount` on expense create/update/pay payloads and `idempotencyKey` on expense payment settlement; all mutations that change `paidAmount` record verified `HotelExpensePayment` legs.
- **Revenue book persisted notes (`PATCH /hotels/{hotelId}/reports/revenue-book/notes`)**:
  - Added hotel-scoped persisted notes endpoint with `accountKey`, `notes`, optional `roomId`, and optimistic concurrency guard `expectedPriorNote`.
- **Unified booking lookup (`GET /hotels/{hotelId}/arrivals`) & market reports (`GET /hotels/{hotelId}/reports`)**:
  - Added optional `view` query parameter (`bookings | group-bookings`) for past/current/future reservation and group lookup.
  - Separated actual earned revenue/P&L from on-books projected revenue (`projectedRoomNights`, `projectedRoomRevenue`, `onBooksRoomNights`, `onBooksRoomRevenue`), added `marketDimensions` (`nationality`, `roomType`, `room`, `partner`, `owner`), and accounted for `blockedRooms` in `availableRoomNights`.
- Synchronized `shared/api-contract/openapi/v1/openapi.json`, `openapi.yaml`, and `frontends/front-end-vietsage/src/generated/openapi/v1.ts` (323 paths verified).

## 2026-11-23 — Revenue book multi-filters, monthly MoM/YoY comparisons, and monthly revenue targets

- **Revenue book server-side filters (`GET /hotels/{hotelId}/reports/revenue-book`)**:
  - Added optional strict query parameters: `category` (`ROOM | MINIBAR | LAUNDRY | OTHER`), `paymentMethod` (`CASH | BANK_TRANSFER | CARD | OTHER`), `source` (`FOLIO | MANUAL | DEPOSIT | RECEIVABLE`), and `settlementStatus` (`SETTLED | UNPAID | OVERPAID`). Authoritative `summary` totals are recomputed over the filtered entries.
- **Monthly MoM/YoY comparisons, quarterly summary & revenue targets (`GET /hotels/{hotelId}/reports`, `PUT /hotels/{hotelId}/reports/targets`)**:
  - Extended report lookback window to 23 months so every month in `revenueByMonth` includes additive optional `previousMonthRevenue`, `momChangePercent`, `previousYearRevenue`, `yoyChangePercent`, `targetRevenue`, and `targetAchievementPercent`. Added optional `quarterlySummary` and `canManageTargets` fields.
  - Added private hotel-scoped `PUT /hotels/{hotelId}/reports/targets` (`hotel.billing.manage`, hotel-wide scope only) accepting `{ month: "YYYY-MM", targetAmount: number }` (`0` clears the month target). Targets are persisted under existing `Hotel.brandSettings.revenueTargets` with audit logging; no database schema migration is required.
  - Synchronized `openapi.json`, `openapi.yaml`, and generated frontend `v1.ts` types.

## 2026-11-18 — BCA same-day catch-up, temporary disconnect cooldown, exclusive facility isolation, and UNKNOWN reconciliation

- **System-owned daily sweep slots & 10-minute catch-up (`GET|PUT /hotels/{hotelId}/kbtt/auto-submit`)**:
  - Retired tenant-selected `autoSubmitTime`: `PUT /hotels/{hotelId}/kbtt/auto-submit` requires `autoSubmitEnabled: boolean`, rejects non-null `autoSubmitTime` with HTTP `400`, and persists `autoSubmitTime: null`. Synchronized controller Swagger schema, `openapi.json`, `openapi.yaml`, and generated frontend `v1.ts` types. Automated daily sweeps run only at fixed `12:00` and `21:00` slots in `Asia/Ho_Chi_Minh`, draining only same-current-day eligible unsent in-house arrivals (measured from authoritative stay check-in/arrival, never overridden by draft date edits) up to the slot cutoff across all pages (`take = 500` with `501` sentinel lookahead).
  - Outside the daily slots, eligible same-current-day records that were certainly not transmitted (including confirmed rate-limit `429` rejections, transient/scope failures during scheduled runs, newly corrected drafts, or records becoming eligible after BCA login/reconnect or enabling `autoSubmitEnabled`) are durably registered at the next strictly future 10-minute boundary (`12:07 -> 12:10`, `21:03 -> 21:10`, `12:10:00 -> 12:20`; deferrals crossing midnight are not auto-submitted and never alter arrival dates).
  - `GET /hotels/{hotelId}/kbtt/auto-submit` and declaration list delivery summaries expose `scheduleSlots: ["12:00", "21:00"]`, `timezone: "Asia/Ho_Chi_Minh"`, `nextScheduledSlotAt`, and `nextCatchUpAt` (reflecting only actual persisted pending catch-up runs, never fabricated when no run is scheduled). Declaration summaries expose optional `nextCatchUpAt` and `eligibilityState` (`ELIGIBLE_SAME_DAY`, `NEEDS_CORRECTION`, `PRIOR_DAY_MANUAL`, `RECONCILIATION_REQUIRED`, `SUBMITTED`).
- **Temporary disconnect, rate-limit `Retry-After`, exclusive facility ownership, and bounded `UNKNOWN` reconciliation (`GET|PUT|DELETE /hotels/{hotelId}/kbtt/connection`)**:
  - Failed provider reads suspend the hotel connection (`DISCONNECTED`, `lastErrorCode: KBTT_RETRY_PENDING`) and block delivery immediately. Two background read retries wait 10 seconds each; success restores only the same session generation.
  - Exhausted transient read retries, rate-limit `429` responses (respecting bounded `Retry-After` up to 60s), or transient network/5xx errors transition the connection to a temporary pause (`DISCONNECTED`, `lastErrorCode: KBTT_TEMP_DISCONNECTED`, `cooldownUntil`) while preserving saved credentials, `autoSubmitEnabled` intent, and the in-memory session without calling `revoke`. After cooldown, at most one coalesced bounded health probe per hotel runs when `autoSubmitEnabled` is true and either safe-unsent or `UNKNOWN` work exists (or on bounded explicit read recovery); a successful probe on the same connection generation restores `CONNECTED`, runs bounded read-only `UNKNOWN` reconciliation (settling confirmed BCA matches as `SUBMITTED` via CAS and marking proven nonacceptance on complete both-source reads as eligible for same-day catch-up while keeping incomplete reads as `UNKNOWN`), and schedules eligible same-day records for the next 10-minute boundary.
  - Exclusive `(normalized provider origin, CsltId)` facility ownership is enforced across hotels and tenants on connect, check, and dispatch (`KBTT_FACILITY_CONFLICT` HTTP `409` / fail-closed `DISCONNECTED` state without leaking other tenants' identities). Additive migration `20261118060000_unique_kbtt_connection_cslt_id` is prepared for database unique index enforcement.
  - Genuine authentication or refresh rejection (`401`/`403`) clears unusable RAM tokens and marks the connection `AUTH_FAILED` (`lastErrorCode: KBTT_AUTH_FAILED`) while preserving saved configuration and `autoSubmitEnabled` intent; manual re-login is required.
- Logout completes local cleanup before remote revocation. BCA revoke runs independently with three bounded attempts and 10-second delays; a remote failure cannot keep the local session connected. Logout/new login cancels old recovery work and fences stale connection/session generations across immediate, scheduled, and stay-sync dispatches.
- Connection GET remains local. Frontend recovery polling runs during both `KBTT_RETRY_PENDING` (10s) and `KBTT_TEMP_DISCONNECTED` (bounded 5s–15s cooldown interval) and stops immediately on terminal states (`CONNECTED`, `AUTH_FAILED`, `KBTT_SESSION_ENDED`, `KBTT_FACILITY_CONFLICT`), refreshing local queries once on recovery transition.

## 2026-11-17 — Both-country in-house BCA reconciliation

Added private GET reconciliation with force/localOnly options, both-country completion/error states, guest-level read-only merged rows and conservative evidence matching. No provider authentication or guest import from this endpoint.

## 2026-11-16 — Safe BCA accommodation summary after connection

- Connection GET/connect/check/disconnect responses now include `providerProfile` (state, nullable whitelisted accommodation summary, fetchedAt, safe error). Existing username is explicitly documented.
- Successful authentication/check fetches the profile; profile failure is distinct from authentication failure. Normal connection GET remains local, with no provider or token-refresh side effect.
- No migration, credentials, token or raw provider response is added to the public contract.

# Contract Changes

## 2026-11-16 — In-house BCA reconciliation

- Added private hotel-scoped `GET /hotels/{hotelId}/kbtt/reconciliation` (`hotel.kbtt.declarations.view`, `hotel.kbtt.declarations.manage`). Reads all active in-house stay occupants for the hotel and correlates them read-only against BOTH Vietnamese and foreign BCA resident/history lists.
- Supports optional `localOnly=true` for immediate local guest preview without provider calls, and `force=true` to refresh both provider groups concurrently while sharing in-flight queries.
- Bounded to Vietnam timezone local arrival dates; never alters PMS guest data, persists provider records, or authenticates credentials.
- Requires both country provider results to succeed before declaring complete reconciliation; partial failures remain visible without masking or defaulting unsent status.

## 2026-11-16 — Unified in-house BCA status

- Front desk in-house combines operational stays with per-occupant BCA evidence, detail editing and safe explicit failed-send retries. The retired kbtt tab remains an alias; one sidebar guest entry replaces duplicate lists. Automatic post-check-in delivery stays in the backend and respects current controls.
- Declaration GET adds optional bounded CSV `stayIds` (1–20 IDs, maximum 128 characters each). Filtering occurs at the hotel-scoped occupant query, retaining room permissions and existing pagination. No database migration or provider contract change.

## 2026-11-16 — Canonical guest profile and compact BCA drafts

- KBTT draft saves atomically update the canonical occupant and primary stay compatibility summary. Persisted draft JSON stores BCA-specific fields/lossless deltas, while the existing public draftPayload remains fully hydrated. Wire validation and transmitted snapshots are preserved.
- Data-only migration `20261116010000_compact_kbtt_draft_profiles` removes only exact reconstructible copies from the latest mutable drafts; no columns or submitted evidence are removed. Writer-stop deployment and separate database authorization are required; see `services/docs/KBTT_DRAFT_STORAGE.md`.

## 2026-11-16 — Immediate background BCA submission

- Declaration submit now validates and claims `SENDING`, starts an immediate backend call and returns without waiting for BCA. Check-in starts this same detached path after commit; receptionist submission no longer has queue actions or BCA popups. Provider acceptance and failures remain local saved evidence.
- Removed the `QUEUED` declaration-list status filter and the initial `READY / LOCAL_QUEUED` producer/scanner. Historical queued records are review items and are never automatically dispatched. Existing global/hotel delivery controls and independent lifecycle/batch capabilities remain in force.
- Initial delivery retains concurrency guards and immutable sent snapshots. Ambiguous or interrupted calls require reconciliation; no durable retry queue or automatic replay is introduced. No database schema change is required.

## 2026-11-13 — Hotel revenue book and off-catalog receipts

- Added private `GET /hotels/{hotelId}/reports/revenue-book` (`hotel.billing.view`), with optional paired `from`/`to` hotel-local dates, dated revenue/collections, opening/closing balances, deposit allocation transfers, and authoritative totals. Maximum 366 days and 10,000 accounts; oversized books fail explicitly.
- Added `POST .../entries`, `PATCH .../entries/{entryId}`, `POST .../entries/{entryId}/collections`, and `POST .../entries/{entryId}/void` (`hotel.billing.manage`). Standalone manual entries do not create catalog items, stays, invoices or platform charges. Creates/collections use content-checked idempotency keys; updates/collections/voids use row versions. Paid entries cannot be voided without resolving their collections.
- Persistence migration `20261113010000_hotel_revenue_book` is additive and requires separate database application. See `services/docs/HOTEL_REVENUE_BOOK_API.md` for reconciliation and historical-data limits.

## 2026-11-13 — Arrivals overdue inclusion & unified operational query window

- In `GET /hotels/{hotelId}/arrivals`, added optional `includeOverdue?: boolean` (and relaxed `from` to optional when `to` is supplied, keeping `to` required when `q` is omitted) and raised the `limit` cap from `100` to `200`.
- When `includeOverdue=true`, `ReservationsService.listArrivals` omits the lower date bound so Prisma queries `plannedCheckInAt < to` directly on the `[hotelId, status, plannedCheckInAt]` composite index, returning both un-checked-in overdue bookings and upcoming arrivals in one request.

## 2026-11-07 — Shared hotel BCA automatic-delivery switch

- Added private hotel-scoped `GET`/`PUT /hotels/{hotelId}/kbtt/auto-submit/enabled` with `{autoSubmitEnabled:boolean}`. Front desk declaration managers can toggle the same persisted hotel flag as tenant managers without changing credentials or schedule.
- Auto-submit configuration updates now preserve omitted fields. The switch pauses automatic queued initial, daily/continuation/recovery and lifecycle dispatch; delivery monitoring reports `PAUSED`. Local reads and writes never contact BCA.

## 2026-10-31 — Front desk arrivals search across all dates

- In `GET /hotels/{hotelId}/arrivals`, query parameters `from` and `to` are made optional when a search keyword `q` is provided. This allows real-time search across all arrival dates for reservations matching customer name, reservation code, group code, room number, or phone number. When `q` is omitted, both `from` and `to` remain required for bounded date queries.

## 2026-10-30 — Emergency isolation and receivable balance safety

- Emergency calls with an explicit location ID require a routable location owned by the authenticated guest session's tenant and hotel. An unavailable explicit location is rejected before call persistence; incident rollups preserve existing business state and never reopen resolved incidents.
- Transferring a stay to receivables derives the complete outstanding balance inside the transaction. An optional caller amount must match that balance, including applicable deposits and payments. Assignees must be active staff of the same hotel and tenant. Public request and success-response shapes remain unchanged.
- The additional operational indexes are prepared in `20261030210000_complete_hotel_ops_indexes`; database application is a separate release operation.

## 2026-10-28 — Hotel Reservations Schema Alignment & Group Endpoints

- **Reservation creation Swagger schema alignment (`POST /hotels/{hotelId}/reservations`, `POST /hotels/{hotelId}/reservations/bulk`, `POST /hotels/{hotelId}/reservations/group`)**:
  - Aligned Swagger schemas with runtime Zod definitions (`createReservationBodySchema` and `createBulkReservationsBodySchema`).
  - Added `chargeLines` supporting `ROOM_NIGHT` and `EXTRA` line items with `serviceDate`, `unitPriceSnapshot`, `quantity`, and `totalSnapshot`.
  - Added booking source attribution: `sourceCategory` (`DIRECT`, `OTA`, `TA`, `TRAVEL_AGENCY`, `CORPORATE`, `OTHER`), `sourcePartnerId`, and `bookingOwnerUserId`.
  - Added support for flexible room allocation via `allocations` array (`roomTypeId`, `quantity`, `rate`, `nightlyRateSnapshot`) and individual room rates (`roomRates`).
  - Updated `roomIds` bounds: 1 to 50 rooms (`minItems: 1`, `maxItems: 50`), with `roomIds` OR `allocations` fulfilling room requirements.
  - Rate snapshots (`rate`, `nightlyRateSnapshot`) accept string/number/null values; optional arrays and non-nullable text fields retain runtime nullability.
  - Generated types enforce independent name, arrival, departure and room-selection alternatives, including mixed date aliases.
- **Group operations & confirmation endpoints**:
  - Documented `GET /hotels/{hotelId}/reservations/groups/{groupCode}/confirmation` for printable group confirmation with room breakdown and financial summary.
  - Documented `POST /hotels/{hotelId}/reservations/group` alias sharing bulk reservation schema and response model.
  - Documented `GET /hotels/{hotelId}/reservations/confirmation-template` and `PUT /hotels/{hotelId}/reservations/confirmation-template` for custom hotel confirmation template configuration.
  - Documented `GET /hotels/{hotelId}/reservations/{id}/confirmation` for individual reservation confirmation sheets.
  - Synchronized generated TypeScript contract to `frontends/front-end-vietsage/src/generated/openapi/v1.ts`.

## 2026-09-22 — Health readiness

- Added public `GET /health/ready`. Success confirms the application can query PostgreSQL; dependency
  failure returns `503`. Existing `GET /health` remains process-only liveness.

- External Service Tenants now have one Platform-owned `MarketplaceCategory` on `ServiceTenantProfile`; Platform Admin assigns/reassigns it, Service Portal no longer accepts category or manually entered service-code input, and Service Items inherit that category. New spreadsheet rows leave the system-managed code blank; the backend generates it through the shared `MARKETPLACE_SERVICE` sequence, writes it back to the saved online sheet, and uses it for rename-safe updates. A failed writeback is reported as a warning and repaired on the next same-name sync instead of creating a duplicate. Spreadsheet rows use Vietnamese names plus optional `en`, `zh`, `ko`, `ru`, `hi` translations, numeric status (`1 - Hoạt động`, `2 - Tạm ẩn`), and numeric fulfillment (`1 - Phục vụ tại địa điểm`, `2 - Giao tận nơi`). Added tenant-scoped CSV service-item import/export/template endpoints with preview/commit conflict protection. Hotel service categories remain unchanged.

## Unreleased

- **Checkout manual settlement**: `POST /hotels/{hotelId}/invoices/{invoiceId}/payments/manual-confirm` now accepts only `method: MANUAL` and no longer accepts `cashReceived`; omitted booking-payment and receivable-collection methods default to `MANUAL`. Existing historical payment-method values are preserved.

- **LocalMate platform-fee Checkout (implementation in progress)**:
  - `MarketplacePricingConfig.localMatePlatformFeeRate` defaults to `15.00`; it is independent from `deliveryServiceFeeRate` and is snapshotted per LocalMate order.
  - LocalMate guest orders expose `payment` with string monetary fields: `status`, `currency`, `tourTotalAmount`, `platformFeeRateSnapshot`, `platformFeeAmount`, `guideRemainingAmount`, nullable `checkoutUrl`, and nullable `expiresAt`.
  - `POST /guest/marketplace/orders/:orderId/payment-session` creates or returns the order's idempotent Stripe Checkout Session. Guest-session ownership is mandatory.
  - `POST /webhooks/stripe` is JWT-public but requires a valid Stripe signature over the exact raw body. Browser redirects never mark payment paid.
  - Telegram guide notification becomes eligible only after payment is `PAID` or `NOT_REQUIRED`; the guide collects the snapshotted remaining amount directly.
  - LocalMate completion does not create a guide settlement, post the full tour amount to a hotel folio, or recognize the platform fee as hotel Marketplace revenue.
  - Dedicated LocalMate pricing configuration endpoints: `GET /localmate-admin/pricing-config` (requires `platform.localmate.view` or `platform.localmate.manage`) and `PATCH /localmate-admin/pricing-config` (requires `platform.localmate.manage`), enabling dedicated LocalMate platform fee configuration independent from Marketplace service fees.

- **Hotel room-type catalog (unreleased)**: Private `GET /hotels/{hotelId}/room-types`
  returns `{items:[{id,name,basePrice,readiness,roomCount}]}` including unresolved legacy names.
  `POST /hotels/{hotelId}/room-types` accepts `{name,basePrice}` (201 new, 200 existing,
  existing price unchanged). `PATCH /hotels/{hotelId}/room-types/{roomTypeId}/price`
  accepts `{basePrice}` and returns `channexSync:"NOT_PUSHED"`; neither endpoint pushes Channex.
  All routes require `hotel.rooms.view` for reads or `hotel.rooms.manage` for writes.
  `POST /hotels/{hotelId}/rooms` accepts exactly one of `roomTypeId`, `newRoomType:{name,basePrice}`,
  or legacy `type`; optional `price` remains a per-room override. Bulk create uses the same
  item contract; room updates accept `roomTypeId` or a resolvable legacy `type`, not both.
  The room response adds nullable `roomTypeId`. Invalid price/type input returns 400;
  inaccessible hotels return 403, foreign/missing catalog IDs 404, conflicts 409.
  The additive migration and guarded backfill/rekey ran on local `vietsage_auth`: 80 rooms
  reference 13 hotel-scoped types; six room/rate mappings now use catalog IDs without
  changing their Channex IDs. Other environments require their own preflight and approval.
  Content Sync and rate-writing ARI refuse unresolved catalog prices before provider writes;
  availability-only background pushes do not require a price.

- **Channex staging channel manager**:
  - Added hotel-scoped Content Sync, ARI Push, booking-feed poll, outage recovery, Doctor, mapping, and one-time Channel IFrame session endpoints under `/api/v1/channel-manager/hotels/{hotelId}/channex/*`.
  - Added exact public `POST /api/v1/channel-manager/channex/webhook`; requests require `X-Channex-Webhook-Secret` and a strict booking-event payload.
  - Provider API keys remain backend-only. Channel IFrame URLs are one-time, non-cacheable sessions; frontend/BFF payloads never accept Channex credentials.
  - Incoming bookings use transactional apply-then-ack, durable provider-ID deduplication, one reservation segment per OTA room, date-overlap-safe assignment, and manual reconciliation for modifications.
  - Added channel-manager persistence and `Reservation.roomTypeSnapshot` migration so unassigned OTA reservations still reduce the correct room-type availability.

- **LocalMate Web ↔ Telegram Bridge & Marketplace Order Conversation**:
  - Added additive Prisma schema fields: `MarketplaceService.localMateProfileId`, `MarketplaceOrder.assignedLocalMateProfileId`, `MarketplaceOrder.requestedStartAt`, `MarketplaceOrder.partySize`.
  - Added models: `LocalMateTelegramBinding` (unique private Telegram binding per guide), `LocalMateTelegramPairingToken` (hashed one-time pairing token), `MarketplaceConversation` (unique per order), and `MarketplaceConversationMessage` (bidirectional chat messages with delivery status, retry attempts, and Telegram tracking).
  - Added guest order conversation endpoints:
    - `GET /guest/marketplace/orders/:orderId/conversation`: returns conversation state and messages.
    - `POST /guest/marketplace/orders/:orderId/conversation/messages`: sends trimmed plain-text message (1..1000 chars) with client idempotency key (`clientMessageId`).
  - Added guest order cancel endpoint:
    - `PATCH /guest/marketplace/orders/:orderId/cancel`: allows guest to cancel a same-stay `PENDING` order, atomically restoring reserved service capacity.
  - Added server-side candidate resolution endpoint:
    - `GET /localmate/ai/booking-candidate/:candidateKey?hotelId=:hotelId`: validates guide qualification, active service link, and hotel province match, returning verified action payload without exposing private guide contact data.
  - Added bidirectional Telegram bridge:
    - Order creation dispatches protected order notification card with inline buttons (`mo:a:<orderId>` and `mo:r:<orderId>`).
    - Webhook routes `mo:` callbacks with Telegram identity validation against active bindings.
    - Guides reply using native Telegram Reply to route messages back to the exact order conversation; ambiguous no-reply messages prompt for Reply without leaking data; duplicate deliveries are deduplicated by `(telegramChatId, telegramMessageId)`.
    - Durable DB-backed retry with exponential backoff handles transient Telegram delivery failures; bot blocking marks binding `blockedAt` and ceases retries.
    - Text-only: strictly excludes WebRTC/audio/video calls and media attachments.

- **Hotel feature entitlements**:
  - Separated actor RBAC capabilities from hotel product entitlements.
  - Added generic `HotelFeatureEntitlement` model keyed by `(hotelId, featureKey)` with status `ENABLED` | `DISABLED`.
  - Defined two canonical feature keys: `guest.ai_floating_chat` (GuestOS LocalMate AI floating chat) and `frontdesk.hn2n_cccd_scanner` (HN2N/HN-212 persistent CCCD workstation).
  - Added permission `platform.hotel-features.manage` for listing and explicitly setting feature status (`GET|PUT /hotels/{hotelId}/features[/{featureKey}]`).
  - Added `enabledFeatures: string[]` projection to `/auth/me` accessible hotels and GuestOS session responses in deterministic canonical registry order.
  - GuestOS AI chat BFF (`/api/guest/chat`) returns HTTP 403 `FEATURE_NOT_ENABLED` before any n8n call when `guest.ai_floating_chat` is disabled.
  - Biometric workstation pairing, status, and scan initiation are blocked when `frontdesk.hn2n_cccd_scanner` is disabled, while disconnect/revocation remains allowed. Mobile QR, OpenMRZ upload, and manual check-in flows remain fully available.

- **Hotel-centered LocalMate geospatial knowledge**:
  - Removed the redundant tour `destination` field from create/update contracts. The repair migration first preserves legacy destination text in the canonical province/content fields, installs any missing taxonomy columns/indexes, then drops the legacy column.
  - Tour taxonomy retains all persisted scopes (`LOCAL`, `REGIONAL_DAYTRIP`, `INTERPROVINCIAL`); unmatched records remain explicitly `UNCLASSIFIED` instead of being assigned to an arbitrary province.
  - Added optional paired service coordinates for LocalMate profiles and destination coordinates for tour knowledge, with database, backend Zod, and BFF range/pair checks.
  - `GET|POST /localmate/knowledge` accepts optional server-derived `hotelId` and bounded `radiusKm` (`1..300`, default `50`). Without an explicit destination, the backend bounds candidates around the persisted hotel coordinates, calculates Haversine distance, and returns `distanceKm` plus `metadata.locationScope`.
  - Records without coordinates remain available only through bounded area/province fallback. Raw guide coordinates are not exposed in the knowledge response.
  - The GuestOS BFF derives `hotelId` from the authenticated guest session; browser input cannot select another hotel. n8n forwards the hotel scope and consumes backend-bounded results instead of filtering a full list.

- **LocalMate Knowledge machine-to-machine boundary and proxy retirement**:
  - Converted `GET|POST /localmate/knowledge` and `GET /localmate/tours` from anonymous public endpoints to machine-to-machine endpoints requiring `X-VietSage-Knowledge-Key` header with constant-time validation (`LOCALMATE_KNOWLEDGE_API_KEY`). Missing or invalid key returns HTTP 401; unconfigured server key in non-production returns HTTP 503.
  - Canonicalized request inputs to `query`, `destination`, and bounded `limit` (range 1–10, default 5); deprecated `prompt`, `region`, and `format` input fields are removed.
  - Response payload is restricted to structured data exposing `knowledgeVersion`, `metadata`, `tours`, and `guides`; stripped AI prompt artifact fields (`role`, `systemPrompt`, `promptContext`, `generatedAt`). Added `Cache-Control: private, no-store`.
  - Retired unauthenticated Next.js frontend proxy routes (`/api/localmate/knowledge` and `/localmate/knowledge`); browsers must not receive the machine key or directly scrape raw knowledge.
  - Updated Postman collection with `knowledgeApiKey` variable and attached `X-VietSage-Knowledge-Key: {{knowledgeApiKey}}` to machine endpoints.
  - Shifted prompt and persona construction ownership to external workflow orchestration (n8n); this pre-release contract cleanup does not integrate LLM or chatbox components.

- **Finance role consolidation and debt statement endpoints**:
  - Consolidated finance role model to immutable system template `PLATFORM_FINANCE` with capabilities `platform.billing.view`, `platform.billing.manage`, and `platform.hotels.view`. Retired `HOTEL_FINANCE`.
  - Added dedicated Owner statement endpoint `GET /platform-billing/owner/periods/{periodId}/statement` requiring `hotel.revenue-protection.view` and active hotel tenancy validation.
  - Dedicated Platform statement endpoint `GET /platform-billing/periods/{periodId}/statement` requires `platform.billing.view`.
  - Statements query immutable billable-day snapshots across `[periodStart, periodEnd)`, grouping mixed rates, tracking line items and adjustments, and returning null `platformBankInfo` until canonical platform banking is configured.
  - Replaced simulated reminder sending with manual debt notice recording (`POST /platform-billing/periods/{periodId}/debt-notice` with channel `MANUAL`).

- **Owner read/configuration boundary**:
  - Added `hotel.profile.view` and `hotel.profile.manage` for hotel-scoped profile reads/updates; `GET|PATCH /hotels/{hotelId}` accepts the corresponding profile capability while retaining platform-admin compatibility.
  - Owner role presets no longer receive room-status, stay/check-in/check-out, reservation mutation, request coordination/execution, billing mutation/checkout, or KBTT declaration mutation capabilities. Existing shared operational records are retained.
  - Partner settlement mutations now require `hotel.billing.manage`; partner connection management remains under `hotel.local-partners.manage`.
  - Owner UI exposes three navigation entries: Overview, Finance & reconciliation, Settings & connections. Operational drill-downs are read-only; Front Desk remains the mutation surface.

- **KBTT Telegram Centralized Batch Notification Policy**:
  - Disabled per-guest individual submit notifications to Telegram by default (`TELEGRAM_KBTT_ENABLE_SINGLE_NOTIFICATIONS` defaults to `false`) to eliminate spamming Telegram groups during single or batch submissions.
  - KBTT auto-submit and batch submission summaries are now routed exclusively to the centralized Telegram aggregate channel configured in environment variables (`TELEGRAM_KBTT_AGGREGATE_CHAT_ID`, with fallbacks to `TELEGRAM_CHAT_ID` / `TELEGRAM_KBTT_CHAT_ID`), completely bypassing hotel-specific individual telegram routes ("không gửi về tele riêng nữa, chỉ cần gửi về tele tổng đã lưu trong env").
  - Added endpoints `POST /hotels/{hotelId}/kbtt/auto-submit/summary` and `POST /hotels/{hotelId}/kbtt/declarations/batch-summary` accepting `{ totalEligible, successCount, failureCount, unknownCount?, isDryRun?, scheduledTime? }` requiring `hotel.kbtt.declarations.manage`.
  - Frontend batch execution ("Nộp tất cả" and automated countdown timer) automatically dispatches this summary after all row submissions complete, sending a single unified summary report to the central Telegram channel.

- **Reception Check-in to KBTT (BCA) Auto-Push & Error Recovery**:
  - When a guest is checked in at reception (`POST /hotels/{hotelId}/stays` or `POST /hotels/{hotelId}/reservations/{id}/check-in`), a decoupled, non-blocking event is emitted to `StayCheckInEventBus`.
  - The check-in request to reception returns immediately with HTTP 200/201 without blocking or throwing errors to the front desk.
  - In the background, `KbttService` runs `triggerCheckInBcaPush`:
    - Finds or creates the stay occupant and defaults.
    - Runs Zod validation (`kbttVietnameseReadySchema` / `kbttForeignReadySchema`).
    - If validation fails (e.g. missing identity number or date of birth), creates/updates the declaration with `status: "FAILED"`, `providerCode: "LOCAL_VALIDATION"`, and user-facing error messages. The record surfaces immediately on the KBTT management page with "Bị từ chối" status for staff to review and update (handling identically to bulk check-in records).
    - If valid and the hotel is connected, pushes the declaration to BCA C06. Successful push or detected stay duplicate reconciliation transitions status to `SUBMITTED`.
    - If transient timeout / network error occurs, transitions status to `UNKNOWN` and schedules an `ERROR_RETRY` run in 15 minutes.
    - `KbttAutoSubmitSchedulerService` periodically scans every 15 minutes for connected hotels with active `FAILED` or `UNKNOWN` declarations to retry eligible transient errors automatically.
    - `listDeclarations`, `getDeclaration`, and `viewDeclaration` now expose actual declaration statuses (`FAILED`, `UNKNOWN`, etc.) without masking non-submitted items to `DRAFT`.


- Added private hotel-scoped KBTT connection endpoints: `GET|PUT|DELETE /hotels/{hotelId}/kbtt/connection` and `POST /hotels/{hotelId}/kbtt/connection/check`. GET requires `hotel.kbtt.view`; mutations require `hotel.kbtt.manage`; every action validates active-role hotel access. Migration grants the capabilities to existing SUPER_ADMIN, TENANT_OWNER and HOTEL_OWNER templates only.
- PUT accepts only `{username,password}` (write-only, maximum lengths 120/256). Authentication must succeed before encrypted credentials are inserted/replaced; failed replacement preserves the previous connection. Both HTTP success and provider `code === "200"` plus `kbtt:create-3th` authority are required.
- Standard success-envelope data: `{configured,status,maskedUsername,csltId,csltKhuVuc,csltDonVi,maTTCuaCslt,maPxCuaCslt,isCsltChinh,lastCheckedAt,lastConnectedAt,lastErrorCode,lastErrorMessage}`. Status is `DISCONNECTED|CONNECTED|AUTH_FAILED`; absent values are null, timestamps ISO 8601, maskedUsername fully masked. No password, original username, ciphertext, keys or provider tokens are returned. Responses use `Cache-Control: no-store`.
- GET never contacts KBTT. POST check is manual, returns HTTP 200 on success, refreshes near expiry (60 seconds), otherwise reauthenticates; a failed refresh falls back to encrypted credentials. Failure preserves credentials/configured=true, records safe AUTH_FAILED/lastCheckedAt, clears RAM token and rejects with HTTP 422 `KBTT_AUTH_FAILED`. No stored connection returns 404 `KBTT_NOT_CONFIGURED`; unavailable encryption/config/storage returns 503 `KBTT_UNAVAILABLE`. No cron, polling or guest submission is included.
- DELETE best-effort revokes, removes saved credentials/local session, returns the disconnected shape. Successful CONNECTED means the last manual authentication succeeded, not continuously monitored provider health. Runtime secret names and key-loss/rotation limits are documented in `docs/SECRETS.md`; controller OpenAPI annotations define the export source.

- Role responses now expose persisted `type` (`SYSTEM_TEMPLATE` or `CUSTOM`). System templates are immutable; permission mutations are constrained to the actor's session-bound active-role grants.
- Remaining private JWT routes now declare business capabilities. Added `hotel.notifications.view` and `hotel.notifications.manage`; existing route grants migrate without widening role access.
- Added `GET|PUT /roles/{id}/capabilities` for capability-only role administration. Responses expose `key`, `domain`, `label`, `description`, `risk`, and `enabled`; updates preserve legacy route grants.

- Added Super Admin Marketplace fee configuration:
  - `GET /admin/marketplace/pricing-config` returns the persisted delivery-to-hotel service fee percentage.
  - `PATCH /admin/marketplace/pricing-config` accepts `deliveryServiceFeeRate` in the inclusive range `0..100` and requires `platform.marketplace.manage`.
  - The configured rate applies only when `MarketplaceServiceMode = DELIVERY_TO_HOTEL`; `CUSTOMER_AT_SERVICE` remains fee-free. Existing order pricing snapshots are immutable.

- Added Super Admin Google Sheets import & localization for Marketplace Categories:
  - `GET /admin/marketplace/categories/import/template`: returns UTF-8 CSV template for sheet-based category management with base Vietnamese (`name_vi`) and non-Vietnamese translations (`name_en`, `name_zh`, `name_ko`, `name_ru`, `name_hi`).
  - `POST /admin/marketplace/categories/import/preview`: parses Google Sheets URL, validates schema/duplicates, and returns bounded preview with deterministic `workbookHash`, summary counts (`creates`, `updates`, `unchanged`, `errors`), validation issues, and field diffs.
  - `POST /admin/marketplace/categories/import/commit`: requires exact `expectedHash` matching the preview, re-validates server-side, and commits atomic upsert transactions preserving existing unmentioned rows/translations.
  - `MarketplaceCategory` entities store stable `importKey` column and cascade `MarketplaceCategoryTranslation` localized names. Deprecated `nameEn` and unused `icon` columns are removed from DB and DTOs.
  - Guest Marketplace readers support localized category responses matching requested client language (`vi`, `en`, `zh`, `ko`, `ru`, `hi`) with fallback to Vietnamese base name (`nameVi`).

- Marketplace order completion now atomically posts the snapshotted charge to the guest stay's open hotel folio; completion fails closed when no compatible open folio exists.
- Hotel Marketplace order reads now include guest/room and provider display context for Owner/staff operations.

- Added hotel-scoped nearby provider management: `GET`, `PUT`, and `DELETE /hotels/{hotelId}/marketplace/providers[/... ]`; results require mapped coordinates, are capped at 30 km, sorted nearest-first, and linking requires hotel access plus `hotel.local-partners.*` permissions.

- Marketplace category and Service Tenant create requests no longer accept `code`; the backend generates immutable system codes through the shared `Code` sequence service.

- Added D3 permission catalog foundation contract:
  - `GET /api/v1/admin/permissions` (Protected, requiring permission `identity.permissions.read`).
  - Response success envelope payload `data.permissions` returns immutable catalog items with `key`, `label`, `description`, `bounded_context`, and `risk`.

- Updated `AssignAccountRolesRequest` (`POST /hotel-users/{id}/roles`): accepts optional `confirm_critical` boolean and enforces `uniqueItems: true` on `roleIds`.

- Biometric workstation pairing is now restart-safe:
  - One-time pairing codes and workstation credentials are persisted as SHA-256 hashes in PostgreSQL.
  - `POST /biometric-workstations/pair` and `/authenticate` validate receiver credentials without storing plaintext tokens.
  - Hotel-scoped issue/status/disconnect endpoints require `hotel.stays.manage` plus resource access.
  - CCCD scan payloads and recognition relay data remain volatile and are not persisted by this change.

- GuestOS QR/device semantics:
  - `POST /guest/qr/scan` continues to accept optional `deviceFingerprint`; the VietSage browser
    now supplies a stable anonymous value.
  - Device-limit rejection preserves HTTP `403` and adds stable response code
    `GUEST_SESSION_LIMIT_REACHED`.
  - Scheduled checkout time no longer invalidates QR access by itself; actual active-stay state and
    `checkedOutAt` remain authoritative.
  - Active room QR records no longer expire at `plannedCheckOutAt`, and checkout preserves their
    status. Explicit QR lifecycle operations remain the only way to activate, deactivate, or revoke
    them.

- Hotel Google Sheets configuration is now hotel-scoped:
  - `POST /hotels` accepts an optional `googleSheetUrl` for Admin-created hotels.
  - `PATCH /hotels/{hotelId}` accepts `googleSheetUrl` from `SUPER_ADMIN` only, as a full Google
    Sheets URL, raw spreadsheet ID, or `null` to disconnect. Tenant actors receive `403`.
  - Hotel responses expose the normalized nullable `googleSheetId`.
  - Saving validates URL format, duplicate assignment, service-account access, and configured
    category/item ranges before persistence.
  - `POST /hotels/{hotelId}/service-catalog/sync` reads only that hotel's configured sheet.

- Hardened stay-scoped room messages:
  - `GET /hotels/{hotelId}/messages` now returns only threads whose related `GuestStay` is `ACTIVE`
    with `checkedOutAt = null`, ordered newest first with `cursor`/`nextCursor` pagination.
  - `GET`, guest send, staff reply, and read-receipt operations enforce the same active-stay
    predicate; room status is not a conversation or existing GuestOS-session lifecycle condition.
  - Added `POST /hotels/{hotelId}/messages/{threadId}/read` and
    `POST /guest/messages/read`.
  - Removed `PATCH /hotels/{hotelId}/messages/{threadId}/clear`.
  - Thread projections now include `stayId`, room metadata, and staff unread count; messages include
    `readAt`.
  - OpenAPI export contains 88 paths and frontend generated API types were synchronized.

- Added `RoomStatus.BLOCKED`. A blocked room cannot be assigned to a reservation or checked in
  until staff or an owner changes it back to an operational room status. Room status updates reject
  lifecycle-only states and refuse to block a room with an active stay.

- Staff hotel operations sync:
  - `GET /hotels/{hotelId}/requests` and `/requests/summary` accept `q` for scoped staff search.
  - Staff request event creation accepts `visibility` (`GUEST` or `INTERNAL`); GuestOS timelines
    expose only guest-visible staff events.
  - Folio list status filtering now accepts the persisted `FolioStatus` enum, including
    `CHECKOUT_PENDING` and `VOID`.
  - OpenAPI export now contains 82 paths and frontend generated API types were synchronized.
- Standardized new tenant-scoped hotel and staff-management calls on `x-tenant-id`. Existing
  `tenantId` query/body inputs remain deprecated compatibility fallbacks for one release cycle;
  backend membership and resource guards continue to validate all tenant hints.
- Added a lightweight Admin tenant-options projection and bounded tenant/hotel/search/page inputs
  for staff-directory queries. Staff mutation bodies no longer carry tenant ownership as business
  data.

- Added tenant-scoped hotel staff administration contracts: managed role discovery plus hotel staff
  assignment list/assign/revoke. The contracts require the session-bound active role, business
  capability checks, and Property resource access checks.
- Added `hotel.staff.view` and `hotel.staff.manage`; migration `0034_workspace_role_capabilities`
  applies one-time built-in role presets without re-granting later administrator revocations.
- Added `activeRole` to `GET /auth/me`. Its `menus` and `permissions`, plus route/business capability authorization, now use only the role bound to the authenticated session instead of merging every active user role; `roles` remains the complete compatibility list and no active hotel is inferred.
- Added Front Desk reservation lifecycle endpoints: `POST /hotels/{hotelId}/reservations`, `GET /hotels/{hotelId}/arrivals`, `PUT /hotels/{hotelId}/reservations/{reservationId}/room`, and `POST /hotels/{hotelId}/reservations/{reservationId}/check-in`. Reservations may be created without a room; room assignment requires an available, non-overlapping room. Check-in requires a usable room QR and no active stay/blocking folio, then transactionally creates an active stay and open folio, activates GuestOS access/QR, emits check-in events, and moves the room to `OCCUPIED`; serializable conflicts are retried and translated to stable `409` responses.
- Added additive `Reservation` persistence with `CONFIRMED -> ARRIVAL_READY -> CHECKED_IN` lifecycle and an optional unique link from `GuestStay` for compatibility with legacy stay endpoints.
- Added `hotel.reservations.view` and `hotel.reservations.manage` business capabilities. They are fail-closed; migration `0034_workspace_role_capabilities` applies one-time defaults to built-in Owner, Manager, and Front Desk roles, after which administrator changes are preserved.
- Corrected `GET /auth/me` runtime output to include deduplicated `permissions` from active role grants and `accessibleHotels` from active hotel assignments constrained by active tenant memberships; clients must explicitly select hotel context.
- Checkout safety semantics: `POST /hotels/{hotelId}/folios/{folioId}/checkout/issue-invoice` now validates folio freshness before issuing/reusing an invoice and moves an open folio to `CHECKOUT_PENDING`; checkout side effects (folio close, stay checkout/access revocation, room `PROCESSING`) occur only after a verified `payment.succeeded`/`payment.success` webhook, while room QR status is preserved. `POST /payments/webhook/{provider}` bypasses JWT only for the exact provider path and requires `X-VietSage-Payment-Webhook-Secret`.
- Added protected `POST /hotels/{hotelId}/request-realtime-ticket`, returning only a short-lived `ticket` and `expiresAt` after hotel access authorization.
- Owner tickets use audience `request-realtime` and type `request_realtime_owner`; Socket.IO authentication now uses `handshake.auth` for owners and guests, with no join-event authentication fallback.
- Disabled ticket issuance returns `503`; frontend rollback uses `NEXT_PUBLIC_REQUEST_REALTIME_ENABLED=false`.

- Guest request list, detail, mutation, summary, and realtime-facing schemas now expose only the
  six canonical statuses: `CREATED`, `ACKNOWLEDGED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, and
  `FAILED`.
- Legacy persisted statuses remain accepted internally during the compatibility release and are
  normalized before API output.

## 0.2.0

- Added session-backed authentication with access JWT `sid` claims and opaque rotating refresh tokens.
- Added `accessExpiresAt`, `refreshExpiresAt`, and `sessionId` to auth token responses.
- Added optional refresh `Idempotency-Key`, replay detection, private session logout, and `POST /auth/logout-all`.
- Retained one-time legacy refresh JWT migration during the configured compatibility window.

## 0.1.1

- Added `API_CATALOG.md` with module-level request/response contract for frontend integration.
- Documented success/error envelopes and public/private route behavior.

## 0.1.0

- Initialized shared API contract package.
- Added OpenAPI export pipeline from `services/auth-service`.
- Added verification and SDK preparation scripts.
