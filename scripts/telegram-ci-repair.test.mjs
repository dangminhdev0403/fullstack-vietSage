import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  MAX_AUTO_FIX_ATTEMPTS,
  canDispatchRepair,
  evaluateAutoFixStep,
  parseFixCallback,
  prepareRepairWorktree,
  repairPrompt,
  resolveCodexExe,
  selectAutoFixCandidate,
  verifiedFailure,
  repairJobs,
  parseRepairResult,
  verifiedRepairDeployment,
} from "./telegram-ci-repair.mjs";

const sha = "a".repeat(40);
const repo = "owner/project";
const run = {
  id: 42,
  path: ".github/workflows/ci-gate.yml",
  event: "push",
  status: "completed",
  conclusion: "failure",
  head_repository: { full_name: repo },
  head_branch: "master",
  head_sha: sha,
  run_attempt: 2,
};

test("old alert opens Antigravity and new alert opens Codex", () => {
  assert.deepEqual(parseFixCallback("fix_run:42:ci"), { runId: "42", kind: "ci", runner: "antigravity" });
  assert.deepEqual(parseFixCallback("fix_run:42:deploy:codex"), { runId: "42", kind: "deploy", runner: "codex" });
  for (const data of ["fix_run:42:ci:other", "fix_run:42:chat", "fix_run:42:ci:codex:extra"]) {
    assert.equal(parseFixCallback(data), null);
  }
});

test("automatic repair carries one persisted budget and explicit deployment authorization", () => {
  const repair = { id: "a".repeat(16), version: 2, automatic: true, repairRound: 1,
    branch: "master", workspace: "wt", bridgeScript: "C:/bridge/scripts/bridge.mjs" };
  const local = repairPrompt(repair, repo);
  assert.match(local, /--repair-round a{16} 2/);
  assert.match(local, /--repair-check a{16} 2/);
  assert.match(local, /Do not push, create PRs, merge, rerun Actions or deploy/);
  const full = repairPrompt({ ...repair, deliveryAuthorized: true }, repo);
  assert.match(full, /explicitly authorized repair through production deployment/);
  assert.match(full, /actual MERGED SHA/);
  assert.match(full, /continue until success/);
  assert.doesNotMatch(full, /Do not commit, push, open a PR, deploy/);
  assert.deepEqual(parseRepairResult('Done\nREPAIR_RESULT {"status":"ready"}'), { text: "Done", result: { status: "ready" } });
  for (const line of ['null', '{"status":"invented"}', '{broken}']) {
    assert.equal(parseRepairResult(`Done\nREPAIR_RESULT ${line}`).result, null);
  }
});

test("Local CI uses actual workflow scope selectors, including compose-only repairs", async () => {
  const workflow = await readFile(new URL("../.github/workflows/ci-gate.yml", import.meta.url), "utf8");
  assert.deepEqual(repairJobs(workflow, ["scripts/telegram-ci-repair.mjs"]), ["changes", "compose"]);
  assert.deepEqual(repairJobs(workflow, [".github/workflows/deploy-prod.yml"]), ["changes", "compose"]);
  assert.deepEqual(repairJobs(workflow, ["docs/DEPLOYMENT.md"]), ["changes"]);
  assert.deepEqual(repairJobs(workflow, ["frontends/front-end-vietsage/src/app/page.tsx"]), ["changes", "frontend"]);
  assert.deepEqual(repairJobs(workflow, ["services/auth-service/docs/README.md"]), ["changes"]);
  assert.deepEqual(repairJobs(workflow, ["shared/api-contract/openapi/v1/openapi.json"]),
    ["changes", "auth-service", "frontend", "api-contract"]);
  assert.throws(() => repairJobs("broken workflow", ["x"]), /Không đọc được scope/);
});

test("deploy success requires merged repair, successful rollout and actual deployed SHA", () => {
  const deployed = "b".repeat(40);
  const session = { verifiedSha: sha, fixBranch: "fix/telegram-42", branch: "master" };
  const result = { sha: deployed };
  const pr = { state: "MERGED", headRefOid: sha, headRefName: session.fixBranch,
    baseRefName: "master", mergeCommit: { oid: deployed } };
  // The workflow revision may differ from the actual target recorded by the deployment.
  const run = { path: ".github/workflows/deploy-prod.yml", head_sha: "c".repeat(40),
    head_repository: { full_name: repo }, event: "workflow_run", status: "completed", conclusion: "success" };
  const jobs = { jobs: [{ conclusion: "success", steps: [{ name: "Deploy on VPS", conclusion: "success" }] }] };
  const logs = `=== Deployment succeeded at ${deployed} ===`;
  assert.equal(verifiedRepairDeployment(session, result, pr, run, jobs, logs, repo), true);
  assert.equal(verifiedRepairDeployment(session, result, pr, { ...run, event: "workflow_dispatch" }, jobs, logs, repo), true);
  for (const [candidate, candidateJobs, candidateLogs] of [
    [{ ...pr, state: "OPEN" }, jobs, logs], [{ ...pr, headRefOid: "d".repeat(40) }, jobs, logs],
    [pr, { jobs: [] }, logs], [pr, jobs, `=== Deployment succeeded at ${sha} ===`],
  ]) assert.equal(Boolean(verifiedRepairDeployment(session, result, candidate, run, candidateJobs, candidateLogs, repo)), false);
});

test("a group member must be in the repair allowlist", () => {
  const group = { id: -1001, type: "supergroup" };
  assert.equal(canDispatchRepair(group, "25", new Set()), false);
  assert.equal(canDispatchRepair(group, "25", new Set(["25"])), true);
  assert.equal(canDispatchRepair({ id: 25, type: "private" }, "25", new Set()), true);
  assert.equal(canDispatchRepair(group, "", new Set(["25"])), false);
});

test("a verified failure is bound to the repo, workflow, ref, SHA and current attempt", () => {
  const repair = verifiedFailure(run, repo, "42", "ci");
  assert.deepEqual(repair, { runId: "42", kind: "ci", sha, branch: "master", attempt: 2, event: "push" });
  assert.equal(verifiedFailure(run, repo, "42", "deploy"), null);
  for (const fields of [
    { id: 43 },
    { event: "pull_request" },
    { status: "in_progress" },
    { conclusion: "success" },
    { head_repository: { full_name: "fork/project" } },
    { head_branch: "feature" },
    { head_sha: "abc" },
    { run_attempt: 0 },
    { path: ".github/workflows/other.yml" },
  ]) {
    assert.equal(verifiedFailure({ ...run, ...fields }, repo, "42", "ci"), null);
  }
  const deploy = { ...run, path: ".github/workflows/deploy-prod.yml", event: "workflow_dispatch" };
  assert.equal(verifiedFailure(deploy, repo, "42").kind, "deploy");
  const prompt = repairPrompt({ ...repair, workspace: "path to a separate worktree" }, repo);
  assert.ok(prompt.startsWith("CI FAILURE FIX — SIÊU RÀ SOÁT + CODE MODE."));
  assert.match(prompt, /--attempt 2 --log-failed/);
  assert.match(prompt, /already authorizes local edits and tests/);
  assert.match(prompt, /Do not commit, push, open a PR, deploy/);
  assert.match(prompt, /path to a separate worktree/);
  assert.match(prompt, /Kết luận:/);
  assert.match(prompt, /contextual action buttons/);
});

test("isolated repair uses the current upstream base and leaves the dirty checkout intact", async () => {
  const sandbox = await mkdtemp(path.join(tmpdir(), "vietsage-ci-worktree-test-"));
  const previousHome = process.env.HOME;
  const previousProfile = process.env.USERPROFILE;
  const seed = path.join(sandbox, "seed");
  const primary = path.join(sandbox, "primary");
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  process.env.HOME = sandbox;
  process.env.USERPROFILE = sandbox;
  try {
    assert.equal(homedir(), sandbox);
    await mkdir(seed);
    git(seed, "init", "-b", "master");
    git(seed, "config", "user.name", "Fixture");
    git(seed, "config", "user.email", "fixture@example.invalid");
    await writeFile(path.join(seed, "fixture.txt"), "first\n");
    git(seed, "add", "fixture.txt");
    git(seed, "commit", "-m", "fixture initial state");
    const failedSha = git(seed, "rev-parse", "HEAD");
    git(sandbox, "clone", "--no-local", seed, primary);
    await writeFile(path.join(primary, "fixture.txt"), "local edits\n");
    await writeFile(path.join(seed, "fixture.txt"), "newer upstream\n");
    git(seed, "commit", "-am", "fixture newer upstream");

    const execCmd = async (command, args) => {
      assert.equal(command, "git");
      try {
        return { ok: true, stdout: git(primary, ...args) };
      } catch {
        return { ok: false };
      }
    };
    const workspace = await prepareRepairWorktree(
      primary, { runId: "42", attempt: 2, sha: failedSha, branch: "master" }, execCmd,
    );
    assert.match(git(workspace, "branch", "--show-current"), /^fix\/telegram-run-42-2-/);
    assert.equal(git(workspace, "rev-parse", "HEAD"), git(seed, "rev-parse", "HEAD"));
    assert.equal(await readFile(path.join(primary, "fixture.txt"), "utf8"), "local edits\n");
    assert.match(await readFile(path.join(workspace, "fixture.txt"), "utf8"), /^newer upstream\r?\n$/);
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = previousProfile;
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("selectAutoFixCandidate picks only recent unseen verified CI/Deploy failures", () => {
  const now = Date.parse("2026-12-17T03:00:00Z");
  const recent = { ...run, id: 101, updated_at: "2026-12-17T02:55:00Z" };
  const old = { ...run, id: 102, updated_at: "2026-12-17T01:00:00Z" };
  const deployFail = {
    ...run,
    id: 103,
    path: ".github/workflows/deploy-prod.yml",
    event: "workflow_run",
    updated_at: "2026-12-17T02:58:00Z",
  };

  assert.equal(selectAutoFixCandidate([old], repo, new Set(), { nowMs: now }), null);
  assert.equal(selectAutoFixCandidate([recent], repo, new Set(["101:2"]), { nowMs: now }), null);
  const picked = selectAutoFixCandidate([recent, deployFail], repo, new Set(["101:2"]), { nowMs: now });
  assert.equal(picked?.runId, "103");
  assert.equal(picked?.kind, "deploy");
  assert.equal(picked?.key, "103:2");
});

test("evaluateAutoFixStep retries up to 3 attempts then stops with exhausted error", () => {
  assert.equal(MAX_AUTO_FIX_ATTEMPTS, 3);
  assert.equal(
    evaluateAutoFixStep({ autoFixAttempt: 1 }, { phase: "agent_done", clean: true, ahead: false }).action,
    "stop_resolved",
  );
  assert.equal(
    evaluateAutoFixStep({ autoFixAttempt: 1 }, { phase: "agent_done", clean: false, ahead: false }).action,
    "verify_and_publish",
  );
  const r1 = evaluateAutoFixStep({ autoFixAttempt: 1 }, { phase: "preflight_failed", failedSteps: ["tsc"] });
  assert.deepEqual(r1, { action: "retry", attempt: 1, nextAttempt: 2, maxAttempts: 3, failedSteps: ["tsc"] });

  const r2 = evaluateAutoFixStep({ autoFixAttempt: 2 }, { phase: "pr_ci_failed", failedSteps: ["CI Gate"] });
  assert.deepEqual(r2, { action: "retry", attempt: 2, nextAttempt: 3, maxAttempts: 3, failedSteps: ["CI Gate"] });

  const r3 = evaluateAutoFixStep({ autoFixAttempt: 3 }, { phase: "pr_ci_failed", failedSteps: ["CI Gate"] });
  assert.deepEqual(r3, { action: "stop_exhausted", attempt: 3, maxAttempts: 3, failedSteps: ["CI Gate"] });

  assert.equal(evaluateAutoFixStep({ autoFixAttempt: 2 }, { phase: "pr_merged" }).action, "stop_success");
});

test("resolveCodexExe resolves explicit path, env, and Windows Codex install locations", () => {
  assert.equal(resolveCodexExe("C:\\custom\\codex.exe", { platform: "win32", exists: () => false }), "C:\\custom\\codex.exe");
  assert.equal(resolveCodexExe("", { platform: "win32", env: { CODEX_EXE: "C:\\env\\codex.exe" }, exists: () => false }), "C:\\env\\codex.exe");
  const expectedSandbox = path.join("C:\\Users\\Demo", ".codex", ".sandbox-bin", "codex.exe");
  assert.equal(
    resolveCodexExe("", {
      platform: "win32",
      home: "C:\\Users\\Demo",
      env: {},
      exists: (p) => p === expectedSandbox,
    }),
    expectedSandbox,
  );
  assert.equal(resolveCodexExe("", { platform: "linux", env: {}, exists: () => false }), "codex");
});
