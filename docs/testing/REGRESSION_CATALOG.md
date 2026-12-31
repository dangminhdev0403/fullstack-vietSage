<!-- AUTO-GENERATED FROM docs/testing/regression-catalog.json — DO NOT EDIT MANUALLY. Run: node scripts/regression-catalog.mjs render -->

# VietSage Regression Catalog

> **Source of Truth:** `docs/testing/regression-catalog.json` | **Version:** `1` | **Updated:** `2026-12-31` | **Total Cases:** **41**

## Summary

| Metric | Value |
| --- | ---: |
| Total Regression Cases | 41 |
| By Status | active: 39 · open_bug: 0 · known_open_audit: 2 · retired: 0 |
| By Severity | P0: 21 · P1: 17 · P2: 3 |
| Unit-Test Coverage (non-retired) | 38/41 (92.7%) |
| Browser-Required Cases | 36 |
| Visual-Test Linked Cases | 8 |
| Repeated Regressions (count >= 2) | 4 |
| P0 Cases Missing Unit Tests | 0 |

### Breakdown by Domain

| Domain | Description | Total | P0 | P1 | P2 | Unit Covered | Open Bugs/Audits |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `checkout` | Check-out, Quyết toán, Công nợ & Trạng thái phòng | 11 | 7 | 4 | 0 | 11/11 | 2 |
| `rooms_booking` | Sơ đồ phòng, Đặt trước, Check-in & Xung đột | 10 | 4 | 4 | 2 | 7/10 | 0 |
| `reports_ledger` | Sổ Doanh thu, Công nợ & Kho hàng | 4 | 1 | 3 | 0 | 4/4 | 0 |
| `channel_rbac` | Channel Manager & Phân quyền đa vai trò | 3 | 2 | 1 | 0 | 3/3 | 0 |
| `kbtt_mobile` | Khai báo tạm trú BCA/KBTT & Mobile Intake | 3 | 1 | 2 | 0 | 3/3 | 0 |
| `admin_ops` | Quản trị, Thiết lập & Vận hành nền tảng | 3 | 1 | 1 | 1 | 3/3 | 0 |
| `auth_visual` | Phiên đăng nhập, Điều hướng & Baseline Visual/Pricing | 7 | 5 | 2 | 0 | 7/7 | 0 |

## Open Bugs & Known Audit Gaps

| ID | Status | Sev | Domain | Title | Last Verified | Origin |
| --- | --- | --- | --- | --- | --- | --- |
| `REG-AUD-001` | `known_open_audit` | **P0** | `checkout` | [AUDIT C1] Chặn cộng trực tiếp dịch vụ khác tiền tệ (VD: USD vào folio VND) nếu chưa có quy đổi FX snapshot | gap (2026-10-23) | audit:billing-checkout-correctness-audit-2026-10-23.md |
| `REG-AUD-003` | `known_open_audit` | **P1** | `checkout` | [AUDIT H1] Tính số đêm phòng theo cam kết đặt phòng (committed nights) thay vì thời gian trôi qua khi chưa xác nhận early departure | gap (2026-10-23) | audit:billing-checkout-correctness-audit-2026-10-23.md |

## CLI Quick Commands

```bash
# Validate JSON schema, existing file paths, visual case IDs, and Markdown freshness
node scripts/regression-catalog.mjs validate --check-md

# Regenerate this Markdown file from docs/testing/regression-catalog.json
node scripts/regression-catalog.mjs render

# Show coverage, P0 gaps, repeated regressions, and open issues
node scripts/regression-catalog.mjs summary

# Query regression checklist impacted by uncommitted local changes (+ P0 smoke)
node scripts/regression-catalog.mjs query --changed --include-p0-smoke

# Query impacted cases since a base branch/ref
node scripts/regression-catalog.mjs query --changed --since origin/master

# Filter by domain, priority, role, status, browser-only, or missing unit tests
node scripts/regression-catalog.mjs query --domain checkout --priority P0
node scripts/regression-catalog.mjs query --role HOTEL_FRONTDESK --browser-only
node scripts/regression-catalog.mjs query --needs-unit-test --json

# Add a new case from JSON file or stdin, then auto-render
node scripts/regression-catalog.mjs add --file path/to/new-case.json

# Record verification result on a case (auto-detects HEAD short SHA)
node scripts/regression-catalog.mjs verify --id REG-CHK-001 --result pass
```

## Cases by Domain

### Check-out, Quyết toán, Công nợ & Trạng thái phòng (`checkout` — 11)

| ID | Sev | Status | Reg# | Title | Roles | Automation | Last Verified |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| `REG-CHK-001` | **P0** | `active` | 1 | Check-out nhanh mặc định Đang dọn (PROCESSING), thêm nút Đang dọn/Khóa phòng ở phòng Trống & đổi lại trạng thái phòng tại tab Check-out | `TENANT_OWNER`, `HOTEL_FRONTDESK`, `HOTEL_HOUSEKEEPING` | `partial` · 3 test(s) · browser · db:`checkout_unpaid_debt` | `pass` 2026-12-10 `ffdc0d23` |
| `REG-CHK-002` | **P0** | `active` | 2 | Trả phòng "Khách chưa trả tiền" (ghi nhận công nợ) thành công 200, giữ cọc & khóa sửa lệch công nợ | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 3 test(s) · browser · db:`checkout_unpaid_debt` | `pass` 2026-12-10 `ffdc0d23` |
| `REG-CHK-003` | **P0** | `active` | 1 | Luồng "Khách sạn trả lại" (hoàn dư cọc), Box Ngang 2 cột đồng nhất & ghi đúng cột hoàn tiền Sổ doanh thu | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · browser · db:`checkout_prepaid_refund` | `pass` 2026-12-06 `122ec852` |
| `REG-CHK-004` | **P1** | `active` | 1 | Check-out phòng theo giờ mặc định đúng giờ (ON_TIME), hỗ trợ trả sớm/thực tế/tùy chỉnh & chặn mốc sai | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · browser · db:`hourly_stay` | `pass` 2026-12-07 `9f637e0d` |
| `REG-CHK-005` | **P1** | `active` | 1 | Sửa thông tin/giá phòng trực tiếp khi khách đang ở (in-house) đồng bộ ngay sang Check-out & folio | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · browser | `pass` 2026-12-07 `9952a33a` |
| `REG-CHK-006` | **P0** | `active` | 1 | Bấm nút filter/phân trang/tab tại /owner/hotels/{hotelId}/checkout giữ nguyên trang, không redirect về /dashboard | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · browser | `pass` 2026-12-07 `f80197aa` |
| `REG-CHK-007` | **P0** | `active` | 1 | Checkout đã trả trước / đủ cọc áp cọc đúng 1 lần, số dư = 0, folio đóng sạch, không thu trùng lần hai | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `e2e` · 2 test(s) · browser · vis:`CHECKOUT_PREPAID` · db:`checkout_prepaid_refund` | `pass` 2026-10-31 |
| `REG-CHK-008` | **P1** | `active` | 1 | Danh sách hóa đơn tải thêm cập nhật sau thanh toán và thay đổi phòng | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 1 test(s) · browser | `unverified_in_browser` 2026-12-31 `abfa952a` |
| `REG-AUD-001` | **P0** | `known_open_audit` | 0 | [AUDIT C1] Chặn cộng trực tiếp dịch vụ khác tiền tệ (VD: USD vào folio VND) nếu chưa có quy đổi FX snapshot | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `partial` · 2 test(s) · headless | `gap` 2026-10-23 |
| `REG-AUD-002` | **P0** | `active` | 0 | [AUDIT C2] Không thu lại tiền phòng đối với booking OTA đã thu trước (payment_collect: "ota") | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · headless | `pass` 2026-12-10 `356093b7` |
| `REG-AUD-003` | **P1** | `known_open_audit` | 0 | [AUDIT H1] Tính số đêm phòng theo cam kết đặt phòng (committed nights) thay vì thời gian trôi qua khi chưa xác nhận early departure | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `partial` · 1 test(s) · browser | `gap` 2026-10-23 |

<details><summary>Chi tiết kịch bản & Invariants (11 cases)</summary>

#### `REG-CHK-001` — Check-out nhanh mặc định Đang dọn (PROCESSING), thêm nút Đang dọn/Khóa phòng ở phòng Trống & đổi lại trạng thái phòng tại tab Check-out
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:ac50a88b` (2026-12-10, commit: `pending`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/billing`, `/owner/hotels/{hotelId}/checkout`
- **Symptom:** Sau khi check-out nhanh từ sơ đồ phòng, phòng tự động nhảy về Trống (READY) thay vì Đang dọn (PROCESSING) khiến buồng phòng bỏ sót lượt dọn; phòng Trống thiếu thao tác chuyển nhanh sang Đang dọn hoặc Khóa phòng; và lễ tân không thể đổi lại trạng thái phòng ngay trên folio đã đóng (CLOSED) tại tab Check-out.
- **Root Cause:** RoomCheckoutSettlementModal đặt mặc định autoMarkReady = true cho luồng check-out nhanh, panel chi tiết phòng Trống chưa hiển thị nút chuyển trạng thái Đang dọn/Khóa phòng, và tab Check-out chỉ bật điều khiển trạng thái phòng khi folio chưa CLOSED.
- **Preconditions:** Khách sạn có ít nhất 1 phòng đang ở (OCCUPIED) và 1 phòng Trống (READY); Đăng nhập tài khoản TENANT_OWNER hoặc HOTEL_FRONTDESK
- **Steps:** 1. Mở /hotels/{hotelId}/rooms, chọn 1 phòng đang ở và mở modal Check-out nhanh. 2. Kiểm tra tùy chọn trạng thái sau check-out mặc định là Đang dọn (autoMarkReady = false) rồi xác nhận check-out. 3. Kiểm tra thẻ phòng trên sơ đồ phòng chuyển sang trạng thái Đang dọn (PROCESSING). 4. Mở chi tiết 1 phòng đang Trống (READY), xác nhận có nút chuyển sang Đang dọn và nút Khóa phòng, thao tác thử cả hai. 5. Mở tab Check-out (/hotels/{hotelId}/billing hoặc /owner/hotels/{hotelId}/checkout), chọn folio đã đóng (CLOSED) và đổi trạng thái phòng ngay tại panel chi tiết.
- **Expected Invariants:** Check-out nhanh mặc định để autoMarkReady = false và chuyển phòng sang PROCESSING (Đang dọn), không tự nhảy sang READY; Chi tiết phòng Trống hiển thị đầy đủ nút Đang dọn và Khóa phòng hoạt động đúng API; Tại tab Check-out, folio ở trạng thái CLOSED vẫn cho phép cập nhật lại trạng thái phòng và đồng bộ tức thì về sơ đồ phòng
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-workspace-client.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/front-desk-room-detail-panel.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/room-checkout-settlement-modal.tsx`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/checkout-housekeeping.spec.ts`, `services/auth-service/src/modules/billing/tests/billing-housekeeping-checkout.spec.ts`, `frontends/front-end-vietsage/src/features/hotel-ops/utils/checkout-settlement.test.ts`
- **Last Verification Note:** Browser re-verified: default PROCESSING, PATCH .../ready returns 200 OK on closed folio

#### `REG-CHK-002` — Trả phòng "Khách chưa trả tiền" (ghi nhận công nợ) thành công 200, giữ cọc & khóa sửa lệch công nợ
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:c8e30d41,ae242b0a` (2026-12-08, commit: `44a97b13`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/billing`, `/owner/hotels/{hotelId}/checkout`
- **Symptom:** Khi chọn trả phòng theo chế độ "Khách chưa trả tiền" để ghi nhận công nợ, backend từng lỗi DB 500 (cột RoomQRCode không hợp lệ) hoặc làm mất khoản cọc đã thu; ngoài ra cho phép chỉnh phụ thu/giảm giá làm lệch số dư công nợ sau khi chốt.
- **Root Cause:** Truy vấn cập nhật/đóng stay tham chiếu cột RoomQRCode sai và luồng unpaid receivable không bảo toàn đúng trạng thái cọc COMPLETED/ALLOCATED cũng như phụ thu/giảm giá trước khi chốt hóa đơn công nợ.
- **Preconditions:** Phòng đang ở có tổng tiền lớn hơn số tiền cọc (hoặc cọc = 0), ở trạng thái OPEN folio; Có ít nhất 1 khoản cọc trạng thái COMPLETED (nếu kiểm thử bảo toàn cọc)
- **Steps:** 1. Mở màn hình Check-out cho phòng đang ở, thêm phụ thu/giảm giá (nếu có) và chọn phương án "Khách chưa trả tiền". 2. Xác nhận trả phòng và theo dõi response API (HTTP 200, 0 lỗi Prisma/DB). 3. Kiểm tra bản ghi công nợ và giao dịch cọc trên folio/invoice sau khi check-out. 4. Thử sửa giá hoặc phụ thu trên folio công nợ đã khóa và xác nhận hệ thống chặn không cho làm lệch công nợ.
- **Expected Invariants:** Trả phòng "Khách chưa trả tiền" trả HTTP 200, không phát sinh lỗi DB liên quan RoomQRCode; Các khoản cọc đã thu vẫn giữ trạng thái COMPLETED & ALLOCATED và được trừ đúng vào số dư công nợ còn phải thu; Phụ thu/giảm giá chốt cùng công nợ được bảo toàn và bị khóa chỉnh sửa sau khi ghi nhận công nợ để không lệch số liệu
- **Affected Files:** `services/auth-service/src/modules/billing/application/billing.service.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-workspace-client.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/room-checkout-settlement-modal.tsx`
- **Unit Tests:** `services/auth-service/src/modules/billing/tests/billing.service.checkout-safety.spec.ts`, `services/auth-service/src/modules/billing/tests/billing-receivables-and-deposits.spec.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-calculation.test.ts`
- **Last Verification Note:** Browser re-verified: all 15 surcharge/discount controls disabled when unpaid checked; 201/200

#### `REG-CHK-003` — Luồng "Khách sạn trả lại" (hoàn dư cọc), Box Ngang 2 cột đồng nhất & ghi đúng cột hoàn tiền Sổ doanh thu
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:4ae891dd,ab9bb92d,edbc07c4` (2026-12-06, commit: `122ec852`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/billing`, `/owner/hotels/{hotelId}/checkout`, `/owner/hotels/{hotelId}/reports`
- **Symptom:** Khi tiền cọc lớn hơn tổng tiền phải trả (số dư âm), giao diện check-out hiển thị nhập nhằng như khách còn nợ, bố cục giữa Check-out nhanh và tab Thanh toán không đồng nhất, và khoản khách sạn hoàn lại không tách đúng cột trên Sổ doanh thu.
- **Root Cause:** UI thanh toán chưa phân tách nhãn/luồng số dư âm thành "Khách sạn trả lại", modal Check-out nhanh và tab Billing dựng hai bố cục lệch nhau, và domain Sổ doanh thu chưa có cột hoàn tiền tách riêng.
- **Preconditions:** Tạo stay có tiền cọc lớn hơn tổng tiền phòng + dịch vụ (dư cọc cần hoàn lại)
- **Steps:** 1. Mở Check-out nhanh từ sơ đồ phòng và đối chiếu bố cục Box Ngang 2 cột với tab Thanh toán & Doanh thu. 2. Xác nhận số dư âm hiển thị rõ nhãn "Khách sạn trả lại" cùng số tiền hoàn chính xác. 3. Hoàn tất check-out có hoàn dư cọc. 4. Mở Sổ doanh thu và xuất Excel để đối chiếu cột hoàn tiền khách sạn.
- **Expected Invariants:** Bố cục Box Ngang 2 cột đồng nhất giữa Check-out nhanh (tab Sơ đồ phòng) và tab Thanh toán & Doanh thu; Số dư âm được hiển thị rõ ràng là "Khách sạn trả lại" thay vì yêu cầu thu thêm từ khách; Khoản hoàn dư cọc xuất hiện đúng cột hoàn tiền trên cả giao diện Sổ doanh thu và file Excel xuất ra
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-workspace-client.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/room-checkout-settlement-modal.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/components/revenue-book-spreadsheet.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/components/revenue-book-workspace.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/utils/revenue-book-export.ts`, `services/auth-service/src/modules/property/domain/hotel-revenue-book.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-reports/utils/revenue-book-export.test.ts`, `services/auth-service/src/modules/property/tests/hotel-revenue-book.domain.spec.ts`

#### `REG-CHK-004` — Check-out phòng theo giờ mặc định đúng giờ (ON_TIME), hỗ trợ trả sớm/thực tế/tùy chỉnh & chặn mốc sai
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:5bc1139e` (2026-12-07, commit: `9f637e0d`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/billing`, `/owner/hotels/{hotelId}/checkout`
- **Symptom:** Check-out phòng thuê theo giờ tính sai số giờ hoặc thiếu lựa chọn mốc trả phòng (đúng giờ/thực tế/tùy chỉnh), thậm chí cho phép nhập mốc giờ trả trong tương lai hoặc trước giờ check-in.
- **Root Cause:** Thiếu chuẩn hóa chế độ checkout theo giờ ON_TIME mặc định và thiếu validate biên thời gian checkout tùy chỉnh so với checkedInAt và thời điểm hiện tại ở cả frontend lẫn schema backend.
- **Preconditions:** Có ít nhất 1 phòng đang ở theo chế độ thuê giờ (billingMode = HOURLY)
- **Steps:** 1. Mở modal Check-out cho phòng thuê theo giờ và kiểm tra chế độ mặc định là Đúng giờ (ON_TIME). 2. Chuyển thử sang Trả sớm/Thực tế và Tùy chỉnh giờ để kiểm tra đơn giá/tổng tiền cập nhật tương ứng. 3. Thử nhập giờ trả trước thời điểm check-in và sau thời điểm hiện tại (tương lai).
- **Expected Invariants:** Chế độ mặc định khi mở check-out phòng theo giờ luôn là ON_TIME; Hỗ trợ chuyển đổi mượt giữa trả đúng giờ, trả sớm/thực tế và tùy chỉnh giờ với số tiền tính nhất quán frontend/backend; Hệ thống chặn cứng mốc giờ trả nằm trong tương lai hoặc nhỏ hơn thời điểm check-in
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/utils/hourly-checkout.ts`, `frontends/front-end-vietsage/src/features/hotel-ops/components/room-checkout-settlement-modal.tsx`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-workspace-client.tsx`, `services/auth-service/src/modules/billing/application/billing.service.ts`, `services/auth-service/src/modules/billing/domain/schemas/billing.schema.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-ops/utils/hourly-checkout.test.ts`, `services/auth-service/src/modules/billing/tests/billing.service.checkout-safety.spec.ts`

#### `REG-CHK-005` — Sửa thông tin/giá phòng trực tiếp khi khách đang ở (in-house) đồng bộ ngay sang Check-out & folio
- **Severity / Status:** `P1` / `active` | **Origin:** `commit:9952a33a` (2026-12-07, commit: `9952a33a`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/front-desk`, `/hotels/{hotelId}/billing`
- **Symptom:** Sau khi lễ tân sửa giá phòng hoặc ngày trả dự kiến trực tiếp trên phòng đang ở (in-house), màn hình Check-out nhanh và folio vẫn hiển thị số tiền phòng cũ cho tới khi tạo lại hóa đơn.
- **Root Cause:** Cập nhật thông tin in-house trên hotel-rooms.repository không đồng bộ lại dòng tiền phòng trên folio đang mở và phía client không invalidate/làm mới dữ liệu checkout settlement tương ứng.
- **Preconditions:** Có 1 phòng đang ở (OCCUPIED) với folio đang mở
- **Steps:** 1. Mở chi tiết phòng đang ở tại Sơ đồ phòng hoặc bảng Khách đang ở, sửa đơn giá phòng hoặc ngày trả dự kiến và lưu. 2. Mở ngay modal Check-out nhanh của phòng đó mà không cần reload trang. 3. Kiểm tra dòng tiền phòng trên folio tại tab Billing.
- **Expected Invariants:** Số tiền phòng và số đêm/giờ tại modal Check-out nhanh phản ánh tức thì giá/ngày vừa chỉnh sửa; Folio và bản ghi lưu trú ở backend khớp 100% giá mới sau khi lưu chỉnh sửa in-house
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/front-desk/front-desk-in-house-table.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/front-desk-room-detail-panel.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/room-checkout-settlement-modal.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/utils/checkout-settlement.ts`, `services/auth-service/src/modules/billing/infrastructure/repositories/billing.repository.ts`, `services/auth-service/src/modules/property/infrastructure/repositories/hotel-rooms.repository.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-ops/utils/checkout-settlement.test.ts`, `services/auth-service/src/modules/property/tests/hotel-rooms-extension.spec.ts`

#### `REG-CHK-006` — Bấm nút filter/phân trang/tab tại /owner/hotels/{hotelId}/checkout giữ nguyên trang, không redirect về /dashboard
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:c8d7917d,46f02574` (2026-12-07, commit: `f80197aa`) | **Safe in Prod:** `true`
- **Routes:** `/owner/hotels/{hotelId}/checkout`, `/hotels/{hotelId}/billing`
- **Symptom:** Khi chủ khách sạn đang ở /owner/hotels/{hotelId}/checkout và bấm lọc trạng thái, chuyển trang hoặc chuyển tab, trình duyệt bị đẩy sang /hotels/{hotelId}/billing rồi bị guard redirect ngược về /dashboard.
- **Root Cause:** StaffBillingWorkspaceClient hardcode base path điều hướng /hotels/${hotelId}/billing thay vì bảo toàn pathname hiện tại (/owner/hotels/${hotelId}/checkout) khi cập nhật query params.
- **Preconditions:** Đăng nhập tài khoản TENANT_OWNER và mở /owner/hotels/{hotelId}/checkout
- **Steps:** 1. Bấm lần lượt các nút lọc trạng thái folio (Đang mở, Đã đóng, Công nợ), nhập tìm kiếm và bấm phân trang. 2. Chuyển giữa các tab nội bộ trong workspace Check-out. 3. Quan sát URL trên thanh địa chỉ và mã HTTP mạng.
- **Expected Invariants:** URL luôn giữ prefix /owner/hotels/{hotelId}/checkout khi đổi filter, phân trang hoặc tab; Không xảy ra redirect về /owner/dashboard hay /dashboard và không có lỗi 403/404
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/page.tsx`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-workspace-client.tsx`
- **Unit Tests:** `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/checkout-filter-routing.test.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-calculation.test.ts`

#### `REG-CHK-007` — Checkout đã trả trước / đủ cọc áp cọc đúng 1 lần, số dư = 0, folio đóng sạch, không thu trùng lần hai
- **Severity / Status:** `P0` / `active` | **Origin:** `visual-tests:CHECKOUT_PREPAID` (2026-10-31, commit: `null`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/billing`, `/owner/hotels/{hotelId}/checkout`, `/hotels/{hotelId}/rooms`
- **Symptom:** Booking đã đặt cọc đủ 100% vẫn bị yêu cầu thu lại tiền phòng lúc check-out hoặc sinh thêm giao dịch thanh toán thứ hai làm đội doanh thu.
- **Root Cause:** Quyết toán folio không khấu trừ dứt điểm khoản cọc đã thu (prepaid deposit) một lần duy nhất trước khi tính số dư invoice.
- **Preconditions:** Chuẩn bị booking thử đã trả trước / đặt cọc đúng bằng tổng tiền phòng; Ghi lại tổng tiền, tiền cọc và mã folio trước khi checkout
- **Steps:** 1. Check-in booking thử đã trả trước đủ cọc. 2. Thực hiện checkout booking thử theo luồng quầy thu ngân. 3. Đọc lại invoice và danh sách giao dịch thanh toán của folio.
- **Expected Invariants:** Khoản cọc được áp đúng 1 lần duy nhất (deposit_consumed_once); Số dư invoice sau quyết toán bằng 0 (balance_zero); Folio đóng sạch ở trạng thái CLOSED (folio_closed) và không tạo thêm khoản thu trùng lần hai (no_duplicate_payment)
- **Affected Files:** `services/auth-service/src/modules/billing/application/billing.service.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-workspace-client.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/room-checkout-settlement-modal.tsx`
- **Unit Tests:** `services/auth-service/src/modules/billing/tests/billing-receivables-and-deposits.spec.ts`, `services/auth-service/src/modules/billing/tests/billing.service.checkout-safety.spec.ts`

#### `REG-CHK-008` — Danh sách hóa đơn tải thêm cập nhật sau thanh toán và thay đổi phòng
- **Severity / Status:** `P1` / `active` | **Origin:** `code-change-summary-audit` (2026-12-31, commit: `abfa952a`) | **Safe in Prod:** `false`
- **Routes:** `/owner/hotels/{hotelId}/checkout`, `/hotels/{hotelId}/billing`
- **Symptom:** Danh sách hóa đơn infinite-query có thể giữ số tiền hoặc trạng thái cũ sau thanh toán, trả phòng hoặc thay đổi phòng dù dữ liệu server đã cập nhật.
- **Root Cause:** Hàm invalidate chung chưa gọi resource billing-folio-list; prefix billing cũ không khớp key vietsage/hotel/hotelId/billing-folio-list và initialData không thay thế cache đã tồn tại.
- **Preconditions:** Cache có danh sách hóa đơn và nhiều bộ lọc hoặc nhiều trang của cùng khách sạn
- **Steps:** 1. Mở trang thanh toán, tải thêm hóa đơn và sử dụng bộ lọc. 2. Thanh toán hoặc trả phòng một hóa đơn rồi kiểm tra danh sách cập nhật. 3. Kiểm tra các cache danh sách của khách sạn khác không bị invalidate.
- **Expected Invariants:** Thay đổi khách sạn invalidate mọi bộ lọc và toàn bộ trang trong resource folio-list của đúng khách sạn; Không invalidate folio-list của khách sạn khác; Không có hotelId thì không invalidate cache; giữ các trang đã tải cho đến khi refetch hoàn tất
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/utils/invalidate-hotel-realtime-queries.ts`, `frontends/front-end-vietsage/src/features/billing/resources/folio-list-resource.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-workspace-client.tsx`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-ops/utils/invalidate-hotel-realtime-queries.test.ts`
- **Last Verification Note:** Hai test Node cache đạt với QueryClient và resource thực; chưa xác minh trình duyệt.

#### `REG-AUD-001` — [AUDIT C1] Chặn cộng trực tiếp dịch vụ khác tiền tệ (VD: USD vào folio VND) nếu chưa có quy đổi FX snapshot
- **Severity / Status:** `P0` / `known_open_audit` | **Origin:** `audit:billing-checkout-correctness-audit-2026-10-23.md` (2026-10-23, commit: `null`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/billing`, `/hotels/{hotelId}/requests`
- **Symptom:** Dịch vụ có tiền tệ khác với folio (ví dụ dịch vụ 100 USD gắn vào folio VND) có thể bị cộng thẳng giá trị số 100 vào hóa đơn VND mà không có quy đổi tỷ giá, gây sai lệch doanh thu nghiêm trọng.
- **Root Cause:** Audit C1 ghi nhận luồng đối soát dịch vụ vào folio chưa kiểm tra bắt buộc đẳng thức tiền tệ và thiếu cơ chế FX snapshot khi khác đơn vị tiền tệ (đã vá fail-closed ở backend không đổi schema, cần duy trì invariant và khóa chặt toàn luồng).
- **Preconditions:** Folio của phòng đang dùng tiền tệ VND; Danh mục dịch vụ có hạng mục đơn giá cấu hình bằng USD (hoặc tiền tệ khác VND)
- **Steps:** 1. Tạo yêu cầu dịch vụ có tiền tệ khác với tiền tệ của folio. 2. Hoàn tất yêu cầu dịch vụ hoặc chạy đối soát tạo hóa đơn check-out cho folio đó. 3. Kiểm tra phản hồi backend và danh sách dòng tiền trên folio.
- **Expected Invariants:** Hệ thống fail-closed, từ chối cộng thẳng giá trị số của dịch vụ khác tiền tệ vào folio khi chưa có quy đổi FX snapshot hợp lệ; Tổng hóa đơn VND không bao giờ bị cộng nhầm giá trị số thô từ tiền tệ khác
- **Affected Files:** `services/auth-service/src/modules/property/domain/schemas/service-catalog.schema.ts`, `services/auth-service/src/modules/guest-operations/infrastructure/repositories/hotel-requests.repository.ts`, `services/auth-service/src/modules/billing/application/billing.service.ts`
- **Unit Tests:** `services/auth-service/src/modules/billing/tests/billing.service.checkout-safety.spec.ts`, `services/auth-service/src/modules/billing/tests/checkout-service-reconciliation.spec.ts`

#### `REG-AUD-002` — [AUDIT C2] Không thu lại tiền phòng đối với booking OTA đã thu trước (payment_collect: "ota")
- **Severity / Status:** `P0` / `active` | **Origin:** `audit:billing-checkout-correctness-audit-2026-10-23.md` (2026-10-23, commit: `null`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/channel-manager`, `/hotels/{hotelId}/billing`, `/owner/hotels/{hotelId}/checkout`
- **Symptom:** Booking OTA mà kênh đã thu trước tiền phòng của khách (payment_collect = "ota") vẫn hiển thị toàn bộ tiền phòng như khoản khách sạn phải thu tại quầy lúc check-out, dễ thu trùng tiền khách.
- **Root Cause:** Channex API cung cấp trường payment_collect ("ota" | "property") nhưng luồng channex-booking-ingestion chưa lưu và đối soát quyền thu tiền / khoản đã trả trước từ OTA vào reservation và folio (Audit C2 đang mở, cần schema + chính sách kế toán).
- **Preconditions:** Nhận booking OTA từ Channex có payment_collect = "ota" và số tiền phòng đã thu trước
- **Steps:** 1. Ingest booking OTA có payment_collect = "ota" qua Channex booking ingestion. 2. Check-in booking và mở màn hình quyết toán check-out. 3. Kiểm tra quyền thu tiền (collection ownership) và số dư khách phải trả tại quầy.
- **Expected Invariants:** Hệ thống lưu giữ đúng payment_collect = "ota" và khoản OTA đã thu trước; Tiền phòng đã được OTA thu trước không bị yêu cầu thu lại lần hai từ khách tại quầy check-out (chỉ thu phụ thu/dịch vụ phát sinh tại khách sạn)
- **Affected Files:** `services/auth-service/prisma/schema.prisma`, `services/auth-service/src/modules/channel-manager/services/channex-booking-ingestion.service.ts`, `services/auth-service/src/modules/billing/application/billing.service.ts`
- **Unit Tests:** `services/auth-service/src/modules/channel-manager/services/channex-booking-ingestion.service.spec.ts`, `services/auth-service/src/modules/billing/tests/billing.service.checkout-safety.spec.ts`
- **Last Verification Note:** Additive migration 20261210154500 + Channex OTA BookingPayment + BillingService OTA_PAYMENT_RECONCILIATION_REQUIRED guard (114/114 Jest tests)

#### `REG-AUD-003` — [AUDIT H1] Tính số đêm phòng theo cam kết đặt phòng (committed nights) thay vì thời gian trôi qua khi chưa xác nhận early departure
- **Severity / Status:** `P1` / `known_open_audit` | **Origin:** `audit:billing-checkout-correctness-audit-2026-10-23.md` (2026-10-23, commit: `null`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/billing`, `/owner/hotels/{hotelId}/checkout`
- **Symptom:** Booking đặt cam kết 5 đêm nhưng khách đến muộn 2 ngày hoặc trả sớm 1 ngày (chưa có xác nhận early departure) bị tự động cắt xuống còn 3 hoặc 4 đêm khi tính tiền check-out.
- **Root Cause:** Audit H1 phát hiện công thức cũ tính số đêm theo chênh lệch timestamp thực tế (actual check-in -> min(now, planned checkout)) và UI chưa gửi cờ xác nhận isEarlyDeparture tường minh (backend đã bổ sung bước đầu, cần giữ kiểm soát đầu-cuối UI + API).
- **Preconditions:** Booking đặt 5 đêm đã check-in muộn 2 ngày hoặc thực hiện check-out sớm hơn 1 ngày
- **Steps:** 1. Mở màn hình check-out cho stay có cam kết 5 đêm khi chưa bật xác nhận trả phòng sớm (early departure). 2. Kiểm tra số đêm và tiền phòng mặc định mà hệ thống tính toán. 3. Bật tùy chọn xác nhận trả phòng sớm (isEarlyDeparture = true) và kiểm tra số đêm chỉ giảm khi có xác nhận tường minh.
- **Expected Invariants:** Mặc định tính đủ số đêm cam kết đặt phòng (5 đêm), không tự cắt giảm khi khách đến muộn hoặc chưa xác nhận trả sớm; Chỉ rút ngắn số đêm tính tiền khi lễ tân xác nhận tường minh chế độ early departure
- **Affected Files:** `services/auth-service/src/modules/billing/application/billing.service.ts`, `services/auth-service/src/modules/billing/domain/schemas/billing.schema.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/billing/staff-billing-workspace-client.tsx`
- **Unit Tests:** `services/auth-service/src/modules/billing/tests/billing.service.checkout-safety.spec.ts`

</details>

### Sơ đồ phòng, Đặt trước, Check-in & Xung đột (`rooms_booking` — 10)

| ID | Sev | Status | Reg# | Title | Roles | Automation | Last Verified |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| `REG-RM-001` | **P0** | `active` | 1 | Check-in walk-in theo giờ chỉ nhập tên (không ép CCCD) thành công 200/201, không lỗi BFF Unrecognized key billingMode | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `partial` · 2 test(s) · browser · db:`hourly_stay` | `pass` 2026-12-06 `c1a86444` |
| `REG-RM-002` | **P0** | `active` | 1 | Đặt phòng trống ngày tương lai không báo xung đột giả; phòng check-out sớm đặt/gán lại được kỳ kế tiếp; không ẩn phòng trống | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 3 test(s) · browser · db:`overdue_conflict` | `pass` 2026-12-06 `3dab09ea` |
| `REG-RM-003` | **P0** | `active` | 2 | VietSage Booking đồng bộ tồn kho vật lý + đơn chưa gán phòng; walk-in bị chặn 409; đặt đoàn hôm nay chặn phòng quá hạn | `TENANT_OWNER`, `HOTEL_FRONTDESK`, `GUEST_PUBLIC` | `unit` · 3 test(s) · browser · db:`unassigned_booking` | `pass` 2026-12-09 `1f581221` |
| `REG-RM-004` | **P0** | `active` | 1 | Tổng trạng thái sơ đồ phòng luôn bằng đúng 100% số phòng (không vượt 104%); phòng đặt trước hôm nay hiện badge "Đã đặt" (tím) | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `partial` · 2 test(s) · browser · db:`reserved_today` | `pass` 2026-12-10 `ffdc0d23` |
| `REG-RM-005` | **P1** | `active` | 1 | Tính trạng thái "Ở trên 1 ngày" (occupied_long) & stayDays theo thời lượng thực tế (không nhảy sai sau 00:00 hay +1); 6 màu tách biệt | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `none` · 0 tests · browser | `pass` 2026-12-10 `acd057fe` |
| `REG-RM-006` | **P1** | `active` | 1 | Phòng OCCUPIED không có GuestStay (OCCUPIED_WITHOUT_ACTIVE_STAY_CONFLICT) hiện cảnh báo rõ & có đường giải phóng an toàn | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 1 test(s) · browser · db:`orphaned_occupied` | `pass` 2026-12-08 `4bf043c9` |
| `REG-RM-007` | **P1** | `active` | 1 | showWarningAlert không tự tắt trước khi đọc; Escape trên SweetAlert không đóng modal nền; thao tác lỗi không báo thành công | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · browser · db:`overdue_conflict` | `pass` 2026-12-09 `1f581221` |
| `REG-RM-008` | **P2** | `active` | 1 | Click menu "Phòng & Check-in" mặc định mở Sơ đồ phòng; reload (F5) giữ nguyên sub-tab hiện tại qua URL query | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `partial` · 1 test(s) · browser | `pass` 2026-12-05 `926eb9b3` |
| `REG-RM-009` | **P1** | `active` | 1 | Modal Đặt trước nhanh/Đoàn không trùng 2 pill "1 đêm" hay cắt nút footer; đóng check-in 1 phòng hỏi "Thoát nhận phòng?"; vs-bottom-nav mobile không che modal | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `none` · 0 tests · browser · db:`reserved_today` | `pass` 2026-12-10 `55ff380e` |
| `REG-RM-010` | **P2** | `active` | 1 | [OPEN BUG] Tài khoản housekeeping@vietsage.vn khi mới vào /rooms?status=processing hiện badge tab "Tất cả" = 3 thay vì tổng số phòng (25) | `HOTEL_HOUSEKEEPING` | `none` · 0 tests · browser | `pass` 2026-12-10 `ffdc0d23` |

<details><summary>Chi tiết kịch bản & Invariants (10 cases)</summary>

#### `REG-RM-001` — Check-in walk-in theo giờ chỉ nhập tên (không ép CCCD) thành công 200/201, không lỗi BFF Unrecognized key billingMode
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:474aecab,b047c1d7` (2026-12-06, commit: `c1a86444`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/api/hotel-ops/hotels/{hotelId}/stays`
- **Symptom:** Lễ tân check-in nhanh khách walk-in thuê theo giờ chỉ nhập họ tên (bỏ trống số CCCD) bị BFF trả 400 với lỗi Zod Unrecognized key(s): "billingMode" hoặc bị ép nhập giấy tờ tùy thân.
- **Root Cause:** Schema strict ở BFF _check-in-handler.ts chưa khai báo billingMode và hourlyDurationHours, đồng thời form check-in walk-in còn ràng buộc bắt buộc CCCD dù backend cho phép bổ sung sau.
- **Preconditions:** Có ít nhất 1 phòng ở trạng thái Trống (READY); Đăng nhập TENANT_OWNER hoặc HOTEL_FRONTDESK
- **Steps:** 1. Mở /hotels/{hotelId}/rooms, chọn 1 phòng Trống và mở modal Nhận phòng (Walk-in). 2. Chọn chế độ Theo giờ (HOURLY), nhập số giờ, đơn giá và chỉ nhập Tên khách (để trống CCCD). 3. Bấm Xác nhận nhận phòng và kiểm tra HTTP status cũng như trạng thái phòng.
- **Expected Invariants:** API check-in trả HTTP 200/201, không phát sinh lỗi BFF Unrecognized key: "billingMode"; Cho phép nhận phòng walk-in chỉ với họ tên mà không ép nhập CCCD ngay lập tức; Phòng chuyển sang OCCUPIED với billingMode = HOURLY và thời lượng giờ đúng như đã nhập
- **Affected Files:** `frontends/front-end-vietsage/src/app/api/hotel-ops/hotels/[hotelId]/stays/_check-in-handler.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/group-check-in-modal.tsx`, `services/auth-service/src/modules/property/domain/schemas/rooms.schema.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/rooms.guest-identity.spec.ts`, `frontends/front-end-vietsage/src/features/hotel-ops/utils/check-in-error.test.ts`

#### `REG-RM-002` — Đặt phòng trống ngày tương lai không báo xung đột giả; phòng check-out sớm đặt/gán lại được kỳ kế tiếp; không ẩn phòng trống
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:0de54ad7` (2026-12-06, commit: `3dab09ea`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/front-desk`
- **Symptom:** Đặt phòng trống cho ngày tương lai báo xung đột giả với stay đã check-out sớm; danh sách chọn phòng khi sửa hoặc gán đơn bị ẩn mất phòng thực tế đang trống cho khoảng ngày đó.
- **Root Cause:** Kiểm tra giao thoa khoảng ngày sử dụng plannedCheckOut của stay cũ đã kết thúc thay vì chỉ xét stay còn active, và bộ lọc phòng khả dụng loại trừ sai phòng khi chỉnh sửa chính reservation hiện tại.
- **Preconditions:** Có 1 phòng từng check-out sớm trước plannedCheckOut ban đầu; Có 1 phòng trống hoàn toàn ở khoảng ngày tương lai
- **Steps:** 1. Tạo đặt trước cho phòng trống vào khoảng ngày tương lai và xác nhận không báo xung đột giả. 2. Tạo đặt trước hoặc gán đơn vào phòng vừa check-out sớm cho kỳ kế tiếp. 3. Mở form sửa/gán phòng của một reservation đang có và kiểm tra danh sách phòng trống khả dụng.
- **Expected Invariants:** Đặt phòng trống ở ngày tương lai thành công mà không hiện cảnh báo xung đột giả; Phòng đã check-out sớm có thể được đặt và gán lại ngay cho kỳ kế tiếp; Form sửa/gán đơn hiển thị đầy đủ tất cả phòng trống hợp lệ (bao gồm cả phòng đang gán cho chính đơn đó)
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/utils/future-room-conflict.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`, `services/auth-service/src/modules/property/application/reservation-room-allocation.service.ts`, `services/auth-service/src/modules/property/infrastructure/repositories/reservations.repository.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/reservation-room-allocation.service.spec.ts`, `services/auth-service/src/modules/property/tests/reservations.repository.spec.ts`, `frontends/front-end-vietsage/src/features/hotel-ops/turnaround-regression.test.mjs`

#### `REG-RM-003` — VietSage Booking đồng bộ tồn kho vật lý + đơn chưa gán phòng; walk-in bị chặn 409; đặt đoàn hôm nay chặn phòng quá hạn
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:cf291d70,b3888628,a0f84e0b` (2026-12-09, commit: `1f581221`) | **Safe in Prod:** `false`
- **Routes:** `/booking`, `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/front-desk`
- **Symptom:** Trang VietSage Booking cho đặt vượt tồn kho vì bỏ sót đơn chưa gán phòng (roomId = null) hoặc phòng đang ở quá hạn; walk-in check-in đè lên phòng đã có đặt trước; đặt đoàn hôm nay vẫn cho chọn phòng đang quá hạn trả phòng và không tự bỏ chọn khi đổi ngày.
- **Root Cause:** Tồn kho ARI/booking chưa trừ đủ reservation chưa gán phòng và stay quá hạn, walk-in capacity guard thiếu kiểm tra OCCUPIED/overdue, và modal đặt đoàn không reset danh sách phòng đã chọn khi thay đổi ngày đến/đi.
- **Preconditions:** Hạng phòng có số lượng vật lý hữu hạn, có đơn chưa gán phòng (roomId = null) và ít nhất 1 phòng đang quá hạn check-out hôm nay
- **Steps:** 1. Kiểm tra số phòng còn trống trên trang public VietSage Booking so với tổng phòng vật lý trừ phòng đang ở, quá hạn và đơn chưa gán phòng. 2. Đặt thử 1 đơn mới từ trang Booking và xác nhận đơn xuất hiện ngay tại lễ tân kèm thông báo realtime. 3. Thử check-in walk-in đè vào hạng phòng đã hết sức chứa do đơn đặt trước và xác nhận backend chặn 409 kèm gợi ý phương án xử lý. 4. Mở Đặt đoàn cho ngày hôm nay, kiểm tra phòng đang quá hạn bị khóa chọn và khi đổi ngày check-in/check-out các phòng không hợp lệ tự động bị bỏ chọn.
- **Expected Invariants:** Tồn kho VietSage Booking phản ánh chính xác phòng vật lý trừ các đơn đã gán, chưa gán (roomId = null) và phòng quá hạn; Đơn mới từ Booking hiển thị ngay trên màn hình lễ tân và phát thông báo realtime; Walk-in check-in đè lên năng lực phòng đã đặt trước bị chặn HTTP 409 kèm thông điệp/phương án xử lý rõ ràng; Đặt đoàn ngày hôm nay chặn chọn phòng quá hạn và tự bỏ chọn phòng không còn hợp lệ khi đổi ngày
- **Affected Files:** `services/auth-service/src/modules/channel-manager/services/ari-core.service.ts`, `services/auth-service/src/modules/property/infrastructure/repositories/room-checkin-guard.helper.ts`, `services/auth-service/src/modules/property/infrastructure/repositories/reservations.repository.ts`, `services/auth-service/src/modules/property/infrastructure/repositories/hotel-rooms.repository.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`, `frontends/front-end-vietsage/src/features/direct-booking/components/hotel-detail-client.tsx`
- **Unit Tests:** `services/auth-service/src/modules/channel-manager/services/ari-core.service.spec.ts`, `services/auth-service/src/modules/property/tests/reservations.repository.spec.ts`, `services/auth-service/src/modules/direct-booking/direct-booking.spec.ts`

#### `REG-RM-004` — Tổng trạng thái sơ đồ phòng luôn bằng đúng 100% số phòng (không vượt 104%); phòng đặt trước hôm nay hiện badge "Đã đặt" (tím)
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:e8d5f0b8` (2026-12-10, commit: `55ff380e`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`
- **Symptom:** Tổng số đếm các trạng thái trên thanh thống kê sơ đồ phòng vượt quá tổng số phòng thực tế (ví dụ 26/25 = 104%) và thẻ phòng có lịch đặt trước hôm nay vẫn hiển thị badge "Trống" thay vì "Đã đặt".
- **Root Cause:** Một phòng có trạng thái READY kèm booking hôm nay bị đếm trùng vào cả nhóm Trống lẫn nhóm Đã đặt, và lớp hiển thị thẻ phòng chưa ưu tiên trạng thái reserved-today sang badge tím "Đã đặt".
- **Preconditions:** Khách sạn có ít nhất 1 phòng Trống đã được gán booking đến trong hôm nay
- **Steps:** 1. Mở /hotels/{hotelId}/rooms trên chế độ Sơ đồ phòng. 2. Cộng tổng số phòng ở toàn bộ các pill/cột trạng thái trên thanh thống kê và so sánh với tổng số phòng của khách sạn. 3. Kiểm tra thẻ phòng của phòng có đặt trước hôm nay.
- **Expected Invariants:** Tổng số lượng các nhóm trạng thái luôn bằng đúng 100% tổng số phòng vật lý, không bao giờ vượt 100%; Thẻ phòng có đặt trước hôm nay hiển thị badge "Đã đặt" màu tím, không hiển thị "Trống"
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`, `services/auth-service/src/modules/property/infrastructure/repositories/hotel-rooms.repository.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/hotel-rooms-projection.spec.ts`, `services/auth-service/src/modules/property/tests/overdue-checkout-projection.spec.ts`
- **Last Verification Note:** Browser re-verified: 25/25 rooms, percentages sum 100% (40+48+4+8+0)

#### `REG-RM-005` — Tính trạng thái "Ở trên 1 ngày" (occupied_long) & stayDays theo thời lượng thực tế (không nhảy sai sau 00:00 hay +1); 6 màu tách biệt
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:39a3fe12,83439e48` (2026-12-10, commit: `acd057fe`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`
- **Symptom:** Khách mới check-in tối hôm trước sang 00:01 sáng hôm sau lập tức nhảy sang trạng thái "Ở trên 1 ngày" hoặc hiển thị stayDays bị cộng dư +1 ngày; màu sắc các trạng thái phòng dễ nhầm lẫn.
- **Root Cause:** staff-rooms-client.tsx tính stayDays theo hiệu ngày lịch (calendar date diff + 1) thay vì thời lượng lưu trú thực tế (elapsed duration >= 24h) từ thời điểm checkedInAt.
- **Preconditions:** Có phòng mới check-in chưa đủ 24 giờ (kể cả qua mốc 00:00) và phòng đã ở thực tế trên 24 giờ
- **Steps:** 1. Mở /hotels/{hotelId}/rooms và kiểm tra nhãn số ngày ở (stayDays) cùng trạng thái của phòng mới check-in dưới 24 giờ. 2. Kiểm tra phòng đã ở trên 24 giờ hiển thị trạng thái "Ở trên 1 ngày" (occupied_long). 3. Kiểm tra bảng màu phân biệt đủ 6 trạng thái phòng trên sơ đồ.
- **Expected Invariants:** Phòng mới check-in chưa đủ 24 giờ không bị nhảy sang occupied_long sau 00:00 và stayDays không bị cộng dư +1; Phòng ở thực tế trên 1 ngày (elapsed >= 24h) hiển thị chính xác trạng thái occupied_long; Bộ 6 trạng thái phòng trên sơ đồ phân màu tách biệt, dễ nhận diện
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`

#### `REG-RM-006` — Phòng OCCUPIED không có GuestStay (OCCUPIED_WITHOUT_ACTIVE_STAY_CONFLICT) hiện cảnh báo rõ & có đường giải phóng an toàn
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:446dba4c` (2026-12-08, commit: `4bf043c9`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`
- **Symptom:** Phòng bị lệch dữ liệu ở trạng thái OCCUPIED nhưng không có bản ghi GuestStay đang hoạt động khiến lễ tân bị kẹt chết phòng, bấm nút phụ thuộc stay bị lỗi và không thể giải phóng phòng.
- **Root Cause:** HotelRoomsService khóa chuyển trạng thái phòng OCCUPIED mà không có ngoại lệ giải phóng khi activeStay = null, còn FrontDeskRoomDetailPanel vẫn hiển thị các nút thao tác phụ thuộc stay.
- **Preconditions:** Fixture có 1 phòng ở trạng thái OCCUPIED nhưng không có GuestStay active (orphaned_occupied)
- **Steps:** 1. Mở /hotels/{hotelId}/rooms và click vào phòng OCCUPIED bị mất GuestStay. 2. Kiểm tra banner cảnh báo lệch trạng thái và xác nhận các nút vô nghĩa phụ thuộc stay (Gia hạn, Chuyển phòng, Check-out theo stay) được ẩn. 3. Bấm thao tác giải phóng phòng an toàn (chuyển sang Đang dọn/Trống) và xác nhận phòng thoát kẹt thành công.
- **Expected Invariants:** Panel chi tiết hiển thị cảnh báo rõ ràng cho trạng thái OCCUPIED không có GuestStay; Ẩn toàn bộ nút vô nghĩa phụ thuộc stay active; Hành động giải phóng phòng thành công HTTP 200 và cập nhật lại trạng thái phòng sạch trên sơ đồ
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/components/front-desk-room-detail-panel.tsx`, `services/auth-service/src/modules/property/application/hotel-rooms.service.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/hotel-operation-permissions.spec.ts`

#### `REG-RM-007` — showWarningAlert không tự tắt trước khi đọc; Escape trên SweetAlert không đóng modal nền; thao tác lỗi không báo thành công
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:cf291d70` (2026-12-09, commit: `1f581221`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/front-desk`
- **Symptom:** Cảnh báo xung đột phòng tự đóng sau vài giây khi lễ tân chưa kịp đọc; nhấn Escape để đóng hộp thoại SweetAlert lại đóng luôn cả modal đặt phòng phía dưới làm mất toàn bộ dữ liệu đang nhập; một số thao tác thất bại vẫn hiện toast thành công.
- **Root Cause:** showWarningAlert dùng timer auto-close quá ngắn, listener phím Escape trên modal nền không kiểm tra Swal.isVisible(), và nhánh bắt lỗi không return sớm trước khi gọi thông báo thành công.
- **Preconditions:** Mở modal Đặt phòng / Chi tiết phòng có kích hoạt cảnh báo hoặc lỗi xung đột
- **Steps:** 1. Kích hoạt một cảnh báo qua showWarningAlert (ví dụ xung đột đặt phòng/phòng quá hạn) và đợi > 5 giây để xác nhận cảnh báo không tự tắt. 2. Khi SweetAlert đang mở phía trên modal đặt phòng, nhấn phím Escape. 3. Gửi một thao tác bị backend trả lỗi (ví dụ 409 conflict) và kiểm tra không có toast/alert thành công đi kèm.
- **Expected Invariants:** showWarningAlert giữ mở cho tới khi người dùng chủ động bấm xác nhận; Nhấn Escape chỉ đóng SweetAlert, modal đặt phòng phía dưới vẫn giữ nguyên dữ liệu đã nhập; Thao tác trả lỗi tuyệt đối không hiển thị kèm thông báo thành công
- **Affected Files:** `frontends/front-end-vietsage/src/libs/swal.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/front-desk-room-detail-panel.tsx`
- **Unit Tests:** `frontends/front-end-vietsage/src/libs/swal.test.ts`, `frontends/front-end-vietsage/src/libs/swal.test.mjs`

#### `REG-RM-008` — Click menu "Phòng & Check-in" mặc định mở Sơ đồ phòng; reload (F5) giữ nguyên sub-tab hiện tại qua URL query
- **Severity / Status:** `P2` / `active` | **Origin:** `conversation:dce58131` (2026-12-05, commit: `926eb9b3`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`
- **Symptom:** Bấm vào menu "Phòng & Check-in" đôi khi mở nhầm tab cũ lưu trong store, hoặc khi đang ở sub-tab khác (Timeline/Đặt trước) rồi bấm F5 reload lại bị nhảy về tab đầu tiên.
- **Root Cause:** Trạng thái sub-tab trước đây chỉ giữ trong state cục bộ/store mà không đồng bộ URL query parameter qua hook useUrlTabState.
- **Preconditions:** Đăng nhập TENANT_OWNER hoặc HOTEL_FRONTDESK
- **Steps:** 1. Click mục "Phòng & Check-in" trên sidebar và xác nhận mặc định mở sub-tab Sơ đồ phòng. 2. Chuyển sang sub-tab khác (ví dụ Timeline hoặc Đặt trước), xác nhận URL cập nhật query param. 3. Nhấn F5 reload trang và xác nhận sub-tab hiện tại được giữ nguyên.
- **Expected Invariants:** Vào từ menu "Phòng & Check-in" (không có query tab) luôn mở mặc định Sơ đồ phòng; Reload (F5) giữ nguyên chính xác sub-tab đang xem nhờ URL query state
- **Affected Files:** `frontends/front-end-vietsage/src/core/navigation/use-url-tab-state.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-ops/reservation-tab-continuation.test.mjs`

#### `REG-RM-009` — Modal Đặt trước nhanh/Đoàn không trùng 2 pill "1 đêm" hay cắt nút footer; đóng check-in 1 phòng hỏi "Thoát nhận phòng?"; vs-bottom-nav mobile không che modal
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:e8d5f0b8,04a70570` (2026-12-10, commit: `55ff380e`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`
- **Symptom:** Modal Đặt trước nhanh/Đoàn hiển thị lặp 2 pill "1 đêm" và bị cắt nút hành động ở footer trên màn hình nhỏ; đóng form check-in 1 phòng hiện câu hỏi sai ngữ cảnh đoàn; trên mobile thanh điều hướng dưới (vs-bottom-nav) đè lên chân modal.
- **Root Cause:** Badge số đêm bị render lặp ở cả header lẫn tóm tắt, container modal thiếu flex/overflow-y chuẩn cho footer cố định, copy xác nhận đóng form dùng chung cho đoàn và lẻ, và z-index của vs-bottom-nav cao hơn hoặc trùng lớp modal.
- **Preconditions:** Kiểm thử trên cả viewport desktop (1280x720) và mobile (390x844)
- **Steps:** 1. Mở modal Đặt trước nhanh và modal Đặt đoàn tại /hotels/{hotelId}/rooms, kiểm tra chỉ có 1 pill số đêm duy nhất và toàn bộ nút footer nằm gọn trong viewport không bị cắt. 2. Mở modal Check-in 1 phòng, nhập thử dữ liệu rồi bấm đóng để kiểm tra hộp thoại xác nhận hiển thị chính xác "Thoát nhận phòng?". 3. Thu nhỏ về viewport mobile (390x844), mở modal và kiểm tra thanh vs-bottom-nav không che khuất nút footer của modal.
- **Expected Invariants:** Không lặp 2 pill "1 đêm" và nút footer của modal Đặt trước nhanh/Đoàn luôn hiển thị đầy đủ, click được; Đóng check-in 1 phòng hỏi đúng copy "Thoát nhận phòng?"; Trên mobile, vs-bottom-nav không đè lên chân modal đang mở
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/_components/vs-bottom-nav.tsx`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/staff-rooms-client.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/components/group-check-in-modal.tsx`

#### `REG-RM-010` — [OPEN BUG] Tài khoản housekeeping@vietsage.vn khi mới vào /rooms?status=processing hiện badge tab "Tất cả" = 3 thay vì tổng số phòng (25)
- **Severity / Status:** `P2` / `active` | **Origin:** `conversation:e8d5f0b8` (2026-12-10, commit: `null`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`
- **Symptom:** Khi đăng nhập bằng housekeeping@vietsage.vn và vừa điều hướng vào /hotels/{hotelId}/rooms?status=processing, badge số lượng trên tab "Tất cả" hiển thị 3 (số phòng của tập lọc processing) thay vì tổng số phòng thực tế (25) cho tới khi người dùng bấm vào chi tiết phòng hoặc chuyển tab.
- **Root Cause:** HousekeepingWorkspace tính số đếm tab "Tất cả" từ danh sách phòng đã bị lọc theo query status=processing ở lượt load đầu tiên thay vì đọc tổng số phòng chưa lọc (summary counts) từ API.
- **Preconditions:** Khách sạn có 25 phòng trong đó có 3 phòng ở trạng thái PROCESSING; Đăng nhập bằng tài khoản buồng phòng housekeeping@vietsage.vn
- **Steps:** 1. Đăng nhập housekeeping@vietsage.vn và mở trực tiếp /hotels/{hotelId}/rooms?status=processing. 2. Đọc giá trị badge hiển thị trên tab "Tất cả" ngay sau lần tải đầu tiên (trước khi click tab khác).
- **Expected Invariants:** Ngay ở lần tải đầu tiên với ?status=processing, badge tab "Tất cả" phải hiển thị đúng tổng số phòng (25), không hiển thị số lượng của tab đang lọc (3)
- **Affected Files:** `frontends/front-end-vietsage/src/features/housekeeping/components/housekeeping-workspace.tsx`, `frontends/front-end-vietsage/src/features/housekeeping/hooks/use-housekeeping.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/page.tsx`
- **Last Verification Note:** Browser re-verified: housekeeping ?status=processing shows Can don 2, Tat ca 25 on initial render

</details>

### Sổ Doanh thu, Công nợ & Kho hàng (`reports_ledger` — 4)

| ID | Sev | Status | Reg# | Title | Roles | Automation | Last Verified |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| `REG-RPT-001` | **P1** | `active` | 1 | Sửa & lưu ghi chú Sổ doanh thu thành công 200 trên mọi ngày (kể cả folio nhiều ngày & trước hôm nay), giữ sau reload; không ghép lặp "P P.205" | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · browser | `pass` 2026-12-08 `4bcde53a` |
| `REG-RPT-002` | **P0** | `active` | 2 | Chuyển nợ tháng sau / Tất toán hàng loạt atomic, SweetAlert nổi trên modal, link Tất toán không trắng hover, reset TT mỗi ngày & input dd/mm/yyyy | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · browser | `pass` 2026-12-10 `88be9980` |
| `REG-RPT-003` | **P1** | `active` | 1 | Nút Import Excel Sổ doanh thu & Kho chỉ hiện cho TENANT_OWNER (ẩn với Lễ tân); full-overwrite không ảnh hưởng Check-in/Folio | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 1 test(s) · browser | `pass` 2026-12-10 `ffdc0d23` |
| `REG-RPT-004` | **P1** | `active` | 1 | Xuất Excel Sổ kho đủ multi-sheet đúng định dạng ngày & tên file không dấu; sửa trực tiếp & hoàn tác/xóa khi tồn = 0 không tràn bảng | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 2 test(s) · browser | `pass` 2026-12-06 `33c96239` |

<details><summary>Chi tiết kịch bản & Invariants (4 cases)</summary>

#### `REG-RPT-001` — Sửa & lưu ghi chú Sổ doanh thu thành công 200 trên mọi ngày (kể cả folio nhiều ngày & trước hôm nay), giữ sau reload; không ghép lặp "P P.205"
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:a28fd2e6,e4c477fd` (2026-12-08, commit: `4bcde53a`) | **Safe in Prod:** `false`
- **Routes:** `/owner/hotels/{hotelId}/reports`, `/hotels/{hotelId}/reports`
- **Symptom:** Sửa ghi chú trực tiếp trên Sổ doanh thu cho các dòng folio kéo dài nhiều ngày hoặc các ngày trước hôm nay bị lỗi khi lưu hoặc mất ghi chú sau F5; tên phòng có sẵn tiền tố P. bị nối lặp thành "P P.205".
- **Root Cause:** Khóa lưu ghi chú trên Sổ doanh thu không định danh đúng theo cặp (row/folio, entryDate) và hàm format tên phòng tự ghép thêm tiền tố "P " ngay cả khi roomNumber đã bắt đầu bằng "P.".
- **Preconditions:** Sổ doanh thu có dòng từ folio xuất hiện trên nhiều ngày (bao gồm ngày quá khứ) và phòng có mã dạng "P.205"
- **Steps:** 1. Mở Sổ doanh thu, sửa ghi chú của dòng thuộc ngày trước hôm nay và dòng thuộc folio xuất hiện nhiều ngày, sau đó lưu. 2. Kiểm tra API trả HTTP 200 và reload trang (F5) để xác nhận ghi chú vẫn được giữ nguyên đúng từng ngày. 3. Kiểm tra cột hiển thị số phòng cho phòng "P.205".
- **Expected Invariants:** Lưu ghi chú Sổ doanh thu trả HTTP 200 trên mọi ngày (quá khứ, hiện tại, folio nhiều ngày) và giữ nguyên sau reload; Tên phòng hiển thị đúng tên gốc ("P.205"), không ghép lặp thành "P P.205"
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-reports/components/revenue-book-spreadsheet.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/components/revenue-book-workspace.tsx`, `services/auth-service/src/modules/property/application/hotel-revenue-book.service.ts`, `services/auth-service/src/modules/property/domain/hotel-revenue-book.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/hotel-revenue-book.service.spec.ts`, `services/auth-service/src/modules/property/tests/hotel-revenue-book.domain.spec.ts`

#### `REG-RPT-002` — Chuyển nợ tháng sau / Tất toán hàng loạt atomic, SweetAlert nổi trên modal, link Tất toán không trắng hover, reset TT mỗi ngày & input dd/mm/yyyy
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:f17fbf6c,d7ac2759,bdf056b9` (2026-12-10, commit: `88be9980`) | **Safe in Prod:** `false`
- **Routes:** `/owner/hotels/{hotelId}/reports`, `/hotels/{hotelId}/reports`
- **Symptom:** Chuyển nợ tháng sau hoặc tất toán hàng loạt gọi từng request lẻ gây chậm/lệch tổng công nợ với dòng con; SweetAlert bị chìm dưới <dialog> top-layer; link Tất toán đi sai tab hoặc trắng chữ khi hover; cột TT tăng liên tục không reset về 1 mỗi ngày sau dòng Cộng ngày; ô ngày hiện sai định dạng mm/dd/yyyy.
- **Root Cause:** Thiếu endpoint bulk atomic cho chuyển nợ/tất toán, dialog native <dialog> chiếm top-layer đè SweetAlert thay vì portal hóa, công thức cộng dồn nợ chưa trừ nợ đã chuyển, và bộ đếm TT/export Excel không reset theo nhóm ngày.
- **Preconditions:** Sổ doanh thu tháng có nhiều dòng công nợ mở qua ít nhất 2 ngày khác nhau
- **Steps:** 1. Chọn nhiều dòng công nợ và chạy Chuyển nợ tháng sau / Tất toán hàng loạt; kiểm tra 1 request atomic nhanh và đối chiếu tổng công nợ khớp tổng các dòng con. 2. Xác nhận hộp thoại SweetAlert xác nhận nổi lên trên modal dialog, bấm được bình thường. 3. Hover và click link Tất toán để kiểm tra màu chữ rõ ràng (không trắng box) và đi đúng tab đích. 4. Kiểm tra cột TT trên UI và file Excel xuất ra reset về 1 ở mỗi ngày mới sau dòng "Cộng ngày", cùng định dạng input ngày dd/mm/yyyy.
- **Expected Invariants:** Chuyển nợ tháng sau và Tất toán hàng loạt thực thi bằng endpoint atomic backend, tổng nợ luôn khớp chính xác tổng dòng con; SweetAlert luôn hiển thị phía trên modal, không bị <dialog> top-layer che khuất; Link Tất toán giữ độ tương phản tốt khi hover và điều hướng đúng tab; Cột TT reset về 1 cho mỗi ngày sau dòng Cộng ngày trên cả UI và Excel; mọi ô ngày nhập/hiển thị chuẩn dd/mm/yyyy
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-reports/components/revenue-book-workspace.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/components/revenue-book-spreadsheet.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/components/revenue-book-dialog.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/utils/revenue-book-export.ts`, `services/auth-service/src/modules/property/api/hotel-revenue-book.controller.ts`, `services/auth-service/src/modules/property/application/hotel-revenue-book.service.ts`, `services/auth-service/src/modules/property/domain/schemas/hotel-revenue-book.schema.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/hotel-revenue-book.service.spec.ts`, `frontends/front-end-vietsage/src/features/hotel-reports/utils/revenue-book-export.test.ts`

#### `REG-RPT-003` — Nút Import Excel Sổ doanh thu & Kho chỉ hiện cho TENANT_OWNER (ẩn với Lễ tân); full-overwrite không ảnh hưởng Check-in/Folio
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:ad251e88,f17fbf6c` (2026-12-10, commit: `ae2e6565`) | **Safe in Prod:** `false`
- **Routes:** `/owner/hotels/{hotelId}/reports`, `/hotels/{hotelId}/reports`
- **Symptom:** Lễ tân nhìn thấy hoặc có thể bấm nút Import Excel đè dữ liệu sổ thu/kho; hoặc sau khi Owner import full-overwrite thì bị ảnh hưởng dữ liệu Check-in/Folio đang vận hành và check-out mới không ghi tiếp vào sổ.
- **Root Cause:** Thiếu kiểm soát hiển thị và phân quyền role-gate chỉ dành cho TENANT_OWNER/ADMIN ở nút Import Excel, và phạm vi ghi đè sổ doanh thu cần cô lập chặt khỏi bảng lưu trú/folio.
- **Preconditions:** Có sẵn file Excel hợp lệ mẫu Sổ doanh thu & Sổ kho, cùng 1 phòng đang ở (in-house) có folio mở
- **Steps:** 1. Đăng nhập HOTEL_FRONTDESK, mở Sổ doanh thu & Sổ kho và xác nhận nút Import Excel bị ẩn hoàn toàn. 2. Đăng nhập TENANT_OWNER, xác nhận nút Import Excel hiển thị và thực hiện import full-overwrite cho Sổ doanh thu/Kho. 3. Kiểm tra phòng đang ở & folio vẫn nguyên vẹn, sau đó check-out phòng này và xác nhận giao dịch mới tiếp tục ghi bình thường vào Sổ doanh thu.
- **Expected Invariants:** Nút Import Excel chỉ hiển thị cho TENANT_OWNER và bị ẩn/chặn đối với HOTEL_FRONTDESK; Import full-overwrite chỉ thay thế dữ liệu Sổ doanh thu/Kho, không sửa hay xóa bản ghi Check-in/Stay/Folio; Check-out mới phát sinh sau import vẫn tự động ghi sổ doanh thu bình thường
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-reports/components/revenue-book-workspace.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/components/inventory-ledger-workspace.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/components/report-excel-import-dialog.tsx`, `services/auth-service/src/modules/property/application/hotel-revenue-book-excel.service.ts`, `services/auth-service/src/modules/property/application/hotel-inventory-excel.service.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/hotel-report-excel-import.spec.ts`
- **Last Verification Note:** Browser + Jest verified: Nhap Excel visible for TENANT_OWNER on ?tab=book

#### `REG-RPT-004` — Xuất Excel Sổ kho đủ multi-sheet đúng định dạng ngày & tên file không dấu; sửa trực tiếp & hoàn tác/xóa khi tồn = 0 không tràn bảng
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:5cadce8f,41b2084d,7f1ede6d` (2026-12-06, commit: `33c96239`) | **Safe in Prod:** `false`
- **Routes:** `/owner/hotels/{hotelId}/reports`, `/hotels/{hotelId}/reports`
- **Symptom:** Xuất Excel Sổ kho chỉ xuất 1 sheet thiếu lịch sử xuất nhập hoặc đặt tên file có dấu gây lỗi tải xuống; chỉnh sửa inline trên bảng Sổ kho gây tràn cột ngang và không cho hoàn tác/xóa mặt hàng khi tồn kho = 0.
- **Root Cause:** Hàm inventory-ledger-export chưa xây dựng đủ các sheet tổng hợp/chi tiết theo chuẩn ngày dd/mm/yyyy với slug tên file không dấu, và bảng Sổ kho chưa giữ độ rộng cột ổn định khi bật ô sửa inline hoặc cho phép xóa khi tồn = 0.
- **Preconditions:** Sổ kho có dữ liệu nhập/xuất và ít nhất 1 mặt hàng có tồn kho = 0
- **Steps:** 1. Mở tab Sổ kho và bấm Xuất Excel; kiểm tra tên file tải về không dấu, mở file kiểm tra đủ multi-sheet và định dạng ngày. 2. Sửa số lượng/ghi chú trực tiếp (inline) trên bảng và xác nhận bảng không bị tràn layout. 3. Thực hiện hoàn tác/xóa 1 mặt hàng có tồn = 0 và xác nhận thao tác thành công.
- **Expected Invariants:** File Excel Sổ kho có tên không dấu, chứa đủ các sheet (tổng hợp & chi tiết) với định dạng ngày chuẩn; Chỉnh sửa inline trên bảng giữ layout gọn, không tràn bảng; Hoàn tác/xóa thành công mặt hàng khi tồn kho = 0
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-reports/components/inventory-ledger-workspace.tsx`, `frontends/front-end-vietsage/src/features/hotel-reports/utils/inventory-ledger-export.ts`, `frontends/front-end-vietsage/src/features/hotel-reports/types/inventory-ledger-contract.ts`, `services/auth-service/src/modules/property/application/hotel-inventory-ledger.service.ts`, `services/auth-service/src/modules/property/domain/schemas/hotel-inventory-ledger.schema.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-reports/utils/inventory-ledger-export.test.ts`, `services/auth-service/src/modules/property/tests/hotel-inventory-ledger.domain.spec.ts`

</details>

### Channel Manager & Phân quyền đa vai trò (`channel_rbac` — 3)

| ID | Sev | Status | Reg# | Title | Roles | Automation | Last Verified |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| `REG-CM-001` | **P0** | `active` | 1 | Tài khoản Lễ tân (frontdesk@vietsage.vn) xem được Đơn đặt phòng OTA sạch 200, không gọi nhầm API kỹ thuật của Owner (0 lỗi 403/500) | `HOTEL_FRONTDESK`, `TENANT_OWNER` | `unit` · 2 test(s) · browser | `pass` 2026-12-10 `82778969` |
| `REG-CM-002` | **P1** | `active` | 1 | Channel Manager ?tab=BOOKINGS hiển thị KPI "ĐANG GIỮ PHÒNG" khớp đúng số đơn CONFIRMED & bộ lọc "Giữ phòng" trả đủ danh sách | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `partial` · 1 test(s) · browser | `pass` 2026-12-10 `55ff380e` |
| `REG-RBAC-001` | **P0** | `active` | 1 | Cô lập chặt phạm vi theo phòng (vsh.room101@vietsage.vn chỉ thấy phòng 101, 0 lỗi 403/500) & đổi tài khoản Lễ tân -> Owner tự điều hướng đúng dashboard owner | `HOTEL_FRONTDESK_ROOM_SCOPED`, `HOTEL_FRONTDESK`, `TENANT_OWNER` | `unit` · 3 test(s) · browser | `pass` 2026-12-08 `0ad8a56b` |

<details><summary>Chi tiết kịch bản & Invariants (3 cases)</summary>

#### `REG-CM-001` — Tài khoản Lễ tân (frontdesk@vietsage.vn) xem được Đơn đặt phòng OTA sạch 200, không gọi nhầm API kỹ thuật của Owner (0 lỗi 403/500)
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:5a1d9051` (2026-12-10, commit: `82778969`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/channel-manager`, `/owner/hotels/{hotelId}/channel-manager`
- **Symptom:** Lễ tân mở trang Channel Manager để xem đơn đặt phòng OTA bị lỗi 403 Forbidden hoặc 500 vì trang tự động gọi các endpoint cấu hình/mapping kỹ thuật chỉ dành cho Owner.
- **Root Cause:** ChannelManagerPage kích hoạt fetch các query kỹ thuật (Channex setup/mapping/diagnostics) bất kể quyền của vai trò đăng nhập, và controller chưa tách rõ quyền đọc đơn OTA cho lễ tân.
- **Preconditions:** Đăng nhập tài khoản lễ tân frontdesk@vietsage.vn
- **Steps:** 1. Mở /hotels/{hotelId}/channel-manager bằng tài khoản frontdesk@vietsage.vn. 2. Kiểm tra tab Đơn đặt phòng OTA hiển thị danh sách đơn bình thường. 3. Mở tab Network kiểm tra toàn bộ request phát sinh.
- **Expected Invariants:** Lễ tân xem được đầy đủ danh sách Đơn đặt phòng OTA với HTTP 200; Không phát sinh bất kỳ request 403 hoặc 500 nào tới các API cấu hình kỹ thuật của Owner
- **Affected Files:** `frontends/front-end-vietsage/src/features/channel-manager/pages/channel-manager-page.tsx`, `services/auth-service/src/modules/channel-manager/controllers/channel-manager.controller.ts`
- **Unit Tests:** `services/auth-service/src/modules/channel-manager/channel-manager-permissions.spec.ts`, `frontends/front-end-vietsage/src/features/channel-manager/utils/channel-manager-access.test.ts`

#### `REG-CM-002` — Channel Manager ?tab=BOOKINGS hiển thị KPI "ĐANG GIỮ PHÒNG" khớp đúng số đơn CONFIRMED & bộ lọc "Giữ phòng" trả đủ danh sách
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:e8d5f0b8` (2026-12-10, commit: `55ff380e`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/channel-manager`, `/owner/hotels/{hotelId}/channel-manager`
- **Symptom:** Trên Channel Manager ?tab=BOOKINGS, thẻ KPI "ĐANG GIỮ PHÒNG" hiển thị 0 dù có nhiều đơn OTA trạng thái CONFIRMED, và khi bấm bộ lọc "Giữ phòng" danh sách trả về rỗng.
- **Root Cause:** Bộ đếm KPI và bộ lọc trạng thái đơn OTA trên channex-booking-ingestion.service / ota-bookings-tab ánh xạ lệch enum trạng thái CONFIRMED so với giá trị lọc "Giữ phòng".
- **Preconditions:** Khách sạn có ít nhất 1 đơn OTA ở trạng thái CONFIRMED
- **Steps:** 1. Mở /hotels/{hotelId}/channel-manager?tab=BOOKINGS (hoặc route owner tương đương). 2. Đọc chỉ số trên thẻ KPI "ĐANG GIỮ PHÒNG" và đối chiếu với số đơn trạng thái CONFIRMED thực tế. 3. Chọn bộ lọc "Giữ phòng" và kiểm tra số dòng hiển thị trong bảng.
- **Expected Invariants:** KPI "ĐANG GIỮ PHÒNG" khớp chính xác số lượng đơn OTA trạng thái CONFIRMED; Bộ lọc "Giữ phòng" trả về đầy đủ các đơn CONFIRMED tương ứng, không trả rỗng
- **Affected Files:** `services/auth-service/src/modules/channel-manager/services/channex-booking-ingestion.service.ts`, `frontends/front-end-vietsage/src/features/channel-manager/components/ota-bookings-tab.tsx`, `frontends/front-end-vietsage/src/features/channel-manager/pages/channel-manager-page.tsx`
- **Unit Tests:** `services/auth-service/src/modules/channel-manager/services/channex-booking-ingestion.service.spec.ts`

#### `REG-RBAC-001` — Cô lập chặt phạm vi theo phòng (vsh.room101@vietsage.vn chỉ thấy phòng 101, 0 lỗi 403/500) & đổi tài khoản Lễ tân -> Owner tự điều hướng đúng dashboard owner
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:e8d5f0b8,fa9f812e` (2026-12-08, commit: `0ad8a56b`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/front-desk`, `/hotels/{hotelId}/billing`, `/hotels/{hotelId}/requests`, `/owner/dashboard`
- **Symptom:** Tài khoản lễ tân bị giới hạn theo phòng (room-scoped như vsh.room101@vietsage.vn) thấy rò dữ liệu phòng khác hoặc gặp lỗi 403/500 trên /rooms, /front-desk, /billing, /requests; khi đăng xuất Lễ tân rồi đăng nhập Owner lại bị giữ callbackUrl cũ của Lễ tân.
- **Root Cause:** Một số query/endpoint reservations & requests chưa áp bộ lọc roomScope khi nhân viên chỉ được gán phòng cụ thể, và luồng đổi tài khoản chưa cô lập redirect giữa các workspace khác vai trò.
- **Preconditions:** Có tài khoản room-scoped chỉ gán phòng 101 (vsh.room101@vietsage.vn), tài khoản Lễ tân và tài khoản Owner
- **Steps:** 1. Đăng nhập vsh.room101@vietsage.vn và đi lần lượt qua /rooms, /front-desk, /billing, /requests. 2. Xác nhận toàn bộ màn hình chỉ hiển thị dữ liệu thuộc phòng 101 và Network không có 403/500. 3. Đăng xuất từ một route lễ tân (/hotels/{hotelId}/rooms) rồi đăng nhập lại bằng tài khoản TENANT_OWNER.
- **Expected Invariants:** Tài khoản room-scoped chỉ thấy duy nhất phòng 101 trên cả /rooms, /front-desk, /billing và /requests; Không có lỗi HTTP 403/500 nào phát sinh trong suốt luồng duyệt của room-scoped; Đổi tài khoản từ Lễ tân sang Owner tự điều hướng sạch về /owner/dashboard
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/rooms/page.tsx`, `frontends/front-end-vietsage/src/app/(vietsage)/hotels/[hotelId]/requests/request-queue-client.tsx`, `frontends/front-end-vietsage/src/app/(vietsage)/owner/(global)/dashboard/page.tsx`, `services/auth-service/src/modules/property/api/reservations.controller.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/hotel-room-staff-scope.spec.ts`, `frontends/front-end-vietsage/scripts/staff-room-scope-contract.test.mjs`, `frontends/front-end-vietsage/src/features/auth/utils/redirect-isolation.test.ts`

</details>

### Khai báo tạm trú BCA/KBTT & Mobile Intake (`kbtt_mobile` — 3)

| ID | Sev | Status | Reg# | Title | Roles | Automation | Last Verified |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| `REG-KBTT-001` | **P0** | `active` | 2 | Đối chiếu & gửi khai báo BCA không chặn nhầm ngày hợp lệ, hiển thị rõ sendBlockedReason, không nháy nút 5s khi polling, nhận badge BCA_ONLY & khóa cấu hình prod khi chưa kết nối | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 5 test(s) · browser · `bca-approval-gate` | `pass` 2026-12-06 `c1a86444` |
| `REG-KBTT-002` | **P1** | `active` | 1 | Xuất Excel khai báo tạm trú khớp template cổng BCA (tên sheet, dòng mẫu, in hoa/đậm, tên file không dấu, bỏ qua bản ghi không hợp lệ) | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 1 test(s) · headless · `bca-approval-gate` | `pass` 2026-12-06 `2e8808b4` |
| `REG-MOB-001` | **P1** | `active` | 1 | Scanner JWT của Mobile Intake POST thành công lên API; quét QR & validate CCCD khớp mã thế kỷ/năm sinh; ghép trạm App + Web không phát trùng tiếng | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 4 test(s) · headless | `pass` 2026-12-09 `314868f5` |

<details><summary>Chi tiết kịch bản & Invariants (3 cases)</summary>

#### `REG-KBTT-001` — Đối chiếu & gửi khai báo BCA không chặn nhầm ngày hợp lệ, hiển thị rõ sendBlockedReason, không nháy nút 5s khi polling, nhận badge BCA_ONLY & khóa cấu hình prod khi chưa kết nối
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:f52baae1,9161ee93,dbe5c3c5,55ca6862,6b8d42b7` (2026-12-06, commit: `c1a86444`) | **Safe in Prod:** `false` | **BCA Gate:** `requires explicit user approval on real BCA link`
- **Routes:** `/owner/hotels/{hotelId}/kbtt`, `/hotels/{hotelId}/kbtt`, `/owner/hotels/{hotelId}/settings`
- **Symptom:** Gửi khai báo tạm trú BCA bị chặn nhầm với ngày hợp lệ nhưng không hiện lý do (sendBlockedReason); nút hành động nhấp nháy mỗi 5 giây khi polling; khách chỉ có trên cổng BCA không gắn badge "Chưa trên VietSage" (BCA_ONLY); tab cấu hình gửi tự động mở khóa trên prod khi chưa kết nối BCA.
- **Root Cause:** Kiểm tra biên ngày khai báo lệch múi giờ Asia/Ho_Chi_Minh, trạng thái loading của polling 5s làm reset nút thao tác, reconciliation thiếu phân loại BCA_ONLY và cấu hình submission chưa khóa mặc định khi chưa có kết nối hợp lệ.
- **Preconditions:** Kiểm tra cấu hình link BCA hiện tại của dự án/khách sạn trước khi chạy; Nếu dự án đang dùng link BCA thật (mọi origin khác https://api-kbtt.ai-vlab.com / tài khoản demo_tich_hop), BẮT BUỘC phải được người dùng cho phép rõ ràng mới được thực thi case này (mặc định báo BLOCKED và hỏi duyệt); Chỉ tự chạy kiểm thử trực tiếp trên origin demo được cấp phép https://api-kbtt.ai-vlab.com với tài khoản demo_tich_hop và khách synthetic, hoặc chạy unit tests offline
- **Steps:** 1. Chạy bộ unit tests KBTT (kbtt.service, kbtt-reconciliation, kbtt-declaration-dates, bca-submission-config). 2. Trên môi trường demo được phép (demo_tich_hop @ https://api-kbtt.ai-vlab.com), mở màn hình KBTT kiểm tra không chặn nhầm ngày hợp lệ và hồ sơ thiếu thông tin hiển thị rõ sendBlockedReason. 3. Quan sát nút thao tác trong 10-15 giây polling để xác nhận không bị nháy mỗi 5 giây. 4. Kiểm tra bản ghi chỉ có phía BCA gắn badge "Chưa trên VietSage" (BCA_ONLY) và cấu hình tự động bị khóa khi chưa kết nối.
- **Expected Invariants:** Ngày lưu trú hợp lệ không bị chặn nhầm; trường hợp bị chặn luôn hiển thị rõ sendBlockedReason; Polling 5s chạy nền êm, không làm nháy/disable nút thao tác; Khách chỉ tồn tại phía BCA gắn đúng badge "Chưa trên VietSage" (BCA_ONLY); Tab cấu hình gửi tự động bị khóa an toàn trên prod khi khách sạn chưa kết nối BCA
- **Affected Files:** `frontends/front-end-vietsage/src/features/kbtt/components/in-house-reconciliation.tsx`, `frontends/front-end-vietsage/src/features/kbtt/components/kbtt-declarations-page.tsx`, `frontends/front-end-vietsage/src/features/kbtt/components/in-house-declaration-cells.tsx`, `services/auth-service/src/modules/kbtt/application/kbtt.service.ts`, `services/auth-service/src/modules/kbtt/application/kbtt-reconciliation.service.ts`, `services/auth-service/src/modules/kbtt/application/bca-submission-config.service.ts`
- **Unit Tests:** `services/auth-service/src/modules/kbtt/application/kbtt.service.spec.ts`, `services/auth-service/src/modules/kbtt/tests/kbtt-reconciliation.service.spec.ts`, `services/auth-service/src/modules/kbtt/tests/kbtt-declaration-dates.spec.ts`, `services/auth-service/src/modules/kbtt/tests/bca-submission-config.spec.ts`, `frontends/front-end-vietsage/src/features/kbtt/kbtt-reconciliation.test.mjs`

#### `REG-KBTT-002` — Xuất Excel khai báo tạm trú khớp template cổng BCA (tên sheet, dòng mẫu, in hoa/đậm, tên file không dấu, bỏ qua bản ghi không hợp lệ)
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:7026d6ec,5d3a618b,de9697c8` (2026-12-06, commit: `2e8808b4`) | **Safe in Prod:** `true` | **BCA Gate:** `requires explicit user approval on real BCA link`
- **Routes:** `/owner/hotels/{hotelId}/kbtt`, `/hotels/{hotelId}/kbtt`
- **Symptom:** File Excel xuất khai báo tạm trú bị cổng dịch vụ công BCA từ chối khi import do sai tên sheet, thiếu dòng mẫu, sai định dạng in hoa/in đậm, tên file chứa dấu tiếng Việt hoặc lẫn bản ghi thiếu trường bắt buộc.
- **Root Cause:** Template builder trong kbtt-excel-export.service chưa khớp 100% quy chuẩn tên sheet, dòng hướng dẫn mẫu, kiểu chữ in hoa/đậm của cổng BCA và không lọc bỏ bản ghi không hợp lệ trước khi xuất.
- **Preconditions:** Kiểm tra cấu hình link BCA hiện tại: nếu dự án đang dùng link BCA thật và kiểm thử thao tác trực tiếp trên màn hình/API KBTT của khách sạn đang kết nối BCA thật, BẮT BUỘC phải được người dùng cho phép trước khi thực thi (unit test offline kbtt-excel-export.spec.ts vẫn chạy an toàn); Có dữ liệu khách Việt Nam / nước ngoài hợp lệ kèm tối thiểu 1 bản ghi thiếu trường bắt buộc
- **Steps:** 1. Chạy xuất Excel khai báo tạm trú (qua API/UI hoặc chạy unit test kbtt-excel-export.spec.ts). 2. Kiểm tra tên file tải về, tên các worksheet, dòng mẫu, kiểu chữ in hoa/in đậm và danh sách dòng được xuất.
- **Expected Invariants:** Tên sheet, dòng mẫu và định dạng in hoa/in đậm khớp chính xác template cổng BCA; Tên file xuất ra không dấu tiếng Việt; Các bản ghi không hợp lệ bị loại bỏ an toàn khỏi file xuất thay vì làm hỏng import BCA
- **Affected Files:** `services/auth-service/src/modules/kbtt/application/kbtt-excel-export.service.ts`, `services/auth-service/src/modules/kbtt/domain/kbtt-excel-template.ts`
- **Unit Tests:** `services/auth-service/src/modules/kbtt/tests/kbtt-excel-export.spec.ts`

#### `REG-MOB-001` — Scanner JWT của Mobile Intake POST thành công lên API; quét QR & validate CCCD khớp mã thế kỷ/năm sinh; ghép trạm App + Web không phát trùng tiếng
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:f741a757,1286d750,c0e130a3,1890e29c` (2026-12-09, commit: `314868f5`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/api/v1/mobile-intake/push`
- **Symptom:** Ứng dụng mobile scanner gửi CCCD bằng scanner JWT bị 401 Unauthorized trên endpoint mobile-intake; CCCD hợp lệ bị báo lỗi sai mã thế kỷ/năm sinh; khi ghép trạm desktop App + nhiều tab Web có âm báo phát chồng lặp nhiều lần.
- **Root Cause:** JwtStrategy chặn session loại scanner client trên mobile-intake endpoints, cccd-validator đối chiếu sai mã giới tính/thế kỷ (0-9) với năm sinh, và audio-notifier không ủy quyền/chống trùng phát âm thanh khi trạm desktop đang kết nối.
- **Preconditions:** Có token phiên scanner hợp lệ, dữ liệu QR CCCD nhiều thế kỷ (19xx/20xx) và cấu hình trạm desktop + tab web
- **Steps:** 1. Gửi POST lên endpoint mobile-intake với JWT của scanner client và xác nhận được chấp nhận (không bị 401). 2. Kiểm tra validate số CCCD 12 số khớp mã thế kỷ/giới tính và 2 chữ số cuối năm sinh. 3. Khi trạm desktop App đang kết nối cùng tab Web, kích hoạt sự kiện thông báo và xác nhận không phát chồng lặp âm thanh.
- **Expected Invariants:** Scanner client JWT xác thực và POST thành công lên mobile-intake API; Validate CCCD khớp chính xác mã thế kỷ/giới tính với năm sinh; Âm báo thông báo được chống trùng giữa App trạm và các tab Web đang mở
- **Affected Files:** `services/auth-service/src/modules/identity/application/authentication.service.ts`, `services/auth-service/src/modules/identity/infrastructure/strategies/jwt.strategy.ts`, `services/auth-service/src/modules/mobile-intake/application/mobile-intake.service.ts`, `frontends/front-end-vietsage/src/features/local-biometric/utils/cccd-validator.ts`, `frontends/front-end-vietsage/src/features/request-realtime/audio-notifier.ts`
- **Unit Tests:** `services/auth-service/src/modules/identity/tests/authentication.service.spec.ts`, `services/auth-service/src/modules/mobile-intake/tests/mobile-intake.service.spec.ts`, `frontends/front-end-vietsage/src/features/local-biometric/utils/cccd-validator.test.ts`, `frontends/front-end-vietsage/src/features/hotel-ops/hotel-ops-notification-dedup.test.ts`

</details>

### Quản trị, Thiết lập & Vận hành nền tảng (`admin_ops` — 3)

| ID | Sev | Status | Reg# | Title | Roles | Automation | Last Verified |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| `REG-OPS-001` | **P0** | `active` | 1 | Nút Reset dữ liệu khách sạn đưa toàn bộ folio/hóa đơn/sổ doanh thu/lưu trú về 0 nhưng giữ nguyên 100% cấu hình phòng, loại phòng, kho, BCA & booking | `TENANT_OWNER`, `SUPER_ADMIN` | `unit` · 2 test(s) · browser | `pass` 2026-12-06 `ad219818` |
| `REG-OPS-002` | **P1** | `active` | 1 | Xuất mẫu & Import Excel Onboarding khách sạn dung thứ thiếu cột/ô optional, preview/insert sạch dòng hợp lệ & chỉ rõ ô lỗi | `SUPER_ADMIN` | `unit` · 1 test(s) · browser | `pass` 2026-12-10 `8b38a40d` |
| `REG-OPS-003` | **P2** | `active` | 1 | [OPEN TEST DEBT] Unit test front-desk-room-detail-panel.test.ts có 1 assertion regex cũ trên rooms/route.ts bị fail do thêm trường roomTypeId | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `unit` · 1 test(s) · headless | `pass` 2026-12-10 `ffdc0d23` |

<details><summary>Chi tiết kịch bản & Invariants (3 cases)</summary>

#### `REG-OPS-001` — Nút Reset dữ liệu khách sạn đưa toàn bộ folio/hóa đơn/sổ doanh thu/lưu trú về 0 nhưng giữ nguyên 100% cấu hình phòng, loại phòng, kho, BCA & booking
- **Severity / Status:** `P0` / `active` | **Origin:** `conversation:6716ef37` (2026-12-06, commit: `ad219818`) | **Safe in Prod:** `false`
- **Routes:** `/owner/hotels/{hotelId}`
- **Symptom:** Sau khi bấm Reset dữ liệu khách sạn thử nghiệm, vẫn sót số dư/dòng sổ doanh thu/công nợ/chuyển nợ cũ chưa về 0, hoặc ngược lại làm mất cấu hình phòng, loại phòng, kho hàng, kết nối BCA hay mapping kênh.
- **Root Cause:** Transaction reset trong hotel-core.repository chưa bao phủ hết các bảng sổ vận hành mới (debt carryover, revenue notes, ledger) trong khi cần bảo vệ tuyệt đối nhóm bảng cấu hình và mapping.
- **Preconditions:** CHỈ chạy trên khách sạn thử nghiệm/sandbox (KHÔNG chạy trên dữ liệu thật prod); Khách sạn thử có sẵn cấu hình phòng, loại phòng, danh mục kho, cấu hình BCA, mapping booking và dữ liệu vận hành (folio, hóa đơn, sổ doanh thu, lưu trú)
- **Steps:** 1. Ghi lại số lượng phòng, loại phòng, danh mục kho, cấu hình BCA và mapping kênh trước khi reset. 2. Thực hiện thao tác Reset dữ liệu khách sạn (hoặc chạy unit test hotel-reset-safety.spec.ts). 3. Đối chiếu toàn bộ sổ vận hành về 0 và toàn bộ cấu hình còn nguyên 100%.
- **Expected Invariants:** Toàn bộ folio, hóa đơn, thanh toán, lưu trú, đặt phòng và sổ doanh thu được đưa về 0 sạch sẽ; 100% cấu hình phòng, loại phòng, kho hàng, cấu hình BCA và mapping booking được bảo toàn nguyên vẹn
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/owner/(hotel)/hotels/[hotelId]/owner-hotel-detail-client.tsx`, `services/auth-service/src/modules/property/infrastructure/repositories/hotel-core.repository.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/hotel-reset-safety.spec.ts`, `frontends/front-end-vietsage/scripts/owner-operational-reset-contract.test.mjs`

#### `REG-OPS-002` — Xuất mẫu & Import Excel Onboarding khách sạn dung thứ thiếu cột/ô optional, preview/insert sạch dòng hợp lệ & chỉ rõ ô lỗi
- **Severity / Status:** `P1` / `active` | **Origin:** `conversation:8edfa0ef` (2026-12-10, commit: `8b38a40d`) | **Safe in Prod:** `false`
- **Routes:** `/admin/hotels`
- **Symptom:** Import Excel onboarding khách sạn mới bị fail cả file khi thiếu các cột/ô không bắt buộc hoặc không chỉ rõ vị trí dòng/cột bị lỗi ở bước preview.
- **Root Cause:** Parser Excel onboarding và modal preview cần dung thứ các cột optional bị bỏ trống, tách riêng lỗi từng ô (sheet/row/column) và chỉ commit khi các dòng hợp lệ sạch.
- **Preconditions:** Đăng nhập tài khoản SUPER_ADMIN tại /admin/hotels
- **Steps:** 1. Bấm tải file Excel mẫu Onboarding khách sạn. 2. Tạo file thử thiếu 1 vài cột/ô optional và cố ý đặt 1 ô sai dữ liệu rồi tải lên bước Preview. 3. Xác nhận bước Preview báo chính xác tọa độ ô lỗi, đồng thời chấp nhận các dòng hợp lệ thiếu cột optional. 4. Sửa ô lỗi, chạy Preview lại rồi bấm Commit và xác nhận tạo sạch dữ liệu khách sạn.
- **Expected Invariants:** Thiếu cột hoặc ô optional không làm fail preview/import; Bước Preview chỉ rõ từng ô lỗi cụ thể (sheet/dòng/cột) và không chèn dữ liệu rác; Commit trên file hợp lệ chèn đầy đủ thông tin khách sạn/loại phòng/phòng sạch sẽ
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/admin/hotels/hotels-admin-client.tsx`, `frontends/front-end-vietsage/src/features/admin/components/hotel-onboarding-excel-modal.tsx`, `services/auth-service/src/modules/property/application/hotel-onboarding-excel.service.ts`, `services/auth-service/src/modules/property/domain/schemas/hotel-onboarding-excel.schema.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/hotel-onboarding-excel.service.spec.ts`

#### `REG-OPS-003` — [OPEN TEST DEBT] Unit test front-desk-room-detail-panel.test.ts có 1 assertion regex cũ trên rooms/route.ts bị fail do thêm trường roomTypeId
- **Severity / Status:** `P2` / `active` | **Origin:** `conversation:ac50a88b` (2026-12-10, commit: `null`) | **Safe in Prod:** `true`
- **Routes:** `/api/hotel-ops/hotels/{hotelId}/rooms`
- **Symptom:** Chạy unit test front-desk-room-detail-panel.test.ts bị fail sẵn 1 assertion do regex cũ kiểm tra nội dung rooms/route.ts không còn khớp sau khi thêm trường roomTypeId.
- **Root Cause:** File test front-desk-room-detail-panel.test.ts kiểm tra cứng bằng regex chuỗi mã nguồn của rooms/route.ts và chưa được cập nhật đồng bộ khi bổ sung trường roomTypeId vào payload phòng.
- **Preconditions:** Môi trường chạy Node unit test frontend sẵn sàng
- **Steps:** 1. Chạy test đơn lẻ cho frontends/front-end-vietsage/src/features/hotel-ops/front-desk-room-detail-panel.test.ts. 2. Kiểm tra assertion đối chiếu rooms/route.ts và roomTypeId.
- **Expected Invariants:** Toàn bộ các test case trong front-desk-room-detail-panel.test.ts đều pass xanh, không còn lỗi assertion regex cũ với roomTypeId
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/front-desk-room-detail-panel.test.ts`, `frontends/front-end-vietsage/src/app/api/hotel-ops/hotels/[hotelId]/rooms/route.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-ops/front-desk-room-detail-panel.test.ts`
- **Last Verification Note:** Unit test front-desk-room-detail-panel.test.ts 11/11 passed

</details>

### Phiên đăng nhập, Điều hướng & Baseline Visual/Pricing (`auth_visual` — 7)

| ID | Sev | Status | Reg# | Title | Roles | Automation | Last Verified |
| --- | --- | --- | ---: | --- | --- | --- | --- |
| `REG-VIS-001` | **P0** | `active` | 1 | Phiên hợp lệ mở dashboard chủ khách sạn, nút Đăng xuất hiển thị, HTTP 200 | `TENANT_OWNER` | `e2e` · 2 test(s) · browser · vis:`AUTH_VALID` | `pass` 2026-10-31 |
| `REG-VIS-002` | **P0** | `active` | 1 | Cookie hết hạn redirect đúng 1 lần về /dangnhap, đăng nhập lại khôi phục phiên với cookie Secure/HttpOnly | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `e2e` · 4 test(s) · browser · vis:`AUTH_COOKIE_EXPIRED` | `pass` 2026-10-31 |
| `REG-VIS-003` | **P1** | `active` | 1 | Tìm theo mã đoàn trên timeline hiển thị đúng các phòng thuộc đoàn | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `e2e` · 1 test(s) · browser · vis:`FILTER_GROUP` | `pass` 2026-10-31 |
| `REG-VIS-004` | **P1** | `active` | 1 | Tìm mã booking ngoài kỳ timeline tự căn ngày và xóa lọc khôi phục danh sách phòng | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `e2e` · 1 test(s) · browser · vis:`FILTER_BOOKING_RANGE` | `pass` 2026-10-31 |
| `REG-VIS-005` | **P0** | `active` | 1 | Đọc lại booking giá 0 giữ nguyên đơn giá và tổng bằng 0, không fallback sang giá gốc hiện tại | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `e2e` · 2 test(s) · browser · vis:`PRICE_ZERO` | `pass` 2026-10-31 |
| `REG-VIS-006` | **P0** | `active` | 1 | Đổi giá gốc loại phòng không làm thay đổi giá đã chốt (nightlyRateSnapshot) của booking cũ | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `e2e` · 2 test(s) · browser · vis:`PRICE_BASE_CHANGE` | `pass` 2026-10-31 |
| `REG-VIS-007` | **P0** | `active` | 1 | Chỉ sửa tên khách không làm thay đổi giờ nhận/trả, lịch giá từng đêm, tổng tiền hay sinh thêm khoản cọc | `TENANT_OWNER`, `HOTEL_FRONTDESK` | `e2e` · 2 test(s) · browser · vis:`PRICE_NAME_ONLY` | `pass` 2026-10-31 |

<details><summary>Chi tiết kịch bản & Invariants (7 cases)</summary>

#### `REG-VIS-001` — Phiên hợp lệ mở dashboard chủ khách sạn, nút Đăng xuất hiển thị, HTTP 200
- **Severity / Status:** `P0` / `active` | **Origin:** `visual-tests:AUTH_VALID` (2026-10-31, commit: `null`) | **Safe in Prod:** `true`
- **Routes:** `/owner/dashboard`
- **Symptom:** Phiên đăng nhập Owner hợp lệ bị lỗi 500/redirect vòng lặp hoặc không hiển thị heading dashboard và nút Đăng xuất khi tải lại /owner/dashboard.
- **Root Cause:** Middleware/proxy xác thực phiên hoặc trang server component /owner/dashboard trả lỗi hoặc mất ngữ cảnh session khi reload.
- **Preconditions:** Phiên đăng nhập hợp lệ của tài khoản TENANT_OWNER
- **Steps:** 1. Mở /owner/dashboard với phiên đã đăng nhập và tải lại trang (F5). 2. Kiểm tra mã HTTP document, heading dashboard chủ khách sạn và nút Đăng xuất.
- **Expected Invariants:** Document /owner/dashboard trả HTTP 200 (document_200); Heading dashboard chủ khách sạn hiển thị đầy đủ (owner_dashboard); Nút Đăng xuất hiển thị sẵn sàng tương tác (logout_visible)
- **Affected Files:** `frontends/front-end-vietsage/src/app/(vietsage)/owner/(global)/dashboard/page.tsx`, `frontends/front-end-vietsage/src/proxy.ts`, `frontends/front-end-vietsage/src/libs/auth.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/proxy.test.mjs`, `frontends/front-end-vietsage/src/features/auth/utils/auth-role.test.ts`

#### `REG-VIS-002` — Cookie hết hạn redirect đúng 1 lần về /dangnhap, đăng nhập lại khôi phục phiên với cookie Secure/HttpOnly
- **Severity / Status:** `P0` / `active` | **Origin:** `visual-tests:AUTH_COOKIE_EXPIRED` (2026-10-31, commit: `null`) | **Safe in Prod:** `true`
- **Routes:** `/owner/dashboard`, `/dangnhap`
- **Symptom:** Khi session cookie hết hạn, trang bị redirect nhiều vòng lặp (307 loop), không về được form /dangnhap, hoặc đăng nhập lại tạo cookie thiếu cờ bảo mật Secure/HttpOnly.
- **Root Cause:** Xử lý refresh/hết hạn cookie ở proxy.ts và auth-cookie-policy.ts không dọn phiên hết hạn dứt điểm trước khi redirect 307 một lần về /dangnhap.
- **Preconditions:** Có tài khoản thử hợp lệ và khả năng đặt expiry cookie phiên về quá khứ trong trình duyệt thử
- **Steps:** 1. Đặt expiry của session cookie hiện hữu về quá khứ rồi mở /owner/dashboard. 2. Xác nhận trình duyệt thực hiện đúng 1 lần redirect 307 về /dangnhap trả HTTP 200 kèm form đăng nhập. 3. Đăng nhập lại bằng tài khoản thử và kiểm tra quay về dashboard cùng thuộc tính Secure/HttpOnly của cookie mới.
- **Expected Invariants:** Cookie hết hạn biến mất và chỉ redirect đúng 1 lần 307 từ dashboard về /dangnhap (HTTP 200); Form đăng nhập hiển thị sạch và đăng nhập lại khôi phục thành công dashboard; Cookie phiên mới thiết lập đủ thuộc tính Secure và HttpOnly
- **Affected Files:** `frontends/front-end-vietsage/src/proxy.ts`, `frontends/front-end-vietsage/src/libs/auth-cookie-policy.ts`, `frontends/front-end-vietsage/src/libs/auth-session-refresh.ts`, `frontends/front-end-vietsage/src/libs/server-session-tokens.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/libs/auth-cookie-policy.test.ts`, `frontends/front-end-vietsage/src/libs/auth-session-refresh.test.mjs`, `frontends/front-end-vietsage/src/libs/auth-refresh-idempotency.test.ts`, `frontends/front-end-vietsage/src/proxy.test.mjs`

#### `REG-VIS-003` — Tìm theo mã đoàn trên timeline hiển thị đúng các phòng thuộc đoàn
- **Severity / Status:** `P1` / `active` | **Origin:** `visual-tests:FILTER_GROUP` (2026-10-31, commit: `null`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`
- **Symptom:** Nhập mã đoàn (ví dụ #VSH_GROUP_0015) vào ô tìm kiếm trên Timeline trả về danh sách rỗng hoặc thiếu phòng thuộc đoàn.
- **Root Cause:** Hàm lọc tape-chart-filter-helpers chưa khớp chuẩn mã đoàn (có hoặc không có dấu #) trên toàn bộ các phòng thành viên của đoàn.
- **Preconditions:** Có 1 đoàn đặt nhiều phòng (ví dụ #VSH_GROUP_0015 tại phòng 1003, 1004) trong kỳ timeline
- **Steps:** 1. Mở sub-tab Timeline trên /hotels/{hotelId}/rooms tại kỳ chứa đoàn. 2. Nhập chính xác mã đoàn vào ô tìm kiếm mã đặt/đoàn. 3. Kiểm tra danh sách phòng hiển thị trên timeline.
- **Expected Invariants:** Ô tìm kiếm giữ nguyên mã đoàn đã nhập (query_exact); Hiển thị đầy đủ đúng các phòng thuộc đoàn đó và không hiện thông báo không tìm thấy phòng (no_empty_result)
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/components/tape-chart/tape-chart-view.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/utils/tape-chart-filter-helpers.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-ops/utils/tape-chart-filter-helpers.test.ts`

#### `REG-VIS-004` — Tìm mã booking ngoài kỳ timeline tự căn ngày và xóa lọc khôi phục danh sách phòng
- **Severity / Status:** `P1` / `active` | **Origin:** `visual-tests:FILTER_BOOKING_RANGE` (2026-10-31, commit: `null`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`
- **Symptom:** Tìm kiếm mã booking nằm ngoài khung ngày đang mở trên Timeline trả kết quả rỗng (không tự nhảy ngày tới kỳ booking), hoặc sau khi xóa lọc không khôi phục đầy đủ danh sách phòng.
- **Root Cause:** TapeChartView chỉ lọc trên mảng phòng/booking thuộc cửa sổ ngày hiện tại mà không tự căn lại khung ngày về booking tìm thấy, và thao tác xóa lọc không reset state lọc phòng đầy đủ.
- **Preconditions:** Có 1 booking thử nằm ngoài khoảng ngày mặc định đang xem trên Timeline
- **Steps:** 1. Mở Timeline, ghi lại khoảng ngày và tổng số phòng ban đầu. 2. Nhập mã booking nằm ngoài kỳ đang xem vào ô tìm kiếm. 3. Xác nhận Timeline tự căn khung ngày chứa booking đó và hiển thị đúng phòng. 4. Bấm Xóa lọc và xác nhận danh sách phòng được khôi phục đầy đủ như ban đầu.
- **Expected Invariants:** Tìm đúng booking nằm ngoài kỳ hiện tại (booking_found) và tự căn khung ngày timeline chứa ngày booking (date_aligned); Xóa lọc khôi phục đầy đủ số phòng ban đầu (clear_restores_rooms)
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/components/tape-chart/tape-chart-view.tsx`, `frontends/front-end-vietsage/src/features/hotel-ops/utils/tape-chart-filter-helpers.ts`
- **Unit Tests:** `frontends/front-end-vietsage/src/features/hotel-ops/utils/tape-chart-filter-helpers.test.ts`

#### `REG-VIS-005` — Đọc lại booking giá 0 giữ nguyên đơn giá và tổng bằng 0, không fallback sang giá gốc hiện tại
- **Severity / Status:** `P0` / `active` | **Origin:** `visual-tests:PRICE_ZERO` (2026-10-31, commit: `null`) | **Safe in Prod:** `true`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/front-desk`
- **Symptom:** Khi mở lại booking miễn phí / thỏa thuận giá 0 đ (trong khi giá gốc loại phòng > 0), form chỉnh sửa hoặc backend tự fallback thay 0 đ thành giá gốc hiện tại của phòng.
- **Root Cause:** Biểu thức kiểm tra truthy (`rate || basePrice`) coi giá trị số `0` là falsy và ghi đè bằng giá gốc hiện tại của phòng/loại phòng.
- **Preconditions:** Có booking thử chốt đơn giá = 0 trên loại phòng có giá gốc > 0 (ví dụ 1.300.000 đ)
- **Steps:** 1. Mở form chi tiết/chỉnh sửa của booking thử có giá chốt = 0. 2. Đọc giá trị ô Đơn giá, Tổng tiền phòng và Giá gốc tham chiếu trên form. 3. Đóng bằng Hủy bỏ (không ghi đè).
- **Expected Invariants:** Đơn giá đã chốt hiển thị đúng 0 (rate_zero); Tổng tiền phòng bằng 0 (total_zero); Form không fallback sang giá gốc hiện tại của loại phòng (no_current_price_fallback)
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/components/edit-reservation-modal.tsx`, `services/auth-service/src/modules/property/application/reservations.service.ts`, `services/auth-service/src/modules/property/infrastructure/repositories/reservations.repository.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/reservation-pricing-regression.spec.ts`, `frontends/front-end-vietsage/src/features/hotel-ops/reservation-timezone-pricing.test.ts`

#### `REG-VIS-006` — Đổi giá gốc loại phòng không làm thay đổi giá đã chốt (nightlyRateSnapshot) của booking cũ
- **Severity / Status:** `P0` / `active` | **Origin:** `visual-tests:PRICE_BASE_CHANGE` (2026-10-31, commit: `null`) | **Safe in Prod:** `false`
- **Routes:** `/owner/hotels/{hotelId}/room-management`, `/hotels/{hotelId}/rooms`
- **Symptom:** Chủ khách sạn cập nhật giá gốc của loại phòng cho mùa mới khiến các booking/stay đã chốt trước đó bị đổi tiền phòng theo giá mới.
- **Root Cause:** Luồng đọc giá booking hoặc quyết toán đọc trực tiếp RoomType.basePrice hiện hành thay vì ưu tiên nightlyRateSnapshot đã lưu cố định khi tạo booking/stay.
- **Preconditions:** Có loại phòng thử riêng và 1 booking cũ đã chốt giá trên loại phòng đó
- **Steps:** 1. Ghi lại nightlyRateSnapshot của booking cũ và giá gốc ban đầu của loại phòng thử. 2. Đổi giá gốc loại phòng thử sang mức mới và lưu. 3. Đọc lại booking cũ và đối chiếu giá đã chốt vẫn giữ nguyên. 4. Khôi phục lại giá gốc ban đầu của loại phòng thử.
- **Expected Invariants:** Giá gốc mới của loại phòng được lưu và đọc lại chính xác (base_changed); Booking cũ giữ nguyên 100% nightlyRateSnapshot trước đó (old_snapshot_retained); Khôi phục giá gốc hoàn tất sạch (base_restored)
- **Affected Files:** `services/auth-service/src/modules/property/infrastructure/repositories/reservations.repository.ts`, `services/auth-service/src/modules/billing/application/billing.service.ts`, `frontends/front-end-vietsage/src/app/(vietsage)/owner/(hotel)/hotels/[hotelId]/room-management/owner-rooms-client.tsx`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/reservation-pricing-regression.spec.ts`, `services/auth-service/src/modules/property/tests/room-type-price.spec.ts`

#### `REG-VIS-007` — Chỉ sửa tên khách không làm thay đổi giờ nhận/trả, lịch giá từng đêm, tổng tiền hay sinh thêm khoản cọc
- **Severity / Status:** `P0` / `active` | **Origin:** `visual-tests:PRICE_NAME_ONLY` (2026-10-31, commit: `null`) | **Safe in Prod:** `false`
- **Routes:** `/hotels/{hotelId}/rooms`, `/hotels/{hotelId}/front-desk`
- **Symptom:** Lễ tân chỉ sửa chính tả tên khách trên booking rồi bấm Lưu nhưng hệ thống lại tính lại giá theo bảng giá mới, xê dịch giờ nhận/trả do lệch múi giờ hoặc sinh thêm một giao dịch cọc trùng.
- **Root Cause:** Form EditReservationModal gửi lại toàn bộ trường ngày giờ/giá/cọc thay vì giữ nguyên hoặc gửi patch sạch, khiến backend tái tạo lịch giá từng đêm hoặc ghi thêm khoản cọc mới.
- **Preconditions:** Có 1 booking thử đã có giờ nhận/trả, lịch giá từng đêm, tổng tiền và khoản cọc rõ ràng
- **Steps:** 1. Ghi lại tên khách, giờ nhận/trả, lịch giá từng đêm, tổng tiền và danh sách giao dịch cọc của booking thử. 2. Mở form chỉnh sửa booking, chỉ thay đổi tên khách rồi bấm Lưu. 3. Đọc lại dữ liệu booking từ backend và so sánh từng trường.
- **Expected Invariants:** Tên khách mới được lưu chính xác (name_saved); Giờ nhận/trả giữ nguyên tuyệt đối (time_retained); Lịch giá từng đêm và tổng tiền phòng giữ nguyên 100% (nightly_rates_retained, total_retained); Không phát sinh thêm bất kỳ giao dịch cọc mới nào (no_new_deposit)
- **Affected Files:** `frontends/front-end-vietsage/src/features/hotel-ops/components/edit-reservation-modal.tsx`, `services/auth-service/src/modules/property/application/reservations.service.ts`, `services/auth-service/src/modules/property/infrastructure/repositories/reservations.repository.ts`
- **Unit Tests:** `services/auth-service/src/modules/property/tests/reservation-pricing-regression.spec.ts`, `services/auth-service/src/modules/property/tests/reservations.service.spec.ts`

</details>
