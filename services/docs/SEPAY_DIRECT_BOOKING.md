# VietSage Booking · Thu hộ tiền cọc qua SePay

## Cấu hình local

1. Dùng cơ sở dữ liệu local đã áp dụng migration cho giữ phòng và thu hộ. Từ thư mục gốc, chạy `pnpm prisma:generate`, `pnpm dev:api` và `pnpm dev:front` trong các terminal riêng. Khởi động lại backend sau khi thay cấu hình.
2. Trên [SePay Test mode](https://developer.sepay.vn/vi/sepay-api/v2/sandbox), tạo tài khoản nhận tiền mô phỏng. Bật cấu trúc mã thanh toán có tiền tố `VSB`, loại **Số và chữ**, hậu tố đúng 10 ký tự. Mã đặt phòng hiển thị dạng `VSB-YYMMDD-XXXX`; nội dung chuyển khoản và QR dùng cùng mã nhưng bỏ dấu gạch nối. SePay phải trả trường `code`. Không đoán mã từ lời nhắn.
3. Đặt các biến dưới đây trong `services/auth-service/.env`. Giữ bí mật ở backend. Dùng token Test mode để thử tại máy mà không mở cổng ra Internet. Để nhận thông báo ngay, thêm webhook có chữ ký. Nên bật cả hai khi vận hành.

```dotenv
NODE_ENV=development
SEPAY_ENV=sandbox
SEPAY_WEBHOOK_SECRET=
SEPAY_API_TOKEN=
```

4. Trong VietSage Admin, nhập đúng mã ngân hàng mà SePay trả ở trường `gateway`, số tài khoản Test mode và tên chủ tài khoản. Chọn tỷ lệ cọc 30% (mặc định), 50% hoặc 100% cùng thời hạn giữ phòng. Runtime không dùng tài khoản nhận mặc định. Chủ khách sạn chọn thanh toán tại quầy hoặc chuyển khoản cọc trên kênh đặt phòng trực tiếp. Tài khoản nhận và tỷ lệ cọc thuộc quyền VietSage Admin.
5. Nếu dùng webhook, tạo webhook Test mode với **Tiền vào**, đúng tài khoản nhận, **Dùng để xác thực thanh toán**, JSON và HMAC-SHA256. Để trống bộ lọc mã để nhận cả giao dịch cần đối soát. Chép bí mật vào `SEPAY_WEBHOOK_SECRET`. Dùng địa chỉ dev công khai hợp lệ hoặc SePay CLI để chuyển tiếp sự kiện Test mode. Không nhập `localhost` vào trường URL công khai trên SePay. Với CLI đã đăng nhập sandbox, chạy `sepay webhook listen --forward localhost:8080/webhooks/sepay` và kiểm tra webhook bao phủ đúng tài khoản.
6. Tạo đơn cọc trên trang Booking. Ở **Mô phỏng giao dịch**, chọn đúng tài khoản, số tiền **cọc** và nội dung chuyển khoản hiển thị. Chỉ dùng giao dịch mô phỏng. Không quét bằng ứng dụng ngân hàng thật khi đang dùng Sandbox.

## Kiểm tra luồng

- Trước khi thanh toán, kiểm tra yêu cầu giữ chỗ có thời hạn, chưa có phiếu xác nhận hoặc đơn chính thức tại khách sạn. Thanh toán tại quầy vẫn xác nhận trực tiếp.
- Thử sai số tiền, thiếu mã, sai tài khoản, khách hủy, hết hạn và giao dịch tiền ra. Kiểm tra không sinh đặt phòng, không ghi tăng tiền thu hộ và không báo thành công. Kiểm tra giao dịch không khớp tại mục đối soát.
- Với giao dịch đúng, kiểm tra khách thấy phiếu, khách sạn nhận đúng một đơn, số tiền còn phải thu trừ cọc và công nợ VietSage tăng đúng tiền cọc. Gửi lại cùng sự kiện, chạy đối soát API rồi kiểm tra không ghi nhận lần hai.
- VietSage Admin kiểm tra khoản phải trả theo khách sạn. Sau khi đã chuyển tiền cho khách sạn bằng kênh bên ngoài, ghi nhận tất toán với mã tham chiếu. Thao tác này chỉ cập nhật sổ theo dõi, không chuyển tiền qua ngân hàng. Đối chiếu giao dịch trước khi ghi nhận. Không dùng mã tham chiếu giả trên production.
- Chạy `pnpm --dir services/auth-service exec jest src/modules/billing/tests/sepay-ingestion.spec.ts --runInBand` để kiểm tra lớp giao tiếp bằng dữ liệu mô phỏng, không gọi SePay.

## Hợp đồng và giới hạn

- `POST /webhooks/sepay` xác minh [HMAC trên nội dung gốc](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc), chữ ký `X-SePay-Signature` và `X-SePay-Timestamp` lệch tối đa 300 giây. HTTP 401 khi thiếu hoặc sai xác thực, 400 với JSON sai cấu trúc. HTTP 200 trả trực tiếp `{"success":true}` khi giao dịch khớp hoặc gửi lại giao dịch đã khớp, `{"success":false}` khi cần kiểm tra. Lỗi ghi dữ liệu phải trả lỗi để SePay có thể gửi lại.
- API token chỉ dùng để đọc [giao dịch API v2](https://developer.sepay.vn/vi/sepay-api/v2/giao-dich/danh-sach). Backend kiểm tra mỗi phút trong thời gian còn giữ chỗ và hai phút ngay sau khi hết hạn, đọc lại từ lúc tạo đơn sớm nhất trong cửa sổ này, phân trang tăng dần và tôn trọng `Retry-After`. Không tự truy hồi toàn bộ lịch sử sau một đợt mất kết nối dài. Kiểm tra thủ công các giao dịch muộn, ngoài cửa sổ hoặc sau khi hủy. Gửi lại webhook từ lịch sử SePay nếu cần.
- ID webhook và UUID của API v2 có không gian khóa riêng theo môi trường và nguồn. Dùng số tiền nguyên VND, giờ ngân hàng theo `Asia/Ho_Chi_Minh`. Trường `referenceCode` phục vụ đối chiếu, không phải khóa duy nhất. Không ghi token, mã bí mật, tiêu đề xác thực hoặc nội dung chuyển khoản vào log.
- Backend tự chọn máy chủ SePay cố định theo môi trường. Không dùng URL từ người gọi. Không dùng chung dữ liệu, bí mật hay tài khoản mô phỏng và thật.

## Chuyển sang production

1. Áp dụng migration đã duyệt tại môi trường đích. Trong Live, liên kết đúng tài khoản VietSage thu hộ, tạo lại cấu trúc mã `VSB` và tạo token API riêng.
2. Cấu hình backend bằng `NODE_ENV=production`, `SEPAY_ENV=production`, token Live và bí mật HMAC mới. Thiết lập lại tài khoản nhận và chính sách thu hộ production trong VietSage Admin.
3. Rà soát webhook đang có. Cấu hình webhook Live cho URL HTTPS công khai của backend với đường dẫn `/webhooks/sepay` và thiết lập như bước 5 ở trên. Bật **Tự động gửi lại khi server trả lỗi** và **Bật cảnh báo khi webhook gặp lỗi liên tiếp**.
4. Sau khi được phép, thử một giao dịch thật nhỏ. Đối chiếu **Lịch sử gửi**, **Xác thực tự động**, phiếu khách, đơn PMS, số tiền còn lại và công nợ trước khi mở rộng. Theo dõi giao dịch không khớp và cảnh báo API 401/429 hằng ngày.
