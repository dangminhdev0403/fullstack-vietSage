import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  canDispatchRepair,
  parseFixCallback,
  prepareRepairWorktree,
  repairPrompt,
  verifiedFailure,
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
