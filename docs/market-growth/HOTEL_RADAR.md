# VietSage Hotel Radar

Hotel Radar hỗ trợ đội kinh doanh VietSage tìm và xác minh cơ sở lưu trú trước khai trương để ưu tiên mời demo PMS. Pilot giữ sáu thị trường của [brief gốc](https://chatgpt.com/share/6b1984c2-7360-83ec-a668-a1d4552b2a51) và thêm 18 địa bàn trên cả ba miền. Mỗi vùng là một vòng tròn bán kính 5 km quanh điểm trung tâm đã chọn. Phú Quốc lấy tâm ở Dương Đông, Cam Ranh ở Bãi Dài, Mũi Né ở Hàm Tiến và Vũng Tàu ở Bãi Sau. Hai vòng tròn có thể trùng phạm vi, nên đọc số theo từng vùng nếu chưa khử trùng. Giữ nguyên tâm và bán kính khi so sánh các kỳ. Báo cáo cần gọi rõ đây là số đếm trong phạm vi pilot.

## Phạm vi quét

| Phạm vi | Truy vấn | Kết quả |
| --- | --- | --- |
| Toàn Việt Nam | [Số đếm theo tỉnh và thành phố](hotel-radar-nationwide.sql) | Quét toàn bộ listing Việt Nam trong kỳ tháng 12/2026, không dùng bán kính. Trả một dòng cho mỗi tỉnh/thành có cơ sở khớp, theo tên hành chính trong dữ liệu Google. Các cơ sở thiếu tên tỉnh/thành vào nhóm `Chưa xác định`. BigQuery có thể bỏ nhóm không có bản ghi khớp. |
| Vùng trọng tâm | [Sa Pa, Hà Nội, Đà Nẵng, Hội An, TP.HCM và Phú Quốc](hotel-radar-vietnam.sql) | Mặc định sáu vòng tròn bán kính 5 km. Đà Nẵng và Hội An có hai dòng để so sánh. Phú Quốc lấy tâm ở Dương Đông. Đặt `priority_only = FALSE` để xem cả 24 điểm pilot. |
| Mẫu Hà Nội | [Một vùng Hà Nội](hotel-radar-hanoi.sql) | Dùng dataset `places_insights___vn___sample` sau khi Google cấp quyền, để kiểm tra luồng và độ phủ. |

Số đếm toàn quốc theo phạm vi của listing. Đọc số đếm các vòng tròn theo từng vùng vì vùng chồng lấn có thể đếm cùng một cơ sở. [Truy vấn trực tiếp](https://developers.google.com/maps/documentation/placesinsights/queries) · [Schema Việt Nam](https://developers.google.com/maps/documentation/placesinsights/reference/country-schema#vietnam)

## Chạy pilot thị trường

1. Trong dự án Google Cloud được VietSage cấp quyền, liên kết listing Places Insights Việt Nam thông qua BigQuery. Dùng đúng tên linked dataset và location của listing. Truy vấn dùng tên mặc định `places_insights___vn`. Hãy thay phần tên này nếu dự án đặt tên riêng. Kiểm tra ba loại lưu trú trong bảng `types` của listing. [Thiết lập Places Insights](https://developers.google.com/maps/documentation/placesinsights/get-started) · [Dataset Việt Nam](https://developers.google.com/maps/documentation/placesinsights/reference/supported-locations)
2. Mở truy vấn tương ứng với phạm vi cần chạy trong BigQuery Studio. Khi chỉ có quyền mẫu Hà Nội, dùng [truy vấn một vùng](hotel-radar-hanoi.sql) và đổi tên nguồn thành `places_insights___vn___sample`. Mẫu Hà Nội dùng để kiểm tra luồng trước khi liên kết listing phủ toàn Việt Nam. Dùng trình kiểm tra truy vấn hoặc dry run và đặt giới hạn bytes billed theo ngân sách thử nghiệm trước khi chạy. Ghi nhận phí truy cập listing riêng với chi phí BigQuery. [Quản lý chi phí BigQuery](https://cloud.google.com/bigquery/docs/best-practices-costs)
3. Kiểm tra truy vấn vùng trọng tâm trả sáu dòng, hoặc 24 dòng khi mở rộng. Hàm đếm theo vùng có thể trả 0. Với mẫu Hà Nội, kiểm tra một dòng `hanoi-central-5km`. Nếu truy vấn toàn quốc không trả dòng, kiểm tra kỳ tháng 12 có sẵn trước khi diễn giải kết quả. Lưu số đếm tổng hợp, phạm vi, thời điểm truy vấn và kỳ snapshot nếu xác định được. So sánh với số hồ sơ trước khai trương mà đội kinh doanh tìm được độc lập. Một số đếm bằng 0 có thể phản ánh độ phủ của snapshot. Chênh lệch giữa hai kỳ có thể đến từ địa điểm đổi trạng thái hoặc cập nhật hồ sơ. [Hàm Places Count V2](https://developers.google.com/maps/documentation/placesinsights/place-count-functions/places-count-v2) · [Các kỳ snapshot](https://developers.google.com/maps/documentation/placesinsights/get-started)

### Mốc dữ liệu tháng 12/2026

Hai truy vấn dùng cùng kỳ tháng 12/2026. Bảng lịch sử ghi kỳ báo cáo bằng ngày `2026-12-01`, còn hàm Places Count nhận `2026-12`. Nếu Google chưa có kỳ tháng 12, ghi là chưa có dữ liệu tháng này. Số đếm phản ánh trạng thái `FUTURE_OPENING` trong snapshot tháng. Với lead phát hiện từ **01/12/2026**, dùng ngày VietRadar ghi nhận từ nguồn độc lập và lọc theo ngày Việt Nam (ví dụ `DATE(first_observed_at, "Asia/Ho_Chi_Minh") >= DATE "2026-12-01"` đối với cột BigQuery kiểu `TIMESTAMP`). [Kỳ snapshot Places Insights](https://developers.google.com/maps/documentation/placesinsights/get-started#query-historical-snapshots-with-snapshot_date)

## Tích hợp vào VietSage

| Bước | Luồng sử dụng | Điều kiện để mở rộng |
| --- | --- | --- |
| 1. Chọn thị trường | Đội kinh doanh xem số đếm theo khu vực trong BigQuery. Chạy tổng hợp theo tỉnh/thành toàn quốc và dùng sáu vùng trọng tâm khi cần xem chi tiết. | Đo được chi phí truy vấn, độ trễ và độ phủ trước khi thêm lịch tự động. |
| 2. Xác minh lead | Nhập bằng chứng từ thông báo của doanh nghiệp, tin tuyển dụng pre-opening hoặc đối tác có quyền cung cấp. Nếu cần đối chiếu một cơ sở, nhân viên mở tra cứu Places theo yêu cầu và thấy nguồn Google Maps ngay trên kết quả. | Có dữ liệu thử đủ để đo tỷ lệ đúng, trùng và số ngày phát hiện sớm. |
| 3. Theo dõi chuyển đổi | Thêm hàng đợi trong Admin portal cho đội kinh doanh VietSage. NestJS xử lý quyền đọc và ghi. PostgreSQL giữ bằng chứng đã xác minh, lịch sử xử lý và trạng thái mời demo. | Chốt quyền truy cập cấp nền tảng và định danh chống trùng trước khi triển khai chung. |

### Tra cứu Places theo yêu cầu

Dùng `POST https://places.googleapis.com/v1/places:searchText` với tên và địa bàn cụ thể, `regionCode: "VN"`, `languageCode: "vi"` và `includeFutureOpeningBusinesses: true`. Field mask tối thiểu cho màn đối chiếu là `places.id,places.displayName,places.businessStatus,places.openingDate,places.attributions`. Trường trạng thái và ngày thuộc Text Search Pro. Khi đã có Place ID, tra cứu bằng Place Details với các trường tương ứng và cùng nguyên tắc tính SKU. Mốc 90 ngày là giới hạn của tín hiệu mà Google có thể cung cấp, còn phạm vi và thời điểm hiện diện thực tế phụ thuộc vào dữ liệu nguồn. Khi ngày thiếu thành phần, chỉ hiển thị phần Google cung cấp. [Text Search](https://developers.google.com/maps/documentation/places/web-service/text-search) · [Place Details](https://developers.google.com/maps/documentation/places/web-service/place-details) · [Bảng SKU theo trường](https://developers.google.com/maps/documentation/places/web-service/data-fields)

Đặt khoá Places ở backend và giới hạn quyền theo API. Chỉ gọi khi người dùng yêu cầu. Giữ phản hồi ngoài DB, cache ứng dụng, log, CRM, Telegram và luồng AI. Có thể lưu Place ID theo ngoại lệ của Places API và hiển thị dữ liệu mới với attribution mỗi lần tra cứu. Với Places Insights, dùng số liệu tổng hợp để chọn thị trường. Điều khoản Analytics hiện hành hạn chế xuất dữ liệu từng địa điểm như trạng thái, loại, địa chỉ và toạ độ. Tuân thủ phạm vi của listing và thỏa thuận VietSage khi chuyển sang vận hành. [Chính sách Places API](https://developers.google.com/maps/documentation/places/web-service/policies) · [Điều khoản Places Insights, mục 2](https://cloud.google.com/terms/maps-platform/maps-analytics-service-terms)

### Hàng đợi kinh doanh

- Mỗi hồ sơ sở hữu dữ liệu từ nguồn độc lập, kèm URL bằng chứng, ngày quan sát, địa bàn, mức chính xác của ngày mở cửa và người xác minh. Lưu chi nhánh riêng với pháp nhân. Ưu tiên một mã định danh nguồn ổn định hoặc mã địa điểm kinh doanh để tìm trùng. Kết quả gần giống cần người xác nhận trước khi gộp.
- Dùng trạng thái `Cần xác minh → Đã xác minh → Đã mời demo → Đã demo → Chuyển đổi`. Có thể đóng hồ sơ sau khi xác định trùng, ngoài phạm vi hoặc thiếu bằng chứng. Phát hiện một listing lần đầu chỉ cho biết thời điểm VietSage quan sát được.
- Ưu tiên hồ sơ có bằng chứng khai trương rõ ràng, địa bàn mục tiêu và nhu cầu vận hành do đội kinh doanh xác nhận. Để trống trạng thái sử dụng PMS khi chưa xác minh. Khi cần nhắc nội bộ, gửi số lượng hồ sơ và link đã phân quyền vào VietSage.
- Theo dõi tỷ lệ lead được xác minh, trung vị số ngày phát hiện trước khai trương, chi phí mỗi lead đã xác minh và tỷ lệ từ lead xác minh sang demo. Đội kinh doanh đặt ngưỡng mở rộng sau khi có số liệu pilot.

Pilot trong repository gồm truy vấn tổng hợp và quy trình đối chiếu. Việc xác thực BigQuery cần dự án có linked listing Việt Nam. Màn hình Admin và quy trình quản lý lead là phần triển khai tiếp theo.
