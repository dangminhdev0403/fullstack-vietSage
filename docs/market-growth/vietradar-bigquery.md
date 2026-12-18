# Dữ liệu BigQuery cho VietRadar

Backend đọc hai bảng vật lý trong cùng dataset ở `US`, dự án `zippy-haiku-500812-m0`. Quy trình chuẩn bị dữ liệu chạy độc lập. VietRadar không tạo job, sửa bảng, truy cập website hoặc tra cứu khách sạn.

## Cấu hình backend

- `VIETRADAR_BQ_DATASET` là tên dataset, chỉ gồm chữ và số ASCII hoặc dấu gạch dưới.
- `VIETRADAR_BQ_CREDENTIALS_FILE` là đường dẫn tệp JSON của tài khoản dịch vụ được cấp riêng khi chạy. Giữ tệp ngoài Git. Backend dùng phạm vi OAuth `bigquery.readonly` với quyền đọc metadata và dữ liệu qua [tables.get](https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/tables/get) và [tabledata.list](https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/tabledata/list).

Bỏ cả hai biến để tắt bộ đọc. Chỉ đặt một biến sẽ gây lỗi cấu hình.

## Cách công bố một phiên bản

1. Chuẩn bị bảng bất biến `vietradar_rows_<job_id>` chỉ gồm các cơ sở mới theo Registry trong tháng phát hành. Giữ nguyên mã job, kể cả dấu gạch ngang.
2. Sau khi kiểm tra đủ sáu thị trường, thay nguyên tử nội dung bảng `vietradar_manifest` bằng đúng một dòng. Bốn cột bắt buộc gồm `ready BOOL`, `release STRING` dạng `YYYY-MM-DD.N`, `job_id STRING` của job chuẩn bị dữ liệu và `row_count INT64` là tổng số cơ sở. Dùng mã job riêng cho mỗi kết quả, chỉ gồm chữ và số ASCII, dấu gạch dưới hoặc gạch ngang. Đặt `ready = TRUE` khi dữ liệu hoàn chỉnh.
3. Nếu không có cơ sở mới, công bố bảng đúng cấu trúc với 0 dòng và `row_count = 0`. Khi chưa có kết quả, để manifest trống hoặc đặt `ready = FALSE`. Bộ đọc bỏ qua phiên bản đã xử lý.

## Các cột của bảng kết quả

| Cột | Kiểu và quy ước |
| --- | --- |
| `overture_id`, `hotel_name` | STRING bắt buộc. Mỗi mã Overture chỉ xuất hiện một lần. |
| `market` | STRING thuộc Sa Pa, Hà Nội, Đà Nẵng, Hội An, TP.HCM hoặc Phú Quốc. |
| `first_seen` | DATE từ Registry, cùng tháng và không sau ngày của phiên bản Overture. |
| `address`, `phone` | STRING hoặc NULL. Giữ số 0 đầu số điện thoại. |
| `website`, `room_count_source_url` | Đường dẫn HTTP hoặc HTTPS dạng STRING, có thể NULL. |
| `room_count` | INT64 từ 1 đến 2.147.483.647 hoặc NULL nếu BigQuery chưa có số phòng. |

Bộ đọc kiểm tra vị trí, tên bảng, các cột và số dòng qua mọi trang, mỗi trang tối đa 1.000 dòng. Dữ liệu sai hoặc thiếu làm hỏng toàn bộ lần đọc. Lỗi trả về chỉ nêu bước thất bại.

## Đưa dữ liệu đến đội kinh doanh

1. Triển khai migration `20261217001000_vietradar` trong đợt phát hành được duyệt. Gán vai trò `PLATFORM_SALES` cho tài khoản nền tảng được chọn. Không cấp quyền chủ khách sạn cho người bán hàng. Mở `/sales/radar` để tìm khách sạn, nhận phụ trách, thêm ghi chú và ngày hẹn. Lịch sử thay đổi nằm trong `VietRadarActivity`.
2. Đặt các biến backend trong [cấu hình bí mật của máy chủ](../SECRETS.md). Tệp JSON của tài khoản dịch vụ cần được gắn chỉ đọc vào container, với đường dẫn trong container. Khi bắt đầu, để cả hai biến `VIETRADAR_INGEST_ENABLED` và `VIETRADAR_ZALO_ENABLED` là `false`. Việc cấu hình trên laptop không tự cập nhật VPS.
3. Đặt `VIETRADAR_INGEST_ENABLED=true` để đọc bảng công bố vào phút thứ 5 mỗi giờ. Chỉ tiếp nhận từ bản tháng 12/2026, không nhận bản tương lai. Bản đầu tiên chạy khi chức năng gửi đang tắt được giữ ở `PREVIEW`, không tự phát lại khi bật gửi. Kiểm tra luồng thử bằng dữ liệu giả trong môi trường tách biệt trước khi công bố bản thật.
4. Xác minh đúng Bot và nhóm trước khi nhập `VIETRADAR_ZALO_TOKEN`, `VIETRADAR_ZALO_GROUP_ID` và `VIETRADAR_SALES_ORIGIN`. Origin là địa chỉ HTTPS chính thức của giao diện đã triển khai. Dùng `getMe` kiểm tra Bot và sự kiện `GROUP` chứa mã xác nhận từ nhóm đích để xác định `chat.id`. Không bật polling đồng thời với webhook, không dán token vào URL trên trình duyệt hoặc ghi vào log. Nếu token bị chia sẻ ngoài nơi lưu bí mật, cấp lại từ Zalo Bot Manager trước khi chạy thật.
5. Sau khi duyệt nhóm và nội dung, bật `VIETRADAR_ZALO_ENABLED=true` trước khi nhập phiên bản muốn thông báo. Máy chủ tạo một bản tin cho lô có ID mới, hẹn 08:30 giờ Việt Nam gần nhất sau khi nhập. Tác vụ gửi kiểm tra mỗi năm phút. Liên kết mở danh sách đã lọc theo `batchId`, yêu cầu đăng nhập và quyền đọc. Tin nhắn chỉ có số liệu tổng hợp và liên kết. Không gửi thông tin liên hệ hoặc ghi chú qua Zalo.

### Kiểm tra và dừng

- Đối chiếu `VietRadarBatch.release`, `jobId`, `sourceCount`, `newCount` và `deliveryState`. Không có manifest đủ điều kiện thì không có lô. Lô không có ID mới mang trạng thái `EMPTY`. ID cũ giữ nguyên người phụ trách và lịch sử kể cả khi đổi phiên bản.
- `SENT` nghĩa là Zalo trả mã tin nhắn. `REVIEW` cần đối chiếu trên nhóm vì kết quả gửi chưa rõ. `BLOCKED` yêu cầu kiểm tra cấu hình nhóm, quyền, hạn mức hoặc dữ liệu. Chỉ tự thử lại sau lỗi từ chối tạm thời được xác nhận, tối đa ba lần tính cả lần đầu.
- Tắt gửi và nạp lại cấu hình để tạm dừng. Các lô đã xếp hàng vẫn có thể được gửi sau khi bật lại, cần đối chiếu trước. Tắt cả hai biến để ngừng đọc và gửi. Việc này giữ nguyên các hồ sơ đã nhập.
- Ngày `first_seen` là lần đầu ID xuất hiện trong GERS. Số phòng thiếu vẫn là `NULL`. Bản mẫu 60 hồ sơ tháng 11 chỉ phục vụ kiểm tra, không được gán mốc ngày của tháng 12.
