---
trigger: always_on
description: Consult the graphify knowledge graph at graphify-out/ for codebase navigation, symbol lookup, and architecture questions before manual file reads.
---

## graphify

This project has a graphify knowledge graph at `graphify-out/` (built with `graphifyy`, 0-token AST extraction).

Rules:
- **Graph-First Read & Search (Ưu tiên Graphify thay cho đọc file / grep thủ công)**:
  - Khi cần tìm định nghĩa, callers/callees, luồng phụ thuộc, hoặc hiểu cấu trúc code, **BẮT BUỘC truy vấn `graphify` trước** thay vì mở/đọc toàn bộ file thủ công hoặc quét repo bằng `find_files`/`grep_search`/`rg` ở lượt đầu.
  - Quy trình chuẩn 2 bước:
    1. **Định vị bằng Graphify**:
       - `graphify explain "<Symbol>"`: lấy chính xác file path, số dòng (`L40`), callers/callees và 1-hop neighbors trong 1–2 giây.
       - `graphify path "<SymbolA>" "<SymbolB>"`: tìm đường đi ngắn nhất giữa 2 symbol (ví dụ từ Component -> Hook -> Service/Gateway).
       - `graphify query "<1-3 từ khóa kỹ thuật>" --budget 1500` (thêm `--dfs` khi lần theo luồng cụ thể): chỉ dùng khi `explain`/`path` chưa đủ ngữ cảnh.
       - `graphify section "<Heading>"` (hoặc `"docs/FILE.md#Heading"`): đọc đúng mục cần thiết trong tài liệu Markdown thay vì đọc cả file doc dài.
    2. **Đọc có giới hạn (Bounded Read)**: Chỉ sau khi có `Source: <path> L<line>` từ `graphify`, mới dùng `read_file` với `StartLine`/`EndLine` quanh vùng dòng đó (tránh đọc cả file lớn).
- **Symbolic Anchoring (Thu hẹp theo Symbol, KHÔNG query câu văn tự nhiên dài)**:
  - TUYỆT ĐỐI KHÔNG nạp cả câu mô tả/prompt tự nhiên dài của người dùng (> 3 từ hoặc câu văn mô tả lỗi) vào `graphify query "<câu prompt>"`. Việc này khiến BFS bung ra hàng chục node rác không liên quan (từ OCR, README, KBTT, enum...).
  - BẮT BUỘC phân loại domain và trích xuất 1–2 **Anchor Symbols** kỹ thuật (tên Component, Hook, Service, Gateway, Schema) trước khi chạy `graphify explain` hoặc `graphify path`.
- **Zero-Repo-Scan ở lượt đầu (Chưa cần quét repo)**:
  - CẤM TUYỆT ĐỐI agents dùng `find_files`, `grep_search` toàn repo, hoặc duyệt cây thư mục `src/**` / `services/**` ở turn đầu tiên khi `graphify-out/graph.json` đã tồn tại.
  - Chỉ dùng `rg` giới hạn phạm vi nếu `graphify` không tìm thấy symbol (ví dụ symbol mới tạo chưa update graph, hoặc file cấu hình/SQL không thuộc AST).
- **Freshness & Maintenance (Giữ graph luôn khớp code)**:
  - Nếu `graphify-out/graph.json` chưa có hoặc đã cũ đáng kể sau khi chuyển nhánh/refactor lớn, chạy `graphify update . --force` (chỉ AST, 0 tốn token LLM).
  - Chỉ chạy `graphify update . --force` sau khi hoàn thành cả một module/feature lớn. Với sửa đổi nhỏ (chỉnh UI nhẹ, đổi tên, text/copy, CSS tweaks), KHÔNG chạy `graphify update`.
- **Realtime & Alert Domain Symbols Cheat Sheet**:
  - *Lễ tân / Hotel Ops*: `HotelOpsRealtimeNotifier`, `useOwnerRequestRealtime`, `ownerRequestRealtimeManager`, `invalidateHotelRealtimeQueries`.
  - *Khách / Guest OS*: `GuestRequestRealtimeNotifier`, `GuestSocket`, `guestRequestRealtimeManager`.
  - *Backend Gateway*: `RequestRealtimeGateway`, `GuestRequestEventPublisher`, `RequestRealtimeEmitter`.
  - *Alert & Notifications*: `toast` (Sonner - default 3s auto-dismiss), `SwalVietSage` (`src/libs/swal.ts`).
- If `graphify-out/wiki/index.md` exists, navigate it instead of reading raw files.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or checking `Community Hubs (Navigation)` / `Graph Freshness`.
