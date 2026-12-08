# Frontend Rules for front-end-vietsage

> Follows root [`.agents/AGENTS.md`](../../.agents/AGENTS.md) and [`docs/RULES.md`](docs/RULES.md).

Follow the shared [runtime coordination](../../.agents/rules/zero-waste-validation.md#ui-browser-testing-and-hot-reload) for watched writes and requested browser checks, and the [protected `master` workflow](../../.agents/rules/zero-waste-validation.md#protected-master-integration) for integration.

## ZERO-WASTE VALIDATION GATE (STRICT)

When editing UI, CSS, Tailwind classes, spacing, JSX layout, copywriting, or presentation components:

1. **Kiểm tra tĩnh mặc định cho thay đổi giao diện thuần túy**:
   ```bash
   node scripts/verify-ui-rules.cjs
   ```
2. **NGHIÊM CẤM (STRICTLY FORBIDDEN)**:
   - Khi chỉ chỉnh giao diện thuần túy, bỏ qua unit test và các suite ngoài phạm vi được giao. Kiểm thử trình duyệt được yêu cầu và Local CI trước push tuân theo quy trình chung ở trên.
   - **CẤM chạy `tsc --noEmit`** khi chỉ sửa CSS/styling hoặc đổi text thuần túy (chỉ được chạy nếu có khai báo interface/props/types TypeScript mới).
   - **CẤM chạy `next build`** hoặc full-repo lint.
   - **CẤM soi diff các file không liên quan** (`git diff` file ngoài phạm vi task được giao).
   - **CẤM chạy các đoạn mã ad-hoc** (`node -e "..."`).
