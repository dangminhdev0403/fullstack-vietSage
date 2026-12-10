# VietSage Project Rules

This file defines documentation governance and shared engineering rules across the VietSage workspaces.

## Scope

Documentation governance applies to markdown files under:

- `docs/`
- `services/docs/`
- `frontends/front-end-vietsage/docs/`
- `shared/api-contract/docs/`

## Canonical Documentation Locations

| Scope | Location | Examples |
| --- | --- | --- |
| Cross-system docs | `docs/` | `ARCHITECTURE.md`, `RULES.md`, `SERVICE_BOUNDARY.md`, `EVENT_FLOW.md`, `RBAC_ARCHITECTURE.md`, `DEPLOYMENT.md`, `SECRETS.md` |
| Backend docs | `services/docs/` | `ARCHITECTURE.md`, `RULES.md`, `MODULE_GUIDE.md`, `CONTRACT_GUIDE.md`, `EXTENSION_GUIDE.md` |
| Frontend docs | `frontends/front-end-vietsage/docs/` | `ARCHITECTURE.md`, `RULES.md`, `MODULE_GUIDE.md`, `CONTRACT_GUIDE.md`, `RUNTIME_UI_GUIDE.md`, `DESIGN.md` |
| Shared API contract docs | `shared/api-contract/docs/` | `API_CATALOG.md`, `CONTRACT_CHANGES.md` |

README files may remain at package/folder roots only when they are entry points for that package or directory. Detailed architecture, rules, runbooks, and guides should live in the matching `docs/` folder; task plans live only in root `.hermes/plans/`.

## Source of Truth Rules

- Do not duplicate the same normative rule in multiple files.
- If project rules conflict, prioritize in this order:
  1. `docs/RULES.md`
  2. nearest scope-specific `RULES.md`
  3. nearest scope-specific `ARCHITECTURE.md`
  4. task-specific guide in the same `docs/` folder
  5. selected `.hermes/plans/<timestamp>-<slug>.md` when the task is complex
- Keep API contract and runtime behavior aligned; update docs when behavior changes.

## Type Safety and Review

This workflow applies to hand-written TypeScript in the core API, PMS, booking storefront, and their tests. Change generated types through their owning schema or generator.

1. **Identify the source of truth.** Trace the producer, contract and consumers of the changed data. Reuse or infer the type from its owner, such as a Zod schema, generated OpenAPI contract or Prisma query. Apply the same principle to fixtures and mocks.
2. **Represent genuine uncertainty.** Use `unknown` when the shape is unverified, including data arriving from APIs, providers, webhooks and JSON. Opaque data may stay `unknown`. Validate or narrow the fields before interpreting them. Use explicit `any` only when the shape genuinely cannot be established and a required operation or dependency interface cannot be expressed accurately with `unknown`, narrowing or an existing type. Keep it local, explain why it is needed and validate or narrow its result before it reaches typed business logic. If ESLint requires an exception for that use, limit it to the relevant line and rule and include the reason.
3. **Create and upgrade types from evidence.** Define a type when an existing type cannot express a shape supported by the schema, producer or verified runtime behavior. Model the fields, optionality and variants the contract guarantees. A verified subset can have a precise type while the remaining data stays opaque. Derive consumer types from the owning contract and map between layers when their contracts differ. Upgrade a type within the task when evidence shows a more accurate, stable or simpler representation. Verify the affected consumers and supported cases. For an intentional contract change, update the owner and consumers together through the existing contract workflow.
4. **Review the data flow before approval.** Check that types match their source, that `any` stays within its justified scope and that assertions such as `as unknown as T` are supported by evidence. Runtime validation is required where application logic relies on fields from untrusted data. Use `@ts-expect-error` with a reason for a single-line compiler exception or an intentional negative type test. Track removal of temporary tooling bypasses with an owner and issue. Reject new `@ts-ignore`, `@ts-nocheck` and file-wide lint suppressions for type-safety rules. When types, boundaries or bypasses change, run the affected workspace's typecheck and scoped ESLint without `--fix`, following the [project validation policy](../.agents/rules/zero-waste-validation.md). Record the results. When validation behavior changes, verify handling of malformed or missing data.
5. **Manage existing debt by flow.** Prioritize contract boundaries and types involved in tenant access, money, reservation state and provider data. Track legacy issues separately when they fall outside the current change. When automating this review, compare diagnostics with the PR base and verify that justified cases are handled before enabling a blocking check for new violations.

## Plan lifecycle

- Root `.hermes/plans/` is the only task-plan and cross-session continuation source. Do not create legacy planning documents or nested plan directories elsewhere.
- Simple tasks need no plan. For complex work, create one English `.hermes/plans/<timestamp>-<slug>.md` before code and update that same file only at phase boundaries, blockers, decisions, or verification changes.
- Required frontmatter: `status: processing|blocked|success`, `current_phase`, `updated_at`, `next`, and `verification: pending|blocked|passed`.
- Split large work into phases marked `[pending]`, `[processing]`, `[blocked]`, or `[success]`; only one phase may be `[processing]`.
- Keep a compact `## Resume` with `Completed`, `Decisions`, `Changed files`, `Verification`, `Blocker`, and `Next action`.
- A new session reads only the frontmatter, `Resume`, and current phase before checking live source. `success` means do not re-execute; `processing` or `blocked` continues from `next` after minimal state verification.
- Completion requires every phase `[success]`, `status: success`, and `verification: passed`. Keep the successful plan as the compact completion marker; Git/PR history remains the detailed work log.
- Legacy plans without this frontmatter are archival and must not be resumed automatically.
- `.hermes/plans/` is workspace-local continuation state; do not rely on it after a fresh clone. Git/PR history and permanent docs remain shared history.
- `.hermes/tasks/` is temporary execution scratch; remove scoped task files when their parent plan succeeds.

## Mandatory Update Rules

After every completed implementation:

- Update the selected root `.hermes/plans` file only when the task is complex.
- If endpoint behavior changes, update the relevant contract/API doc in the same task.
- If ownership or module boundary changes, update the relevant `ARCHITECTURE.md` or guide.
- If lifecycle/transaction/event behavior changes, update `docs/EVENT_FLOW.md` or the relevant backend guide.
- When a fix resolves a real operational, UI, billing, conflict, RBAC, sync, or workflow bug, record or update its entry in `docs/testing/regression-catalog.json` per `.agents/rules/regression-memory.md`.
- Do not mark work complete when required docs are stale.

## Writing Standard

- Keep headings and naming consistent across docs.
- Use concrete paths and commands that exist in the repository.
- Prefer concise, testable statements over generic guidance.
- Explicitly mark unknown items as `TBD` instead of guessing.
- Keep core architecture files short; move details to topic-specific guide files in the same `docs/` folder.

## Validation Reference

- Frontend synchronization and validation flow is defined in `docs/FRONTEND_SYNC_VALIDATION.md`.
- Any UI sync task should follow that checklist before completion.
- Regression catalog validation, local QA fixture workflows, and auto-harvest rules are defined in `.agents/rules/regression-memory.md` (`docs/testing/regression-catalog.json`) and `.agents/skills/vietsage-regression-qa/SKILL.md`.

## Review Checklist

Before finalizing a task, verify:

1. Changed behavior is documented in the correct file.
2. File paths and command examples are valid.
3. Error shape examples match current backend behavior.
4. Status documents include real commands and real outcomes.
5. No broken references to missing markdown files.
6. Frontend changes satisfy the UI Design Gate: `node scripts/verify-ui-rules.cjs` (miễn trừ test suites/lint nặng cho các thay đổi CSS/UI/copy/components thuần túy).

### Zero-Waste Validation Matrix

| Phạm vi công việc (Scope) | Lệnh CẦN CHẠY duy nhất | Lệnh TUYỆT ĐỐI CẤM CHẠY (Thừa thãi) |
| :--- | :--- | :--- |
| **Chỉnh UI, CSS, Component, Copy** | `node scripts/verify-ui-rules.cjs`<br>(+ scoped `tsc --noEmit` NẾU VÀ CHỈ NẾU có import/type mới) | CẤM: Mọi unit tests (`node --test`, `test`, `vitest`, `jest`, `playwright`), `tsc` khi chỉ sửa pure CSS/text, `eslint .`, `next lint`, `next build`, `graphify update`, soi `git diff` file không liên quan, `node -e`. |
| **Sửa DTO / Backend Service logic** | Scoped unit test cho service đó (`jest path/to/service.spec.ts`) + scoped `tsc` | CẤM: test toàn repo, E2E browser tests, next build, frontend lint. |
| **Sửa Database Schema / Migration** | `npx prisma validate` | CẤM: `db:reset`, seed production, frontend test suite. |
| **Sửa Docs / Markdown / Quy tắc** | Đọc lại Git diff | CẤM: Mọi lệnh test, lint, build, tsc. |

## Non-Goals

- Do not introduce a separate `docs/CONTRIBUTING_DOCS.md`.
- Do not keep parallel duplicated rule files for the same scope.
- Do not claim validation commands passed unless they were actually run.
