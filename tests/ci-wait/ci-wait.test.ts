import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CI_WAIT = resolve(import.meta.dir, "../../exact_dot_bin/executable_ci-wait");
const ORIGIN = "raisedadead/demo";
const PARENT = "upstream/demo";

let root: string;
let repo: string;
let stub: string;
let sha: string;

const GH = `#!/bin/sh
echo "$*" >> "$STUB/calls"
if [ -f "$STUB/gh-fail" ]; then echo "something first" >&2; echo "HTTP 401: Bad credentials" >&2; exit 1; fi
case "$1 $2" in
  "repo view") cat "$STUB/repo.json" ;;
  "run list")
    key=$(echo "$4" | tr / _)
    n=$(cat "$STUB/n.$key" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$STUB/n.$key"
    if [ -f "$STUB/runs.$key.$n.json" ]; then cat "$STUB/runs.$key.$n.json"
    elif [ -f "$STUB/runs.$key.json" ]; then cat "$STUB/runs.$key.json"
    else echo "[]"; fi ;;
  "run view")
    case "$*" in *--json*)
      key="$3"
      n=$(cat "$STUB/v.$key" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$STUB/v.$key"
      if [ -f "$STUB/view.$key.$n.json" ]; then cat "$STUB/view.$key.$n.json"
      elif [ -f "$STUB/view.$key.json" ]; then cat "$STUB/view.$key.json"
      else echo "could not find any workflow run" >&2; exit 1; fi
      exit 0 ;;
    esac
    if [ -f "$STUB/log.$3" ]; then cat "$STUB/log.$3"; else echo "log not found" >&2; exit 1; fi ;;
  *) echo "unknown gh call: $*" >&2; exit 1 ;;
esac
`;

const gitEnv = () => ({
  PATH: process.env.PATH ?? "",
  HOME: root,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
});

const git = (...args: string[]) => {
  const proc = Bun.spawnSync(["git", "-C", repo, ...args], { env: gitEnv() });
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${proc.stderr.toString()}`);
  return proc.stdout.toString().trim();
};

const run = (args: string[] = [], env: Record<string, string> = {}) => {
  const proc = Bun.spawnSync([process.execPath, CI_WAIT, ...args], {
    cwd: repo,
    env: {
      ...gitEnv(),
      PATH: `${stub}/bin:${process.env.PATH ?? ""}`,
      STUB: stub,
      CI_WAIT_POLL_MS: "10",
      CI_WAIT_APPEAR_MS: "0",
      CI_WAIT_LIMIT_MS: "200",
      ...env,
    },
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

const put = (name: string, value: unknown) => writeFileSync(join(stub, name), typeof value === "string" ? value : JSON.stringify(value));
const runs = (owner: string, list: unknown[], call?: number) => put(`runs.${owner.replace("/", "_")}${call ? `.${call}` : ""}.json`, list);
const calls = () => readFileSync(join(stub, "calls"), "utf8");

let ids = 0;
const ghRun = (fields: Record<string, unknown> = {}) => {
  const id = ++ids;
  return {
    databaseId: id,
    name: `job ${id}`,
    workflowName: `wf ${id}`,
    event: "push",
    status: "completed",
    conclusion: "success",
    createdAt: `2026-11-30T10:00:0${id % 10}Z`,
    url: `https://github.com/${ORIGIN}/actions/runs/${id}`,
    ...fields,
  };
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ci-wait-"));
  repo = join(root, "repo");
  stub = join(root, "stub");
  mkdirSync(join(stub, "bin"), { recursive: true });
  writeFileSync(join(stub, "bin/gh"), GH);
  chmodSync(join(stub, "bin/gh"), 0o755);
  mkdirSync(repo);
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "--no-gpg-sign", "-m", "one");
  git("remote", "add", "origin", `git@github.com:${ORIGIN}.git`);
  sha = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/main", sha);
  put("repo.json", { parent: null });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("all runs green exits 0 with OK and the run count", () => {
  runs(ORIGIN, [ghRun(), ghRun({ conclusion: "skipped" }), ghRun({ conclusion: "neutral" })]);
  const { code, out } = run();
  expect(code).toBe(0);
  expect(out.split("\n")[0]).toBe("OK: 3 runs");
});

test("the short sha argument is resolved to the full sha before gh is called", () => {
  runs(ORIGIN, [ghRun()]);
  const { code } = run([repo, sha.slice(0, 7)]);
  expect(code).toBe(0);
  expect(calls()).toContain(`--commit ${sha}`);
});

test("a commit with no runs after the first-run window exits 0 with NONE", () => {
  const { code, out } = run([], { CI_WAIT_APPEAR_MS: "30" });
  expect(code).toBe(0);
  expect(out).toStartWith(`NONE: no runs for ${sha}`);
});

test("a commit on no remote branch exits 1", () => {
  git("update-ref", "-d", "refs/remotes/origin/main");
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out).toStartWith(`not pushed: ${sha}`);
});

test("a sha that does not resolve exits 1", () => {
  const { code, out } = run([repo, "deadbeef"]);
  expect(code).toBe(1);
  expect(out).toStartWith("not a commit: deadbeef");
});

test("a run that waits for an approval exits 4 with its url, before the first-run window ends", () => {
  const held = ghRun({ status: "waiting", conclusion: "" });
  runs(ORIGIN, [ghRun({ status: "in_progress", conclusion: "" }), held]);
  const { code, out } = run([], { CI_WAIT_APPEAR_MS: "60000" });
  expect(code).toBe(4);
  expect(out).toStartWith(`APPROVE: ${held.url}`);
});

test("a completed run with conclusion action_required exits 4", () => {
  const held = ghRun({ conclusion: "action_required" });
  runs(ORIGIN, [held]);
  const { code, out } = run();
  expect(code).toBe(4);
  expect(out).toStartWith(`APPROVE: ${held.url}`);
});

test("a failed run with a network-shaped log exits 1 and names the rerun command", () => {
  const failed = ghRun({ conclusion: "failure" });
  runs(ORIGIN, [ghRun(), failed]);
  put(`log.${failed.databaseId}`, "step\nError: read ECONNRESET\n");
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out.split("\n")[0]).toBe(`NETWORK: ${failed.name} ${failed.url}; rerun once: gh run rerun ${failed.databaseId} -R ${ORIGIN} --failed`);
});

test("a failed run for any other reason exits 1 with FAIL, its name and url, one line per run", () => {
  const one = ghRun({ conclusion: "failure" });
  const two = ghRun({ conclusion: "timed_out" });
  runs(ORIGIN, [one, two]);
  put(`log.${one.databaseId}`, "expect(received).toBe(expected)\n");
  put(`log.${two.databaseId}`, "The job exceeded the maximum time\n");
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out.trim().split("\n")).toEqual([`FAIL: ${one.name} ${one.url}`, `FAIL: ${two.name} ${two.url}`]);
});

test("a failed run with no log still reports FAIL, not a gh error", () => {
  const failed = ghRun({ conclusion: "startup_failure" });
  runs(ORIGIN, [failed]);
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out).toStartWith(`FAIL: ${failed.name} ${failed.url}`);
});

test("runs still going after the time limit exit 3 with their names", () => {
  runs(ORIGIN, [ghRun({ name: "build", status: "in_progress", conclusion: "" }), ghRun({ name: "lint" })]);
  const { code, out } = run([], { CI_WAIT_LIMIT_MS: "50" });
  expect(code).toBe(3);
  expect(out).toStartWith("RUNNING: build");
});

test("a failed gh call exits 2 with gh's last error line", () => {
  put("gh-fail", "");
  const { code, out } = run();
  expect(code).toBe(2);
  expect(out).toStartWith("GH: HTTP 401: Bad credentials");
});

test("scheduled and other non-push runs on the commit are left out", () => {
  runs(ORIGIN, [ghRun(), ghRun({ event: "schedule", conclusion: "failure" }), ghRun({ event: "workflow_dispatch", conclusion: "failure" })]);
  const { code, out } = run();
  expect(code).toBe(0);
  expect(out).toStartWith("OK: 1 runs");
});

test("a cancelled run that a newer run of the same workflow replaced is left out", () => {
  runs(ORIGIN, [
    ghRun({ workflowName: "CI", conclusion: "cancelled", createdAt: "2026-11-30T10:00:00Z" }),
    ghRun({ workflowName: "CI", conclusion: "success", createdAt: "2026-11-30T10:05:00Z" }),
  ]);
  const { code, out } = run();
  expect(code).toBe(0);
  expect(out).toStartWith("OK: 1 runs");
});

test("a cancelled run with no newer run counts as failed", () => {
  const cancelled = ghRun({ workflowName: "CI", conclusion: "cancelled" });
  runs(ORIGIN, [cancelled]);
  put(`log.${cancelled.databaseId}`, "cancelled\n");
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out).toStartWith(`FAIL: ${cancelled.name}`);
});

for (const other of [{ workflowName: "Lint" }, { event: "pull_request" }]) {
  test(`a cancelled run stays when the newer run differs in ${Object.keys(other)[0]}`, () => {
    const cancelled = ghRun({ workflowName: "CI", event: "push", conclusion: "cancelled", createdAt: "2026-11-30T10:00:00Z" });
    runs(ORIGIN, [cancelled, ghRun({ workflowName: "CI", event: "push", createdAt: "2026-11-30T10:05:00Z", ...other })]);
    put(`log.${cancelled.databaseId}`, "cancelled\n");
    const { code, out } = run();
    expect(code).toBe(1);
    expect(out).toStartWith(`FAIL: ${cancelled.name}`);
  });
}

test("a cancelled run stays when the newer run of the same workflow is in the parent repo", () => {
  put("repo.json", { parent: { name: "demo", owner: { login: "upstream" } } });
  const cancelled = ghRun({ workflowName: "CI", conclusion: "cancelled", createdAt: "2026-11-30T10:00:00Z" });
  runs(ORIGIN, [cancelled]);
  runs(PARENT, [ghRun({ workflowName: "CI", createdAt: "2026-11-30T10:05:00Z" })]);
  put(`log.${cancelled.databaseId}`, "cancelled\n");
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out).toStartWith(`FAIL: ${cancelled.name}`);
});

test("a fork watches the runs of its parent too", () => {
  put("repo.json", { parent: { name: "demo", owner: { login: "upstream" } } });
  runs(ORIGIN, [ghRun()]);
  const pr = ghRun({ event: "pull_request", conclusion: "failure", url: `https://github.com/${PARENT}/actions/runs/99` });
  runs(PARENT, [pr]);
  put(`log.${pr.databaseId}`, "fatal: Could not resolve host: github.com\n");
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out).toStartWith(`NETWORK: ${pr.name} ${pr.url}; rerun once: gh run rerun ${pr.databaseId} -R ${PARENT} --failed`);
});

test("no verdict before the first-run window ends: a slow workflow that shows later counts", () => {
  const late = ghRun({ conclusion: "failure" });
  const early = ghRun();
  runs(ORIGIN, [early], 1);
  runs(ORIGIN, [early, late]);
  put(`log.${late.databaseId}`, "boom\n");
  const { code, out } = run([], { CI_WAIT_APPEAR_MS: "40" });
  expect(code).toBe(1);
  expect(out).toStartWith(`FAIL: ${late.name}`);
});

for (const flag of ["--help", "-h"]) {
  test(`${flag} prints the usage, the result words and the exit codes, and exits 0`, () => {
    const { code, out } = run([flag]);
    expect(code).toBe(0);
    expect(out).toContain("usage: ci-wait");
    expect(out).toContain("--run");
    for (const word of ["OK", "NONE", "FAIL", "NETWORK", "APPROVE", "GH", "RUNNING"]) expect(out).toContain(word);
    for (const exit of ["0", "1", "2", "3", "4"]) expect(out).toMatch(new RegExp(`^\\s*${exit}\\s`, "m"));
  });
}

test("an unknown option exits 1 with one line and no stack trace", () => {
  const { code, out, err } = run(["--bogus"]);
  expect(code).toBe(1);
  expect(out.trim().split("\n")).toHaveLength(1);
  expect(out).toContain("--bogus");
  expect(err).toBe("");
});

test("a folder that does not exist exits 1 with one line and no stack trace", () => {
  const { code, out, err } = run([join(root, "nope")]);
  expect(code).toBe(1);
  expect(out.trim().split("\n")).toHaveLength(1);
  expect(out).toContain("nope");
  expect(err).toBe("");
});

const view = (run: { databaseId: number }, call?: number) => put(`view.${run.databaseId}${call ? `.${call}` : ""}.json`, run);

test("--run watches the given runs whatever their event and ignores the commit", () => {
  const deploy = ghRun({ event: "workflow_dispatch" });
  const other = ghRun({ event: "workflow_dispatch" });
  view(deploy);
  view(other);
  git("update-ref", "-d", "refs/remotes/origin/main");
  const { code, out } = run(["--run", `${deploy.databaseId},${other.databaseId}`]);
  expect(code).toBe(0);
  expect(out).toStartWith("OK: 2 runs");
  const log = calls();
  expect(log).toContain(`run view ${deploy.databaseId} -R ${ORIGIN} --json`);
  expect(log).not.toContain("run list");
  expect(log).not.toContain("repo view");
});

test("--run waits for a run that is still going, then reads its conclusion", () => {
  const going = ghRun({ event: "workflow_dispatch", status: "in_progress", conclusion: "" });
  view(going, 1);
  view(going, 2);
  put(`view.${going.databaseId}.json`, { ...going, status: "completed", conclusion: "failure" });
  put(`log.${going.databaseId}`, "boom\n");
  const { code, out } = run(["--run", String(going.databaseId)], { CI_WAIT_APPEAR_MS: "60000", CI_WAIT_LIMIT_MS: "2000" });
  expect(code).toBe(1);
  expect(out).toStartWith(`FAIL: ${going.name} ${going.url}`);
});

test("--run with a run that waits for an approval exits 4", () => {
  const held = ghRun({ event: "workflow_dispatch", status: "waiting", conclusion: "" });
  view(held);
  const { code, out } = run(["--run", String(held.databaseId)]);
  expect(code).toBe(4);
  expect(out).toStartWith(`APPROVE: ${held.url}`);
});

test("--run counts a cancelled run as failed", () => {
  const cancelled = ghRun({ event: "workflow_dispatch", conclusion: "cancelled" });
  view(cancelled);
  const { code, out } = run(["--run", String(cancelled.databaseId)]);
  expect(code).toBe(1);
  expect(out).toStartWith(`FAIL: ${cancelled.name}`);
});

test("--run names a network failure with its rerun command", () => {
  const failed = ghRun({ event: "workflow_dispatch", conclusion: "failure" });
  view(failed);
  put(`log.${failed.databaseId}`, "Error: read ECONNRESET\n");
  const { code, out } = run(["--run", String(failed.databaseId)]);
  expect(code).toBe(1);
  expect(out).toStartWith(`NETWORK: ${failed.name} ${failed.url}; rerun once: gh run rerun ${failed.databaseId} -R ${ORIGIN} --failed`);
});

test("--run past the time limit exits 3 with the names of the runs still going", () => {
  const going = ghRun({ name: "deploy", event: "workflow_dispatch", status: "in_progress", conclusion: "" });
  view(going);
  const { code, out } = run(["--run", String(going.databaseId)], { CI_WAIT_LIMIT_MS: "50" });
  expect(code).toBe(3);
  expect(out).toStartWith("RUNNING: deploy");
});

test("--run with a failed gh call exits 2", () => {
  const { code, out } = run(["--run", "12345"]);
  expect(code).toBe(2);
  expect(out).toStartWith("GH:");
});

for (const bad of ["abc", "12,x", "12,,13", "", "1 2"]) {
  test(`--run with the value ${JSON.stringify(bad)} exits 1 and calls no gh`, () => {
    const { code, out } = run(["--run", bad]);
    expect(code).toBe(1);
    expect(out.trim().split("\n")).toHaveLength(1);
    expect(() => calls()).toThrow();
  });
}

test("--run with no value exits 1", () => {
  const { code, out } = run(["--run"]);
  expect(code).toBe(1);
  expect(out).toContain("--run");
});

test("--run with a second positional exits 1 with one line", () => {
  const { code, out } = run([repo, "--run", "12", "13"]);
  expect(code).toBe(1);
  expect(out.trim().split("\n")).toHaveLength(1);
  expect(() => calls()).toThrow();
});

test("a third positional without --run exits 1 with one line", () => {
  const { code, out } = run([repo, "HEAD", "extra"]);
  expect(code).toBe(1);
  expect(out.trim().split("\n")).toHaveLength(1);
  expect(out).toContain("extra");
});

test("a repeated --run exits 1 with one line", () => {
  const { code, out } = run(["--run", "12", "--run", "13"]);
  expect(code).toBe(1);
  expect(out.trim().split("\n")).toHaveLength(1);
  expect(() => calls()).toThrow();
});
