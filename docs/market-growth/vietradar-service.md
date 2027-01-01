# VietRadar · Vận hành service riêng

## Phạm vi local

Service dùng PostgreSQL có sẵn của VietSage. Database `vietsage_radar`, role `vietradar_app`. Máy local dùng cổng 5433, container dùng mạng Docker hiện có `fullstack-vietsage_default`. Không thêm PostgreSQL. Bot Apps Script tiếp tục hoạt động độc lập. Local không có token nhà cung cấp, không gửi tin và không tạo job BigQuery.

Chạy từ thư mục gốc của worktree. Trên máy đã khởi tạo, bỏ qua bước tạo database. Chỉ chạy `node services/vietradar-service/scripts/init-local.mjs` khi chuẩn bị máy mới có container `vietsage-postgres` và database `vietsage_auth`. Lệnh từ chối ghi đè cấu hình, role hoặc database có sẵn. Giữ tệp `secrets/docker/vietradar-server.env` ngoài Git. Tách biệt tệp của bot cũ.

```powershell
npm --prefix services/vietradar-service ci --ignore-scripts
node --env-file=secrets/docker/vietradar-server.env services/vietradar-service/src/main.mjs migrate
node --env-file=secrets/docker/vietradar-server.env services/vietradar-service/src/main.mjs pilot "$HOME/Downloads/hotel_scan_T11_room_count.csv"
docker compose -f services/vietradar-service/compose.local.yml up -d --build --wait
node services/vietradar-service/scripts/preview.mjs "thống kê"
node services/vietradar-service/scripts/preview.mjs "TP.HCM trên 100 phòng"
node services/vietradar-service/scripts/preview.mjs --csv "$HOME/Downloads/radar-export.csv"
```

Bước pilot kiểm tra SHA-256 trên toàn bộ dữ liệu đã phân tách, giữ mã VR001–VR060. Chỉ cho phép dùng lần đầu hoặc chạy lại đúng mẫu. Tệp CSV không còn cần cho hoạt động tra cứu. Mẫu tháng 11 đã chọn 10 cơ sở mỗi thị trường. Trường matching_records trong mẫu là số hồ sơ khớp trong vùng ở truy vấn gốc. Không suy ra ngày mở cửa từ tháng lấy mẫu.

## Giao diện nội bộ v1

- GET /health kiểm tra truy cập database. GET /v1/status cho biết phiên bản hiện hành, số tin đang chờ, số tin cần đối chiếu, ngân sách đã giữ và trạng thái lần đồng bộ gần nhất.
- GET /v1/search?q=... xử lý lệnh chỉ đọc, mặc định thống kê. Kết quả có text, phiên bản và tùy lệnh có stats hoặc rows, total, page. Tối đa năm dòng mỗi trang. Các lệnh ghi và “của tôi” chỉ áp dụng với danh tính trên kênh bot.
- GET /v1/sales.csv xuất bản hiện hành, đọc theo trang 500 dòng trong cùng một giao dịch nhất quán. Mười hai cột gốc đứng trước room_count_source_url, first_seen, radar_id, status và assignee. Trường thiếu để trống. Số điện thoại có dấu nháy đơn bảo vệ định dạng bảng tính. API JSON giữ nguyên số gốc.
- Trừ /health, mọi yêu cầu dùng Authorization Bearer với RADAR_API_TOKEN riêng. Cổng máy 127.0.0.1:8097. Không công khai token cho trình duyệt. Chỉ dùng trên mạng nội bộ. Không có API công khai ghi trạng thái.
- Khi thêm trường mới, tạo migration tiếp theo, nối dữ liệu nguồn nếu có, cập nhật danh sách trường tại store, columns và chi tiết trong sales. Giữ các trường cũ và bổ sung kiểm thử cột thiếu. Không thêm tên chủ khách sạn.

## Nguồn thật và giới hạn

Mặc định `VIETRADAR_SOURCE=staged`. BigQuery nhận tham số từ Places, nhật ký thay đổi và GERS để tính bán kính, chọn tâm gần nhất và xác định ID mới theo tháng. Service kiểm tra đủ cả sáu vùng, từng ID, số lượng, ngày và trạng thái mới trước khi ghép thông tin liên hệ tại máy. Không gửi tên hoặc liên hệ khách sạn vào truy vấn này. Nếu phát hiện sai lệch hoặc có số byte tính phí, giữ nguyên danh mục cũ. Giới hạn gửi job là 1 byte sau khi dự toán bằng 0. Đây là quy trình tách biệt với truy vấn quét bảng công khai bổ sung số phòng.

Để chạy tự động phải gắn tệp JSON tài khoản dịch vụ chỉ đọc và cấu hình `VIETRADAR_BQ_CREDENTIALS_FILE` bên trong container. Quyền tạo job phải thuộc dự án GuestOS Services. Với bản mới, `dry-run` tải dữ liệu và đo truy vấn. Với bản không đổi, service chỉ kiểm tra STAC. Khi thiếu quyền, service dừng và giữ nguyên dữ liệu. Không tự chuyển sang nguồn khác.

Chỉ sử dụng `VIETRADAR_SOURCE=overture` khi chủ động chạy local không qua BigQuery. Service kiểm tra [danh mục STAC](https://stac.overturemaps.org/catalog.json), đọc Places và danh sách ID được thêm cho cùng bản phát hành, rồi đối chiếu [GERS](https://docs.overturemaps.org/gers/registry/). Tất cả cơ sở khớp năm loại và sáu bán kính đều vào danh mục. ID trùng vùng được gán cho tâm gần nhất. Chỉ tra ngày ghi nhận cho ID trong danh sách thêm mới. Giữ ngày đã xác minh ở bản trước với ID còn trong danh mục. Nếu registry chưa khớp hoặc tra thiếu ID, giữ nguyên bản hiện hành. Cột số phòng và nguồn số phòng để trống khi nạp trực tiếp.

Lệnh kiểm tra, đồng bộ một lần và thử bot nội bộ xem [README](../../services/vietradar-service/README.md). Lịch của server mặc định tắt. Chế độ `dry-run` với Overture chỉ đọc phiên bản. Chọn `VIETRADAR_SOURCE=bigquery` để dùng quy trình BigQuery dưới đây. Đây là nguồn thay thế cho bản mới. Chuyển nguồn không tự cập nhật số phòng của bản đã nhập.

1. Khi được duyệt riêng, cấu hình VIETRADAR_BQ_CREDENTIALS_FILE trỏ tới JSON tài khoản dịch vụ riêng có quyền chạy job tại zippy-haiku-500812-m0 và đọc hai bảng công khai tại US. Dry run thủ công bằng chế độ `dry-run` của main.mjs. Kiểm tra schema thực, các kiểu feature_type, release, số byte và kết quả nối OSM trước khi chấp nhận dữ liệu mới.
2. VIETRADAR_SYNC_ENABLED=true bật kiểm tra từ 06:00 theo giờ Việt Nam, một lần mỗi ngày. Chế độ `sync` chạy thủ công khi cờ này đã bật. Có khóa tránh chạy đồng thời. Bản cũ hoặc không đổi chỉ cần metadata. Mẫu pilot không ngăn nhập bản đầy đủ cùng release. Dùng job ID xác định theo phiên bản và SQL, xác minh đủ trang và sáu thị trường trước khi công bố. Mỗi bản được lưu theo release, dùng chung mã và trạng thái sales theo overture_id.
3. Mỗi lần hiện thực hóa truy vấn cần VIETRADAR_BILLING_ACCOUNT và VIETRADAR_FREE_TIER_FILE. Tệp xác minh riêng nằm ngoài repository, đường dẫn tuyệt đối, quyền 0600 trên Linux. JSON gồm scope bằng billing-account, verified bằng true, billingAccount, project, month theo YYYY-MM của giờ Pacific, checkedAt theo UTC ISO có Z, freeBytesAfterOtherProjectsAndPendingJobs nguyên dương. Chỉ nguồn vận hành tin cậy mới được xác nhận. Phải tính cả các dự án khác và phần dùng chưa lên hóa đơn. Không suy từ số tiền 0 đồng. Không tự sinh chứng nhận từ số liệu một vùng. Service chưa tự thu thập được số dư toàn tài khoản.
4. Chặn khi bằng chứng quá một giờ, thiếu, sai kỳ hoặc trong 24 giờ cuối tháng Pacific. Lấy mức nhỏ hơn giữa 350 GiB và số byte đã xác minh. Giữ trước mức tối đa theo job trong PostgreSQL, trừ cả các khoản giữ trước trong tháng. Không tự hoàn khi gửi job thất bại. Một job bao gồm Overture và OSM. Chưa thể đảm bảo hóa đơn bằng 0 khi tài khoản có các tác vụ khác chạy song song.
5. VIETRADAR_GERS_FILE và VIETRADAR_GERS_SHA256 là cặp tùy chọn cho bản trích xuất GERS chính thức. JSON có release đúng phiên bản và records gồm id, first_seen. Ghi nhận lần đầu theo GERS chỉ khi ID trùng chính xác và ngày hợp lệ. Không cấu hình thì để trống. Nếu cung cấp tệp sai, không công bố lô. Chuẩn bị tệp trước khi nhập release. Số phòng chỉ lấy từ kết quả BigQuery có một đối chiếu OSM đáng tin cậy trong 150 m.
6. Kiểm tra logs, /v1/status, số liệu sáu vùng và CSV. Khi nhập lỗi, bản trước tiếp tục phục vụ. Không xóa bản cũ hoặc thay thế dữ liệu sales. Dùng `sync` sau khi xử lý lỗi nếu cần chạy lại trong ngày.

## Kiểm tra trước khi bật

- Dev frontend/API trong ORCa không khởi động service bot riêng. Kiểm tra `/health` tại `127.0.0.1:8097` và trạng thái database `vietsage_radar` trước khi bật kênh. Hai bảng `VietRadarLead`/`VietRadarBatch` của core không thay thế database này.
- Đăng nhập BigQuery trên trình duyệt chỉ xác minh tài khoản người dùng. Worker cần tệp service account được cấu hình riêng. Luồng đọc bảng của core còn cần dataset `US`, `vietradar_manifest` và bảng kết quả đã công bố. Bật `VIETRADAR_INGEST_ENABLED=true` khi thiếu cấu hình sẽ báo `VIETRADAR_BIGQUERY_CONFIG`.
- Core chỉ long-poll Telegram khi đặt rõ `TELEGRAM_POLLING=true` và bot không có webhook. Để `false` hoặc bỏ biến này khi dùng bridge Radar hay bộ nhận production; chạy dev không được giành luồng cập nhật của bot đang hoạt động.
- Merge mã nguồn không tự tạo database, nạp dữ liệu, cấp quyền BigQuery, cấu hình token hay triển khai service bot riêng. Hoàn thành các điều kiện này và xác nhận chỉ có một bộ nhận trước khi bật gửi.

## Chuyển kênh sau khi được duyệt VPS

- Chạy bản đầy đủ với các kênh tắt. Sao lưu database, xác minh mã VR, đối soát tên và trường trống. Chưa có dữ liệu thật hoặc còn ở pilot thì service từ chối bật kênh.
- Kiểm tra scheduler legacy trong core không dùng cùng bot. Dừng trigger Apps Script, xác nhận không còn phiên polling hoặc webhook khác trước khi chuyển. Đổi token đã chia sẻ, dùng token riêng cho Radar. Không sao chép token vào mã nguồn. Đặt RADAR_CUTOVER=confirmed, giữ RADAR_ACTOR_SECRET ổn định và cấu hình VIETRADAR_ZALO_ENABLED, VIETRADAR_ZALO_TOKEN, VIETRADAR_ZALO_GROUP_ID hoặc ba biến tương ứng với TELEGRAM. Chỉ dùng nhóm sales đã duyệt. Mọi thành viên có thể nhận và cập nhật hồ sơ của chính họ. Danh tính hai nền tảng độc lập.
- Dùng lệnh thống kê, tìm theo tên hoặc vùng, có số phòng, VR001, nhận VR001, đã gọi VR001, của tôi. Telegram dùng /stats hoặc gắn thẻ bot rồi nhập lệnh. Bot trả lời ngay khi xử lý. Bản mới nhập thành công xếp một báo cáo mỗi kênh đang bật, gửi từ 08:30 giờ Việt Nam. Không gửi bù lô nhập khi kênh tắt. Trạng thái REVIEW cần đối chiếu tin trên nhà cung cấp trước khi quyết định gửi lại.
- Khôi phục bằng cách dừng container Radar trước, kiểm tra khóa và tin REVIEW, sau đó mới khôi phục tác vụ cũ nếu cần. Giữ nguyên database. Không để hai bộ nhận tin đồng thời.

## Kiểm thử

```powershell
$env:RADAR_TEST_PILOT="$HOME/Downloads/hotel_scan_T11_room_count.csv"
node --env-file=secrets/docker/vietradar-server.env --test services/vietradar-service/test/*.test.mjs
```

Kiểm thử tích hợp dùng schema tạm riêng trong database Radar local và chỉ xóa schema tạm do chính bài kiểm thử tạo. Không truyền RADAR_TEST_PILOT thì bài này được bỏ qua. Nhà cung cấp dùng phản hồi giả lập, không chạm nhóm thật.
