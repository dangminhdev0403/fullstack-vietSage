---
trigger: always_on
description: Coordinate Codex and Antigravity validation, shared UI runtimes, and changes to protected master.
---

# Efficient Execution and Validation

Mandatory for every runner in this repository. This file owns project check selection; the shared [focused-execution profile](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/SKILL.md) owns mode activation, briefs, dispatch, stall handling and completion. Runtime-required progress, approval and runner lifecycle messages take precedence over a quiet-output preference.

## Scope and execution

- Follow [CODE MODE](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/SKILL.md#code-mode) and its mandatory [parallel execution contract](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/SKILL.md#parallel-execution-contract) for authorized implementation; audit-only reviewers remain read-only. Reuse verified findings/maps instead of starting a fresh audit. Documentation format and stable shared read-only dependencies are not solo exemptions.
- Apply [database-first and end-to-end optimization](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/SKILL.md#database-first-and-end-to-end-optimization) to relevant data-heavy work, preserving whole-flow correctness; cosmetic changes need no database discovery.
- Freeze the requested outcome, ownership/write fences, important negative cases, contract impact and necessary checks internally. No arbitrary file quota or new plan for a local correction. Complete necessary callers/contracts within authorization; preserve unrelated dirty work, explicit file limits, TEST MODE locks and protected-action gates.
- Use shared [audit/remediation tracking](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/references/audit-remediation.md) for substantial authorized queues. A simple review/fix needs no new ledger, duplicated plan or phase approvals.

## Read and coordinate once

- Follow [scoped source navigation](../AGENTS.md#scoped-source-navigation). Reuse loaded instructions/current evidence, batch independent reads and return only decision-relevant ranges or errors. Do not dump complete generated contracts, manifests, environment variables or process command lines.
- Worker ownership, briefs, real result receipts, takeover and progress handling follow the shared parallel contract; use an existing suitable runner/context when requested. The host reviews returned changes and missing evidence without repeating the worker's investigation.
- Determine API impact before edits. One owner completes runtime validation, affected callers, Swagger/OpenAPI, generated types and required contract changelog together. Freeze schemas before exporting/generating; regenerate only after a semantic change invalidates the artifacts.

## UI browser testing and hot reload

The primary checkout owns the default Portless routes and app ports (`vietsage` on `3000`, `api.vietsage` on `8080`). Next.js Fast Refresh and the NestJS watcher can affect the same browser test through shared imports, generated files, configuration or API restarts, even when agents own different screens.

### Shared runtime

1. Before a browser batch, a shared service start/stop/restart or route change, or a write batch that can affect the shared runtime, acquire the same repository-local lock. This covers watched source, shared packages, runtime config, generated artifacts and build output used by the running app. Git operations that replace watched files in that checkout (such as switch, pull, merge or rebase) are also write batches. Acquire the lock for these writes in the primary checkout even if no server is running yet, so a browser run cannot start mid-write. Read-only work, docs outside watcher inputs and isolated work may continue.
2. Resolve the common Git directory with `git rev-parse --path-format=absolute --git-common-dir` and atomically create `vietsage-shared-runtime.lock` inside it. All linked worktrees resolve the same location. In PowerShell use `New-Item -ItemType Directory -Path $lockPath -ErrorAction Stop` without `-Force`. On POSIX use `mkdir "$lockPath"` without `-p`. A failed create gives no ownership. The owner records task/runner, purpose (`test`, `write` or `runtime`), checkout, affected URLs or paths, and start time in `owner.txt` inside the lock. An existing directory with missing metadata still counts as held.
3. If the lock is held, coordinate a handoff with its owner, continue independent work or use an isolated runtime. Hold it only for the active batch and release it in cleanup, including on failure, by removing the owner's metadata and then the empty lock directory. Treat an unknown or unresponsive owner as held until the coordinating agent confirms that the prior batch ended and coordinates cleanup. Time elapsed alone gives no ownership. Keep an existing server or browser session owned by another task intact. Confirm its checkout, frontend origin and API target before reuse.

### Isolated runtime

- When writes and browser testing must overlap, use a separate worktree per concurrent runtime and verify it contains the exact candidate, including any intended uncommitted changes. Run frontend and any affected API from that worktree with distinct ports, proxy routes and build outputs. The default `pnpm dev:front` and `pnpm dev:api` scripts use fixed routes and ports, so use a verified task-specific launch configuration for concurrent sessions.
- Confirm where browser requests and frontend server-side requests go before collecting evidence. Use a separate browser context/profile. For mutations, isolate test state or coordinate exclusive ownership of the relevant approved test fixtures. If isolation is unavailable, use the shared-runtime handoff. Existing environment, data and provider authorization rules still apply.

### Browser evidence and handoff

- Record the frontend URL, API target, checkout and revision with any relevant working-tree changes. Wait for the route to compile and the API to respond before the first interaction. A tester running test + fix finishes the current browser batch, groups related edits, then reacquires the lock for browser re-verification against the final candidate.
- For local VietSage browser testing when a session is not yet signed in at `/dangnhap`, read the test accounts from `account.json` at the repository root and sign in directly instead of pausing to ask the user (never copy passwords or tokens into tracked docs, commits, or reports). Note: this does NOT apply to external provider logins such as real BCA/KBTT, which still follow their strict manual-login rules.
- If an unexpected Fast Refresh, full reload, API restart or input change occurs, invalidate the affected in-flight steps and captures. Confirm the source and runtime again, restore the scenario's starting state, and rerun affected steps after the services settle. Keep evidence already verified against unaffected inputs. Diagnose persistent failures from the relevant logs and report an interrupted or unverified check if it cannot be rerun.

## Protected master integration

- Carry the user's authorization across checks and subsequent steps in the same task. A push-only request covers the specified branch push. When the user explicitly asks for deployment through the normal Git flow (for example, `push để git tự deploy dự án`) and the repository, target branch and environment are clear, carry the request through pushing `dev` (or the active temporary branch), PR creation or reuse, required GitHub checks and reviews, merge, and observation of the automatic deployment result. Ask again only when a necessary action falls outside the authorized scope or the target is genuinely ambiguous. If a required review, protection rule or tool permission blocks progress, identify the exact blocker.

1. Work directly on the shared `dev` branch by default (sync `origin/master` into `dev` when `master` is ahead). Only create a separate short-lived branch (`feat/<slug>`, `fix/<slug>`, `chore/<slug>`, `hotfix/<slug>`) when genuinely necessary — e.g., concurrent tasks/worktrees needing file/runtime isolation, high-risk long-running refactors/migrations that would block normal `dev` → `master` releases, or explicit user request. For concurrent isolated implementation, assign one integration owner to resolve overlapping edits and validate the combined result. Run the requested UI checks on the candidate before merging, using the runtime policy above.
2. With authorization, validate the exact outgoing commit with fast native scoped preflight before pushing (`node scripts/fast-preflight.mjs`, or automatically via `.git/hooks/pre-push`) — no Docker Desktop required. Leave heavy Docker `local-ci-preflight` as opt-in only for workflow/Dockerfile/migration changes. Leave the push pending if required scoped checks fail. Revalidate the outgoing revision after a change that invalidates previous results.
3. Changes enter `master` through a pull request with the required GitHub check (`CI Required`) and squash-merge (`gh pr merge --auto --squash` when authorized; pass `--delete-branch` ONLY for temporary branches, NEVER for `dev`). Direct pushes, force pushes and protection bypasses to `master` are prohibited. `CI Gate` filters jobs per changed path (`changes` -> `auth-service` on Node 22, `frontend` on Node 22, `qa-capture`, `localmate-workflows`, `api-contract`, `compose`) and `CI Required` accepts `success` or `skipped` for untouched scopes once `changes` succeeds. After `CI Gate` succeeds on `master`, `Deploy Production` builds only runtime-changed images once on GitHub Actions, pushes immutable commit-SHA tags to GHCR, and rolls out on the VPS via `scripts/deploy-production.sh` (`docker compose pull`, single `--no-deps` `migrate`/`seed` only when `auth-service` changed, `--no-build --no-deps` rollout, zero VPS build load). When updating the branch or integrating another change affects a verified UI flow, rerun that flow against the resulting revision and attach the evidence to the handoff or PR.
4. For an authorized deployment, wait for the PR checks and verify that they cover the intended PR head before merging. Release any shared runtime lock before waiting on GitHub. After merge, follow CI and the automatic deployment for the merged commit. Report the outcome or the specific blocker with the relevant run links.

## Select checks by the changed behavior

| Scope | Required validation | Do not run by default |
|---|---|---|
| Markdown/rules only | Review the changed-document diff and referenced local paths | Tests, lint, build, typecheck, UI gate, Graphify/Repomix |
| Pure UI/CSS/Tailwind/layout/copy/presentation | Root UI gate: `node scripts/verify-ui-rules.cjs` | Test suites, full lint/build, typecheck for styling/text only |
| New UI TypeScript imports/props/types | UI gate plus relevant typecheck when needed | UI test suites or production build for presentation-only work |
| Backend behavior/authorization/money | Smallest sufficient existing regressions covering behavior and meaningful negative cases; relevant typecheck when types/imports/contracts change | Full repository suite, blanket lint/build |
| Query/data-flow performance optimization | Focused correctness checks plus comparable scoped before/after runtime evidence under the shared [optimization policy](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/references/database-first.md); missing runtime/DB evidence remains GAP | Unapproved load/data/migration operations; treating mocks or typechecks as database performance proof |
| API runtime/schema/generated types | Focused behavior checks, export/type generation after schema freeze, contract gate and affected consumer typecheck | Re-exporting unchanged schemas; full UI/backend suites |
| Prisma schema file | Existing scoped Prisma validation command | Applying migrations, reset, seed or backfill without separate approval |
| Nginx/deployment/CI config | Static gates: `bash -n scripts/deploy-production.sh scripts/build-production-images.sh`, `verify-production-*.py`, `ci-alerts.test.py`, workflow YAML parse, `docker buildx build --check` / `docker compose config` | Live reload/deploy/provider calls or unapproved VPS builds |
| DB/data/VPS/Docker operations | Requested environment command and focused result check | Application source edits, app suites/build, extra data operations |
| Test authoring / UI browser testing (`TEST MODE`) | Follow the canonical [TEST MODE reference](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/references/test-mode.md): select code/browser verification from user intent; run already-authorized browser scope without asking again; preserve test-only or current test+fix boundaries | Unapproved browser/provider/data operations, superficial page-only checks, mid-sweep single-defect fixing, unbounded DOM/log output |

- Discover exact commands from installed manifests/configuration. Execute from the repository root through root scripts or `pnpm -C`; do not change directories or install tools to make a failed check pass.
- Run sufficient focused regressions and applicable shared gates as their inputs stabilize; no exact-one-check ceiling. Preserve denial, tenant isolation, money, transaction, concurrency and compatibility evidence where relevant.
- Record command, inspected files/revision, exit result and unique test count. Reuse a worker's valid results; rerun only checks invalidated by a relevant edit, input/configuration change or failure. Deduplicate overlapping test totals.
- Do not add tests for Markdown, cosmetic changes or assertions that merely mirror implementation. Reuse sufficient existing coverage; add focused regressions where changed behavior needs proof. Never format the whole repository for scoped work.
- Separate static/unit evidence from browser, database and provider evidence. A blocked or unrun check is not PASS; name the exact blocker while completing independent authorized work.

## Finish

Complete the approved outcome, necessary callers/contracts and applicable checks, then report changed behavior, actual results and remaining gaps. Update existing tracking once when used; do not add unrelated polish, a fresh audit, graph refresh or duplicate report after verification. Audit deliverables retain the [project evidence standard](strict-audit-mode.md).
