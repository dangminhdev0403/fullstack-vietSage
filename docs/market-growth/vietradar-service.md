# VietRadar · Vận hành service riêng

## Điền cấu hình dev

Điền trực tiếp `secrets/docker/vietradar-server.env` (ngoài Git). File local đã có database, API token và actor secret; giữ nguyên ba giá trị này. Tham khảo [file mẫu](../../services/vietradar-service/.env.example), không sao chép đè file local.

- Điền `VIETRADAR_ZALO_TOKEN`, `VIETRADAR_ZALO_GROUP_ID`, `VIETRADAR_TELEGRAM_TOKEN` và `VIETRADAR_TELEGRAM_GROUP_ID` cho đúng hai bot/nhóm Radar. Token không được đưa vào chat hoặc commit.
- Credential BigQuery dùng đường dẫn JSON đã có. `VIETRADAR_BILLING_ACCOUNT` là mã billing account; `VIETRADAR_FREE_TIER_FILE` là bằng chứng quota riêng, không phải JSON service account. Không tự đánh dấu quota đã xác minh.
- Giữ `VIETRADAR_SYNC_ENABLED`, `VIETRADAR_ZALO_ENABLED`, `VIETRADAR_TELEGRAM_ENABLED` bằng `false` và `RADAR_CUTOVER` trống trong lúc điền. Chỉ bàn giao bộ nhận và bật sau khi xác minh đúng bot/nhóm và không có bộ nhận khác. Khi chưa có dữ liệu, bot chỉ trả trạng thái chờ đồng bộ.
- `VIETRADAR_BQ_DATASET` là dataset đã được cấp quyền; `VIETRADAR_BQ_GERS_TABLE` là tiền tố bảng registry theo release. Điền env không tự nạp dữ liệu. Luồng chuẩn bị dev và ngân sách được mô tả ở cuối tài liệu.
- Nếu dùng Telegram bridge thì để polling trực tiếp tắt, điền cặp `RADAR_BRIDGE_SECRET`/`RADAR_TELEGRAM_GROUP_ID` và giữ một bộ nhận duy nhất.

## Phạm vi local

Service dùng PostgreSQL có sẵn của VietSage. Database `vietsage_radar`, role `vietradar_app`. Initializer tự tìm cổng PostgreSQL Docker đã publish (máy khôi phục hiện tại: 5432); container dùng mạng Docker hiện có `fullstack-vietsage_default`. Không thêm PostgreSQL. Khi chạy bot dev, phải xác minh và bàn giao bộ nhận cũ trước; không chạy Apps Script/polling khác song song. Token chỉ lưu ngoài Git, chỉ bật các nhóm đã duyệt.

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

- Chạy bản đầy đủ với các kênh tắt. Sao lưu database, xác minh mã VR, đối soát tên và trường trống. Pilot bị chặn khi bật kênh. Khi chưa có lịch sử GERS, vẫn bật được danh bạ BigQuery để tìm lead; chỉ tính năng phân loại “mới” cần lịch sử này.
- Kiểm tra scheduler legacy trong core không dùng cùng bot. Dừng trigger Apps Script, xác nhận không còn phiên polling hoặc webhook khác trước khi chuyển. Đổi token đã chia sẻ, dùng token riêng cho Radar. Không sao chép token vào mã nguồn. Đặt RADAR_CUTOVER=confirmed, giữ RADAR_ACTOR_SECRET ổn định và cấu hình VIETRADAR_ZALO_ENABLED, VIETRADAR_ZALO_TOKEN, VIETRADAR_ZALO_GROUP_ID hoặc ba biến tương ứng với TELEGRAM. Chỉ dùng nhóm sales đã duyệt. Mọi thành viên có thể nhận và cập nhật hồ sơ của chính họ. Danh tính hai nền tảng độc lập.
- Dùng lệnh thống kê, tìm theo tên hoặc vùng, có số phòng, VR001, nhận VR001, đã gọi VR001, của tôi. Telegram dùng /stats hoặc gắn thẻ bot rồi nhập lệnh. Bot trả lời ngay khi xử lý. Bản mới nhập thành công xếp một báo cáo mỗi kênh đang bật, gửi từ 08:30 giờ Việt Nam. Không gửi bù lô nhập khi kênh tắt. Trạng thái REVIEW cần đối chiếu tin trên nhà cung cấp trước khi quyết định gửi lại.
- Khôi phục bằng cách dừng container Radar trước, kiểm tra khóa và tin REVIEW, sau đó mới khôi phục tác vụ cũ nếu cần. Giữ nguyên database. Không để hai bộ nhận tin đồng thời.

## Kiểm thử

```powershell
$env:RADAR_TEST_PILOT="$HOME/Downloads/hotel_scan_T11_room_count.csv"
node --env-file=secrets/docker/vietradar-server.env --test services/vietradar-service/test/*.test.mjs
```

Kiểm thử tích hợp dùng schema tạm riêng trong database Radar local và chỉ xóa schema tạm do chính bài kiểm thử tạo. Không truyền RADAR_TEST_PILOT thì bài này được bỏ qua. Nhà cung cấp dùng phản hồi giả lập, không chạm nhóm thật.

## Khôi phục dev: BigQuery và trạng thái kỳ

`VIETRADAR_SOURCE=bigquery` chỉ đọc bảng `verified_<release>` đã chuẩn bị trong dataset `VIETRADAR_BQ_DATASET`; polling và lệnh bot không tự chạy truy vấn tính phí. Chưa có bảng đối soát thì không công bố release.

`node --dns-result-order=ipv4first --env-file=secrets/docker/vietradar-server.env services/vietradar-service/scripts/prepare-bigquery.mjs --dry-run` kiểm tra kế hoạch; bỏ `--dry-run` chỉ sau khi được phép nạp dữ liệu và duyệt ngân sách. Đường này dành riêng dev (`NODE_ENV=development`), cần `VIETRADAR_DEV_BUDGET_ID`, thời hạn ISO UTC `VIETRADAR_DEV_BUDGET_EXPIRES_AT`, giới hạn tối đa 5 GiB/job và 10 GiB/đợt. Giữ ngân sách trong PostgreSQL trước khi submit; job không rõ kết quả giữ nguyên khoản dự phòng. Không tự tăng giới hạn khi BigQuery từ chối. Luồng legacy truy vấn OSM ở trên vẫn có cổng quota riêng, không dùng cho khôi phục dev này.

Khách sạn được lọc trực tiếp từ Places bằng sáu vùng trong `catalog.sql`. Tọa độ được đối soát trong BigQuery với division_area chính thức cùng release, gồm đất/lãnh hải Việt Nam và loại phần Campuchia; không tìm kiếm web để điền thông tin khách sạn. Registry GERS là nguồn bổ sung tùy chọn cho lịch sử ghi nhận, không phải dependency của danh bạ lead. Số phòng không được suy đoán; đường dev không quét OSM nên để trống. Các bảng theo release là bất biến, không ghi đè dữ liệu đã có.

`/all current` dùng tháng hiện tại theo Asia/Ho_Chi_Minh. `/hoian t11/2026` chọn đúng tháng; `/all t11/2026-t1/2027` chọn khoảng xuyên năm. Dạng cũ `t11` tiếp tục từ tháng 11 đến kỳ mới nhất trong cùng năm. Xuất Excel lấy danh bạ khách sạn có ít nhất một trường liên hệ (điện thoại, website hoặc địa chỉ) từ BigQuery; GERS chỉ bổ sung lịch sử “mới” khi có. Chọn bản mới nhất mỗi tháng; thiếu bất kỳ tháng nào thì chặn toàn khoảng, không trả kết quả một phần. Kỳ thiếu: “Dữ liệu kỳ ... chưa được công bố trong VietRadar.”

Hiện trạng phiên khôi phục 01/01/2027: dataset dev đã có catalog Places và release `2026-12-16.0`; hai bot có thể phục vụ danh bạ lead ngay cả khi GERS chưa nạp. GERS được giữ là luồng bổ sung cho lịch sử “mới”. Tự động sync vẫn giữ false cho tới khi có lịch vận hành riêng.

Đường gửi tin ngắn dùng HTTPS keep-alive IPv4 riêng, tách khỏi kết nối long-poll, deadline 20 giây. Lỗi gửi có mã an toàn, không ghi token/URL nhà cung cấp. Tin không nhận được xác nhận vẫn ở REVIEW; không tự retry để tránh trùng. Khi khôi phục, phải xem nhóm thật trước khi xử lý từng tin REVIEW. Phiên dev đã xác minh trực tiếp trong Brave: lệnh current được cả hai bot trả trạng thái kỳ T1/2027 chưa công bố.

### Phê duyệt bỏ trần cho đợt đo dev

Chỉ khi người vận hành đã duyệt bỏ trần byte, đặt `VIETRADAR_DEV_QUERY_MODE=estimate`, giữ mã đợt và thời hạn phê duyệt. Chế độ này dry-run trước nhưng không gửi `maximumBytesBilled` và không áp trần 5/10 GiB. Ghi ước tính trước job, thay bằng `totalBytesBilled` Google trả về khi hoàn tất; lưu cả `totalBytesProcessed`. Đây không phải số tiền hóa đơn cuối cùng. `bounded` vẫn là mặc định cho các phiên chưa được duyệt bỏ trần.

GERS lookup hỗ trợ `RADAR_GERS_WORKERS=1..32` (mặc định 8). Chỉ tăng để giảm thời gian chờ range request; không thay điều kiện exact-ID, ETag, kiểm tra release và checksum cache. Các partition hoàn tất được lưu để tiếp tục khi gián đoạn.

### Auto-Sync BigQuery gọn, thông báo tức thì và đồng bộ 2 chiều VietRadar-VietSage

- **Cửa sổ Auto-Sync BigQuery gọn (`VIETRADAR_SYNC_ENABLED=true`, `VIETRADAR_AUTO_BIGQUERY=true`):**
  - Sau `06:00` (`Asia/Ho_Chi_Minh`), worker chỉ kiểm tra metadata `labels.release` của bảng `bigquery-public-data.overture_maps.place` (**0 byte tính phí**) trong cửa sổ phát hành hàng tháng của Overture/CARTO (**ngày 15–31 hàng tháng**, cộng **Thứ Hai & Thứ Năm** ở nửa đầu tháng hoặc ngay khi kho chưa có bản BigQuery nào).
  - Nếu `release` không đổi so với bản đã công bố, tiến trình dừng ngay (**0 byte, không tạo job SQL**).
  - Chỉ khi phát hiện `release` mới (và `division_area` khớp cùng `release`), hệ thống tự chạy đúng **1 job SQL duy nhất** (mặc định trần thanh toán thực tế `VIETRADAR_AUTO_MAX_BYTES_PER_JOB = 2 GiB`, ngân sách tháng `10 GiB`), lưu bảng bất biến `catalog_<release>` và công bố sang `vietsage_radar`.
- **Thông báo tức thì lên 2 Bot sau khi quét xong:**
  - Ngay khi bản mới được công bố, hàng đợi `deliveries` phát thông báo tức thì (không giữ chờ tới `08:30`) kèm tổng số khách sạn có liên hệ theo từng thị trường; trên Telegram đính kèm sẵn bàn phím chọn khu vực để người dùng bấm tải Excel ngay, trên Zalo hướng dẫn gọi lại `@Bot Vietsage /all`.
- **Đồng bộ tự động danh bạ quét sang VietRadar-VietSage (`services/auth-service`):**
  - `vietradar-service` cung cấp `GET /v1/sync-leads` (xác thực `Bearer RADAR_API_TOKEN`) kèm trường `business_status`.
  - `VietRadarSyncService` trong `auth-service` tự động nạp danh bạ khách sạn có liên hệ (`14.631` hồ sơ ở bản `2026-12-16.0`) vào `VietRadarBatch` / `VietRadarLead` khi khởi động, theo lịch nền 2 phút/lần và khi làm mới trang **VietSage Admin -> VietRadar**, giữ `destinationHash = null` để tránh gửi trùng bot.
  - Màn hình Web chỉ hiển thị danh bạ khách sạn quét từ BigQuery và cột/bộ lọc **Trạng thái** (`businessStatus`: `Đang hoạt động`, `Sắp khai trương`, `Tạm đóng`, `Đã đóng`, `Chưa xác định`), không dùng luồng gán phụ trách CRM.
