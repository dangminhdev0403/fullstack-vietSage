# Tóm tắt thay đổi cần rà soát

## Phạm vi

- Cập nhật đồng bộ thực đơn bữa sáng từ Google Sheets.
- Điều chỉnh màu giao diện công tắc tự động gửi BCA.
- Hoàn thiện luồng ăn sáng QR, xử lý tại lễ tân, trả phòng và cột Ăn sáng trong Sổ doanh thu. Xem mục 3 để bàn giao máy chính.

## Thay đổi đã thực hiện

### 1. Đồng bộ Google Sheets dùng đúng tab 3

File: `services/auth-service/src/modules/breakfast/application/breakfast-google-sheets.service.ts`

- Ưu tiên tab có tên chính xác `Danh sách món ăn`.
- Nếu tab bị đổi tên, dùng tab thứ 3 thay vì mặc định rơi về tab đầu tiên.
- Giữ fallback tìm theo tên liên quan trong trường hợp spreadsheet có ít hơn 3 tab.

File: `frontends/front-end-vietsage/src/features/breakfast/components/breakfast-google-sheets-modal.tsx`

- Cập nhật nhãn giao diện để ghi rõ dữ liệu lấy từ tab 3 `Danh sách món ăn`.

### 2. Đổi màu chữ sang đỏ cà chua

File: `frontends/front-end-vietsage/src/features/kbtt/components/kbtt-auto-submit-switch.tsx`

- Đổi màu đỏ đậm `#9F1239` sang đỏ cà chua `#E4573D`.
- Áp dụng cho chữ, viền hover và vòng focus của công tắc.

## Việc cần rà soát sau khi pull

- Kiểm tra preview/commit đồng bộ thực đơn đọc đúng tab 3.
- Kiểm tra trường hợp tab có tên `Danh sách món ăn` và trường hợp tab bị đổi tên.
- Kiểm tra màu công tắc trên giao diện desktop/mobile.
- Chạy lint, type-check và test liên quan khi môi trường đã đầy đủ.

## Trạng thái kiểm thử trước đó của mục 1 và 2

Chưa chạy test tự động trong môi trường hiện tại vì thiếu công cụ chạy dự án (`pnpm`/`git`).

## 3. Bàn giao tính năng ăn sáng QR cho máy chính · 31/12/2026

**Trạng thái** — Đã sửa mã và kiểm thử cục bộ trên nhánh `codex/breakfast-frontdesk-revenue`, nền `c50a9701`. Chưa commit, push, áp dụng migration vào cơ sở dữ liệu hoặc deploy. Giữ nguyên các thay đổi đã có ở Google Sheets, BCA, đăng xuất và quyền quản trị.

### Luồng đã triển khai

| Màn hình | Thay đổi cần review |
|---|---|
| Khách quét QR → Dịch vụ → Ăn sáng | Chọn ngày, ca, hình thức, món và ghi chú. Xem số suất bao gồm và tiền phụ thu, chọn lại món đã dùng, xem phiếu đã gửi và lý do từ chối hoặc thất bại. Có nội dung cho 6 ngôn ngữ. |
| Lễ tân → Đơn ăn sáng | Chỉ 5 trạng thái hiển thị. Có đặt hộ, duyệt và hoàn tất hàng loạt, xác nhận phụ thu, lọc ca, cảnh báo đơn khách sửa hoặc đã chốt còn chờ duyệt, in tổng hợp món theo ca. Không thêm role Bếp. |
| Cài đặt | Mặc định chốt 21:00 hôm trước và chuẩn bị 30 phút. Khóa tại mốc sớm hơn giữa giờ chốt chung và giờ bắt đầu ca trừ thời gian chuẩn bị. Kiểm tra cả ca cũ lẫn ca mới theo giờ khách sạn. Gia hạn giờ chốt không mở lại đơn đã khóa. Lễ tân sửa ngoài giờ cần lý do. |
| Đổi phòng và trả phòng | Chuyển đơn còn mở sang phòng mới. Đơn đến hạn phải được xử lý trước khi chốt hóa đơn. Có liên kết mở đúng ngày và phòng, sau đó tải lại bảng kê. Đơn tương lai được rút khi trả sớm. |
| Sổ doanh thu và Excel | Cột **Ăn sáng** cố định, chỉ đọc, bấm số tiền để xem chi tiết. Lọc, tổng ngày, tổng kỳ và xuất Excel cùng nguồn. Loại khoản tự động khỏi sửa ô Dịch vụ khác. Nhập lại Excel sẽ cảnh báo và bỏ qua **cả dòng** có tiền ăn sáng khác 0, kể cả khoản âm. Kiểm tra các dòng hỗn hợp trước khi nhập. |

- **Chờ xác nhận → Đã duyệt hoặc Từ chối → với đơn đã duyệt, chọn Hoàn tất hoặc Thất bại.** Phải có lý do khi từ chối hoặc thất bại. Khách rút đơn đang chờ trước hạn. Khách sửa đơn đã duyệt trước hạn thì lễ tân phải duyệt lại. Lưu thay đổi không tự duyệt đơn đang chờ. Đặt hộ mới được duyệt ngay.
- Giữ enum cũ trong DB để tương thích. Đơn `PREPARING` cũ hiển thị là Đã duyệt, khách không được sửa. `CANCELLED` có `withdrawnAt` là rút đơn và được ẩn khỏi hàng xử lý. Đơn hủy cũ chưa có dấu rút sẽ hiển thị ở nhóm từ chối. `NO_SHOW` dùng cho Thất bại.
- Chỉ ghi phụ thu dương vào hóa đơn lưu trú đang mở khi Hoàn tất, cùng giao dịch với cập nhật đơn. Ghi tiền thất bại thì trạng thái vẫn là Đã duyệt. Sổ nhận nguồn `BREAKFAST_ORDER` theo thời điểm ghi và trừ theo thời điểm đảo. Không cộng lại vào tiền thực thu. Đơn đã phục vụ vẫn giữ lịch sử khi khoản tiền bị đảo.
- Kiểm tra phiên bản đơn và phụ thu dự kiến khi lưu. Nếu giá, quyền lợi hoặc đơn đã thay đổi thì tải lại để xác nhận. Ghi thay đổi vào `AuditLog`. Lịch lễ tân cập nhật định kỳ 15 giây, phiếu khách đang chờ xử lý 20 giây, kiểm tra lại khi quay lại tab. Giờ khóa trên máy chủ có hiệu lực ngay.

### Chính sách cần máy chính đối chiếu

- Mặc định **tắt** việc tự bao gồm một suất mỗi khách mỗi sáng cho mọi phòng. Chỉ bật nếu toàn bộ phòng áp dụng. Hạn mức 0 nghĩa là bao gồm toàn bộ giá một món chính hoặc combo. Hạn mức dương chỉ giảm tối đa số tiền cấu hình cho mỗi suất, ưu tiên món giá cao. Đồ uống và món thêm vẫn tính riêng.
- Suất mua cùng booking sử dụng dòng `EXTRA` có `codeSnapshot` là `BREAKFAST` hoặc `BREAKFAST_CHILD`, đánh dấu khi chuyển vào hóa đơn lúc nhận phòng. Có ngày thì chỉ dùng đúng ngày, thiếu ngày thì chỉ dùng sáng đầu tiên. Hai mã dùng cùng quy tắc đối trừ. Không suy ra quyền lợi từ tên món. Cần kiểm tra mã đang sử dụng tại khách sạn và đối soát các booking đã nhận phòng trước bản này. Chưa chạy cập nhật dữ liệu lịch sử.
- Một đơn cho mỗi lượt lưu trú và ngày. Khách chỉ thấy ca bắt đầu trước giờ trả dự kiến. Quyền lợi và phụ thu áp dụng bằng VND.

### Tệp và thứ tự triển khai sau review

1. Chuyển đủ tệp trên nhánh, kể cả tệp mới chưa được Git theo dõi. Chú ý [SQL migration](../services/auth-service/prisma/migrations/20261230171000_breakfast_frontdesk/migration.sql), [tích hợp lưu trú](../services/auth-service/src/modules/breakfast/breakfast-stay-public.ts), [test giao dịch](../services/auth-service/src/modules/breakfast/tests/breakfast.repository.spec.ts), [tính phụ thu](../frontends/front-end-vietsage/src/features/breakfast/utils/breakfast-quote.ts) và [test phụ thu](../frontends/front-end-vietsage/src/features/breakfast/utils/breakfast-quote.test.ts).
2. Review [thay đổi API](../shared/api-contract/docs/CONTRACT_CHANGES.md) và các module `breakfast`, `property`, `billing`, `hotel-reports`, `hotel-ops`, GuestOS và BFF. Đã sinh lại OpenAPI và kiểu frontend bằng script dự án. Bản sinh có cả chênh lệch tồn tại trước đó, gồm đường dẫn Channex và kiểu cũ của chi phí. Không thay đổi logic Channex hoặc chi phí.
3. Trên môi trường thử nghiệm đã được phép, kiểm tra migration bổ sung cột, sinh Prisma Client, triển khai đồng bộ API, BFF và frontend. Các yêu cầu ghi cần phiên bản đơn và tiền dự kiến nên tải lại các tab cũ. Khi cần quay lui, đồng bộ phiên bản ứng dụng và giữ các cột bổ sung để bảo toàn dữ liệu.
4. Trước production, kiểm tra trên hai thiết bị cùng một phòng. Thử trước, đúng và sau giờ khóa, đổi ca, xác nhận đồng thời, rút đơn, duyệt lại, giao dịch lỗi và hoàn tất lặp. Thử mua 2 suất và gọi 3 suất, đổi phòng, trả sớm, đảo tiền ngày sau, chỉnh Dịch vụ khác và xuất nhập Excel. Đối chiếu tổng sổ với hóa đơn phòng và khoản thực thu.

### Kết quả kiểm tra cục bộ riêng cho mục 3

- Đạt **276/276** kiểm thử backend trong 9 bộ Jest về ăn sáng, đặt phòng, đổi phòng, checkout, sổ và Excel. Đã cố định ngày trả thực tế của dữ liệu mẫu đổi phòng để tránh lệ thuộc ngày chạy test. Giữ nguyên công thức tính tiền phòng.
- Đạt **21/21** kiểm thử Node frontend về tính phụ thu và xuất sổ. Tổng cộng **297** ca không tính trùng các lần chạy lại.
- Đạt kiểm tra kiểu TypeScript hai phía, ESLint frontend trong phạm vi sửa và backend module ăn sáng, kiểm tra UI tĩnh, kiểm tra 452 đường dẫn OpenAPI, `prisma validate`, `prisma generate` và `git diff --check`. Prisma có cảnh báo sẵn có về quan hệ bắt buộc dùng `SetNull`.
- Chưa chạy trình duyệt liên thông, migration thực, kiểm thử cạnh tranh trên PostgreSQL hoặc quy trình deploy. Các test giao dịch dùng dữ liệu giả lập. Không đổi package hoặc lockfile.

## 4. Tối ưu mật độ Tape Chart · 31/12/2026

- Khi hiển thị từ 14 ngày trở lên, cột ngày của Tape Chart dùng bề rộng tối thiểu `72px` để giảm cuộn ngang. Các khoảng thời gian ngắn hơn vẫn giữ `100px`.
- Áp dụng đồng nhất cho hàng phòng, tiêu đề ngày và hàng tổng quan công suất.
- Bỏ số lượng phòng lặp lại cạnh tên nhóm để phần tiêu đề gọn hơn.
- Đã kiểm tra UI gate và lint frontend. Chưa chạy browser visual pass.
- Cập nhật nhãn tải phòng theo dạng `đã dùng/tổng phòng` để thống nhất với thông tin công suất hiển thị trong Tape Chart.

## 5. Cập nhật nhãn điều hướng · 31/12/2026

- Đổi nhãn mục `staff.billing` từ “Thu chi & Hóa đơn” thành “Thanh toán & Hóa đơn”.
- Cập nhật assertion tương ứng trong `workspace-registry.test.ts`.
- Lint và test tập trung cho owner sidebar đạt. Toàn bộ file test còn 2 assertion cũ không liên quan đến diff này.

## 6. Tải thêm danh sách hóa đơn · 31/12/2026

- Billing workspace chuyển danh sách folio sang infinite query, tải thêm khi cuộn gần cuối và tự tải tiếp khi viewport chưa đủ đầy.
- Bổ sung repository/resource `folio-list`, lọc theo từ khóa và trạng thái, trạng thái đang tải và nút thử lại khi tải trang tiếp theo lỗi.
- API BFF nhận `page`, `limit`, `q`, `exactStatus` cho danh sách folio, đồng thời giữ các luồng tra cứu theo phòng và đoàn.
- Bỏ phân trang nút Trước/Sau ở workspace, giữ URL lọc và chi tiết folio.
- Đã đạt lint, UI gate và diff check. Test routing hiện không tự đăng ký ca nào khi chạy trực tiếp bằng Node nên ghi nhận là `0 tests`, chưa xem là PASS.
