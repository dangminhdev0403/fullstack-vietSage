# Agent Instructions for fullstack-vietSage

The canonical ruleset is [`.agents/AGENTS.md`](.agents/AGENTS.md). Read it and follow its task-specific routes; do not duplicate its rules here.

All agents (Codex, Antigravity and other runners) MUST apply [Efficient Execution and Validation](.agents/rules/zero-waste-validation.md): reuse context, freeze the scoped acceptance criteria, coordinate disjoint ownership, run only necessary checks, and stop when the work is verified.

Before editing watched inputs, starting a local browser check, or integrating changes, follow the shared [runtime coordination](.agents/rules/zero-waste-validation.md#ui-browser-testing-and-hot-reload) and [protected `master` workflow](.agents/rules/zero-waste-validation.md#protected-master-integration).

Audit/review requests also follow [Strict Audit Mode](.agents/rules/strict-audit-mode.md). An authorized fix remains implementation through its scoped validation. Protected operations still require their existing approval.

Agents without global Ponytail settings also read `PONYTAIL.md` before coding.

---

## CODE MODE, TEST MODE and runner prompts

Use the shared [CODE MODE](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/SKILL.md#code-mode) and [TEST MODE](C:/Users/Dangminhdev0403/.agents/skills/focused-execution/SKILL.md#test-mode) profiles for activation, silent execution, low-token browser/test verification, task-sized sub-agents and concise task briefs. This entrypoint does not duplicate execution, reporting or runner lifecycle procedures. Audit-specific evidence requirements remain in Strict Audit Mode and apply to audit deliverables.

