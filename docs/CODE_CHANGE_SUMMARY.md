# Tóm tắt thay đổi cần rà soát

## Phạm vi

- Cập nhật đồng bộ thực đơn bữa sáng từ Google Sheets.
- Điều chỉnh màu giao diện công tắc tự động gửi BCA.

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

## Trạng thái kiểm thử

Chưa chạy test tự động trong môi trường hiện tại vì thiếu công cụ chạy dự án (`pnpm`/`git`).
