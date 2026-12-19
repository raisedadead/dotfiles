import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const RIG_WORKTREE = resolve(import.meta.dir, "../../exact_dot_bin/executable_rig-worktree");
const SESSION = "abc123ff-0000-4000-8000-000000000000";
const NAME = "feat/cc-abc123-land";

let root: string;
let repo: string;
let stub: string;

const WT = `#!/bin/sh
echo "$*" >> "$STUB/calls"
if [ -f "$STUB/wt-fail" ]; then echo "starting"; echo "✗ Branch already checked out elsewhere" >&2; exit 1; fi
[ "$1" = "-C" ] || { echo "no -C" >&2; exit 1; }
dir="$2"; shift 2
[ "$1" = "switch" ] || { echo "not switch" >&2; exit 1; }
shift
create=""; base=""; branch=""
while [ $# -gt 0 ]; do
  case "$1" in
    --create) create=1 ;;
    --base) base="$2"; shift ;;
    --no-cd) ;;
    *) branch="$1" ;;
  esac
  shift
done
path="$STUB/trees/$(echo "$branch" | tr / -)"
mkdir -p "$STUB/trees"
if [ -n "$create" ]; then git -C "$dir" worktree add -q -b "$branch" "$path" $base
else git -C "$dir" worktree add -q "$path" "$branch"; fi
`;

const gitEnv = () => ({
  PATH: process.env.PATH ?? "",
  HOME: root,
  GIT_CONFIG_GLOBAL: join(root, "gitconfig"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
});

const git = (dir: string, ...args: string[]) => {
  const proc = Bun.spawnSync(["git", "-C", dir, ...args], { env: gitEnv() });
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${proc.stderr.toString()}`);
  return proc.stdout.toString().trim();
};

const init = (dir: string, branch = "main") => {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", branch);
  git(dir, "commit", "-q", "--allow-empty", "--no-gpg-sign", "-m", "one");
};

const run = (args: string[], env: Record<string, string> = { CLAUDE_CODE_SESSION_ID: SESSION }, cwd = repo) => {
  const proc = Bun.spawnSync([process.execPath, RIG_WORKTREE, ...args], {
    cwd,
    env: { ...gitEnv(), PATH: `${stub}/bin:${process.env.PATH ?? ""}`, STUB: stub, ...env },
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

const calls = () => (existsSync(join(stub, "calls")) ? readFileSync(join(stub, "calls"), "utf8") : "");
const tree = (branch: string) => join(realpathSync(stub), "trees", branch.replace(/\//g, "-"));

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rig-worktree-")));
  writeFileSync(join(root, "gitconfig"), '[protocol "file"]\n\tallow = always\n');
  repo = join(root, "repo");
  stub = join(root, "stub");
  mkdirSync(join(stub, "bin"), { recursive: true });
  writeFileSync(join(stub, "bin/wt"), WT);
  chmodSync(join(stub, "bin/wt"), 0o755);
  init(repo);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a new job makes the branch from the session id and prints the new path", () => {
  const { code, out } = run(["feat", "land"]);
  expect(code).toBe(0);
  expect(out.trim()).toBe(tree(NAME));
  expect(calls().trim()).toBe(`-C ${repo} switch --create ${NAME} --no-cd`);
  expect(git(tree(NAME), "branch", "--show-current")).toBe(NAME);
});

test("--repo and --base pass to wt", () => {
  git(repo, "branch", "dev");
  const { code } = run(["fix", "guard", "--repo", repo, "--base", "dev"], undefined, root);
  expect(code).toBe(0);
  expect(calls().trim()).toBe(`-C ${repo} switch --create fix/cc-abc123-guard --no-cd --base dev`);
});

test("a branch that already has a worktree prints its path and runs no wt", () => {
  const path = join(root, "existing");
  git(repo, "worktree", "add", "-q", "-b", NAME, path);
  const { code, out } = run(["feat", "land"]);
  expect(code).toBe(0);
  expect(out.trim()).toBe(realpathSync(path));
  expect(calls()).toBe("");
});

test("a branch with no worktree gets a worktree, not a new branch", () => {
  git(repo, "branch", NAME);
  const { code, out } = run(["feat", "land"]);
  expect(code).toBe(0);
  expect(calls().trim()).toBe(`-C ${repo} switch ${NAME} --no-cd`);
  expect(out.trim()).toBe(tree(NAME));
});

test("the job steps page prints below the path, for a new, a reused and a checked-out branch", () => {
  mkdirSync(join(root, ".agents"));
  writeFileSync(join(root, ".agents/JOB.md"), "Job steps:\n- Review.\n");
  const steps = "Job steps:\n- Review.\n";
  expect(run(["feat", "land"]).out).toBe(`${tree(NAME)}\n\n${steps}`);
  expect(run(["feat", "land"]).out).toBe(`${tree(NAME)}\n\n${steps}`);
  git(repo, "branch", "fix/cc-abc123-old");
  const old = run(["fix", "old"]);
  expect(old.code).toBe(0);
  expect(old.out).toBe(`${tree("fix/cc-abc123-old")}\n\n${steps}`);
});

test("a failure prints no job steps", () => {
  mkdirSync(join(root, ".agents"));
  writeFileSync(join(root, ".agents/JOB.md"), "Job steps:\n");
  writeFileSync(join(stub, "wt-fail"), "");
  const { code, out } = run(["feat", "land"]);
  expect(code).toBe(1);
  expect(out).not.toContain("Job steps");
});

test("no CLAUDE_CODE_SESSION_ID exits 1", () => {
  const { code, out } = run(["feat", "land"], {});
  expect(code).toBe(1);
  expect(out).toStartWith("no CLAUDE_CODE_SESSION_ID");
  expect(calls()).toBe("");
});

test("a type or a topic outside the name rule exits 1", () => {
  for (const args of [["Feat", "land"], ["feat", "land/two"], ["feat", "-land"], ["feat", "land it"], ["feat", ""], ["feat"]]) {
    const { code } = run(args);
    expect(code).toBe(1);
  }
  expect(calls()).toBe("");
});

test("a submodule with no base takes the base from the superproject gitmodules", () => {
  const upstream = join(root, "upstream");
  init(upstream, "dot_claude");
  const superproject = join(root, "super");
  init(superproject);
  git(superproject, "submodule", "add", "-q", "-b", "dot_claude", upstream, "mod");
  const mod = join(superproject, "mod");
  const { code, out } = run(["feat", "land", "--repo", mod]);
  expect(code).toBe(0);
  expect(calls().trim()).toBe(`-C ${mod} switch --create ${NAME} --no-cd --base dot_claude`);
  expect(out.trim()).toBe(tree(NAME));
});

test("a failed wt exits 1 with its last line", () => {
  writeFileSync(join(stub, "wt-fail"), "");
  const { code, out } = run(["feat", "land"]);
  expect(code).toBe(1);
  expect(out).toStartWith("wt: ✗ Branch already checked out elsewhere");
});
