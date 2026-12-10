# Regression Memory & QA Triggers

Mandatory for every runner (Antigravity, Codex, subagents). Living regression memory resides in `docs/testing/regression-catalog.json` via `scripts/regression-catalog.mjs`; detailed execution steps live in [vietsage-regression-qa](../skills/vietsage-regression-qa/SKILL.md).

## 1. Auto-Harvest (Tự ghi nhận lỗi mới khi rà lỗi & fix)

- After any authorized fix that resolves a real operational, UI interaction, calculation/billing, conflict, RBAC, sync, or workflow bug (user-reported or QA-found), check `docs/testing/regression-catalog.json` via `node scripts/regression-catalog.mjs query`.
- **New bug**: insert a structured entry (`node scripts/regression-catalog.mjs add ...`, or edit + `validate` + `render`) covering `symptom`, `rootCause`, `affectedFiles`, `roles`, `routes`, `steps`, `expectedInvariants`, and `automation`.
- **Recurring bug (already in catalog)**: increment `regressionCount`, elevate priority to `P0`, update context, and add or schedule a permanent code test (`unitTests`) to stop a 3rd recurrence.
- **Skip noise**: ignore typos, formatting/Prettier changes, temporary compile errors during drafting, and purely subjective styling tweaks.
- **Read-only audit mode**: do not edit catalog files; emit the proposed JSON entry in the audit report instead.

## 2. Simple-Prompt Triggers (Lệnh ngắn tự hiểu quy trình Test lại UI & Rà lỗi)

- Natural-language prompts such as `"test lại UI"`, `"test lại các lỗi trước đó"`, `"test lại lỗi cũ"`, `"rà lỗi regression"`, `"test lại phần vừa sửa"`, `"test lại checkout / sơ đồ phòng / sổ doanh thu / OTA"`, or `"test & fix UI"` automatically load and follow [vietsage-regression-qa](../skills/vietsage-regression-qa/SKILL.md).

## 3. Local Dev Browser Driver, Auto-Login & DB Fixtures

- **Auto-login (no prompting user)**: For local dev (`https://vietsage.localhost`, `https://booking.vietsage.localhost`), read test credentials directly from root `account.json` (gitignored). Never ask the user for local login credentials; never print, log, or commit passwords or tokens.
- **Smart Browser Driver Selection**:
  1. **Default inside Antigravity IDE (web UI)**: Use the built-in IDE `browser` subagent (`invoke_subagent`, `TypeName="browser"`, `Model="flash"`). Main agent reads `account.json`, passes only the needed test credentials to the subagent, and verifies all claims against `BROWSER_HOST_FACTS`.
  2. **Native desktop / explicit `agent-desktop` / non-IDE CLI runners**: For native Windows/desktop apps (e.g. `app-local-VietSage`), explicit `agent-desktop` requests, or CLI/runners without the built-in IDE browser, use `agent-desktop` (MCP `desktop_*` tools or `cmd /c agent-desktop ...` on Windows to avoid PowerShell `.ps1` execution policy blocks; headless by default unless user explicitly asks `--headed`), Chrome DevTools MCP, or `orca browser`.
- **Local DB Fixtures**: When the user authorizes DB intervention for testing (e.g. *"được phép can thiệp db để tái hiện lại"*), run `node scripts/regression-fixtures.mjs seed --scenario <...>` (strictly locked to local `localhost:5433/vietsage_auth`) and **always** run `node scripts/regression-fixtures.mjs clean` afterward, even on failure.
- **BCA / KBTT Real-Origin Approval Gate (Mandatory)**: Before running **any** BCA/KBTT regression case (`REG-KBTT-*` or any live UI/API test touching BCA), check the active project/hotel BCA origin (env/config/DB without printing credentials). If the project is currently pointing to a **real BCA link** (any origin other than approved demo `https://api-kbtt.ai-vlab.com` with `demo_tich_hop`), **DO NOT execute** those BCA cases without the user's explicit permission — skip live execution, mark them `BLOCKED (real BCA origin — requires user approval)`, and ask the user before running. Offline unit tests that never contact BCA endpoints remain permitted.
- **Protected Boundaries**: Always acquire and release `vietsage-shared-runtime.lock` per [zero-waste-validation.md](zero-waste-validation.md#ui-browser-testing-and-hot-reload). Never touch VPS/production DB.
