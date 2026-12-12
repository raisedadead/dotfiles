import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRATCH_PATH = resolve(import.meta.dir, "../../exact_dot_bin/executable_scratch-path");

let root: string;

const gitEnv = () => ({
  PATH: process.env.PATH ?? "",
  HOME: root,
  GIT_CONFIG_GLOBAL: join(root, "gitconfig"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CEILING_DIRECTORIES: root,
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

const repo = (name: string, ignored: boolean, branch = "main") => {
  const dir = join(root, name);
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", branch);
  if (ignored) writeFileSync(join(dir, ".gitignore"), ".scratchpad/\n");
  writeFileSync(join(dir, "README"), "x\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", "one");
  return dir;
};

const run = (cwd: string) => {
  const proc = Bun.spawnSync([process.execPath, SCRATCH_PATH], { cwd, env: gitEnv() });
  return { code: proc.exitCode, out: proc.stdout.toString().trim() };
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "scratch-path-")));
  writeFileSync(join(root, "gitconfig"), '[protocol "file"]\n\tallow = always\n');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a repo that ignores .scratchpad prints its own .scratchpad", () => {
  const dir = repo("ignored", true);
  mkdirSync(join(dir, "sub"));
  expect(run(join(dir, "sub"))).toEqual({ code: 0, out: `${dir}/.scratchpad` });
});

test("a repo that does not ignore .scratchpad prints ~/.scratchpad", () => {
  expect(run(repo("plain", false))).toEqual({ code: 0, out: `${root}/.scratchpad` });
});

test("a linked worktree prints the main checkout's .scratchpad", () => {
  const dir = repo("main", true);
  const tree = join(root, "tree");
  git(dir, "worktree", "add", "-q", "-b", "lane", tree);
  expect(run(tree)).toEqual({ code: 0, out: `${dir}/.scratchpad` });
});

test("a submodule whose git dir is under .git/modules prints its own top, never a path under .git", () => {
  const upstream = repo("upstream", true, "sub");
  const sup = repo("super", true);
  git(sup, "submodule", "add", "-q", "-b", "sub", upstream, "mod");
  expect(run(join(sup, "mod"))).toEqual({ code: 0, out: `${sup}/mod/.scratchpad` });
});

test("a linked worktree of a submodule, whose first worktree line is under .git, prints its own top", () => {
  const upstream = repo("upstream", true, "sub");
  const sup = repo("super", true);
  git(sup, "submodule", "add", "-q", "-b", "sub", upstream, "mod");
  const tree = join(root, "modtree");
  git(join(sup, "mod"), "worktree", "add", "-q", "-b", "lane", tree);
  expect(git(tree, "worktree", "list", "--porcelain").split("\n")[0]).toContain("/.git/");
  expect(run(tree)).toEqual({ code: 0, out: `${tree}/.scratchpad` });
});

test("outside a repo prints ~/.scratchpad", () => {
  const dir = join(root, "loose");
  mkdirSync(dir);
  expect(run(dir)).toEqual({ code: 0, out: `${root}/.scratchpad` });
});
