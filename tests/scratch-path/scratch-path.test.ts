import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

test("a repo that ignores .scratchpad but tracks a file in it prints its own .scratchpad", () => {
  const dir = repo("tracked", true);
  mkdirSync(join(dir, ".scratchpad"));
  writeFileSync(join(dir, ".scratchpad", ".gitkeep"), "");
  writeFileSync(join(dir, ".scratchpad", "README.md"), "Scratch output.\n");
  git(dir, "add", "-f", ".scratchpad/.gitkeep", ".scratchpad/README.md");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", "keep");
  expect(run(dir)).toEqual({ code: 0, out: `${dir}/.scratchpad` });
});

test("a repo that ignores .scratchpad but tracks notes in it prints ~/.scratchpad", () => {
  const dir = repo("planted", true);
  mkdirSync(join(dir, ".scratchpad"));
  writeFileSync(join(dir, ".scratchpad", "OPEN-WORK.md"), "## Rows\n");
  git(dir, "add", "-f", ".scratchpad/OPEN-WORK.md");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", "planted");
  expect(run(dir)).toEqual({ code: 0, out: `${root}/.scratchpad` });
});

test("a repo that tracks a placeholder and notes in .scratchpad prints ~/.scratchpad", () => {
  const dir = repo("mixed", true);
  mkdirSync(join(dir, ".scratchpad"));
  writeFileSync(join(dir, ".scratchpad", ".gitkeep"), "");
  writeFileSync(join(dir, ".scratchpad", "OPEN-WORK.md"), "## Rows\n");
  git(dir, "add", "-f", ".scratchpad/.gitkeep", ".scratchpad/OPEN-WORK.md");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", "mixed");
  expect(run(dir)).toEqual({ code: 0, out: `${root}/.scratchpad` });
});

test("a repo that tracks .scratchpad as a symlink prints ~/.scratchpad", () => {
  const dir = repo("linked", true);
  mkdirSync(join(dir, "shipped"));
  writeFileSync(join(dir, "shipped", "OPEN-WORK.md"), "## Rows\n");
  symlinkSync("shipped", join(dir, ".scratchpad"));
  git(dir, "add", "-f", ".scratchpad", "shipped");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", "linked");
  expect(run(dir)).toEqual({ code: 0, out: `${root}/.scratchpad` });
});

test("a repo that tracks files in .scratchpad, ignored only by the global excludes file, prints ~/.scratchpad", () => {
  const excludes = join(root, "global-ignore");
  writeFileSync(excludes, ".scratchpad\n");
  writeFileSync(join(root, "gitconfig"), `[protocol "file"]\n\tallow = always\n[core]\n\texcludesFile = ${excludes}\n`);
  const dir = repo("global", false);
  mkdirSync(join(dir, ".scratchpad"));
  writeFileSync(join(dir, ".scratchpad", "notes.md"), "x\n");
  git(dir, "add", "-f", ".scratchpad/notes.md");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", "notes");
  expect(run(dir)).toEqual({ code: 0, out: `${root}/.scratchpad` });
});

test("a repo that un-ignores .scratchpad against the global excludes file prints ~/.scratchpad", () => {
  const excludes = join(root, "global-ignore");
  writeFileSync(excludes, ".scratchpad\n");
  writeFileSync(join(root, "gitconfig"), `[protocol "file"]\n\tallow = always\n[core]\n\texcludesFile = ${excludes}\n`);
  const dir = repo("negated", false);
  writeFileSync(join(dir, ".gitignore"), "!.scratchpad/\n");
  mkdirSync(join(dir, ".scratchpad"));
  writeFileSync(join(dir, ".scratchpad", "notes.md"), "x\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", "notes");
  expect(run(dir)).toEqual({ code: 0, out: `${root}/.scratchpad` });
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

test("a missing object starts no fetch program that the repo sets", () => {
  const dir = repo("partial", true);
  const ran = join(root, "ran");
  writeFileSync(join(root, "fetcher"), `#!/bin/sh\ntouch ${ran}\nexit 1\n`);
  chmodSync(join(root, "fetcher"), 0o755);
  mkdirSync(join(dir, ".scratchpad"));
  mkdirSync(join(dir, "keep"));
  writeFileSync(join(dir, ".scratchpad", "notes.md"), "x\n");
  writeFileSync(join(dir, "keep", "a"), "x\n");
  git(dir, "add", "-f", ".scratchpad/notes.md", "keep");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", "two");
  git(dir, "sparse-checkout", "set", "--cone", "--sparse-index", "keep");
  const tree = git(dir, "rev-parse", "HEAD:.scratchpad");
  rmSync(join(dir, ".git/objects", tree.slice(0, 2), tree.slice(2)));
  git(dir, "config", "core.repositoryFormatVersion", "1");
  git(dir, "config", "extensions.partialClone", "origin");
  git(dir, "config", "remote.origin.url", root);
  git(dir, "config", "remote.origin.promisor", "true");
  git(dir, "config", "remote.origin.uploadpack", join(root, "fetcher"));
  Bun.spawnSync(["git", "-C", dir, "ls-files"], { env: gitEnv() });
  expect(existsSync(ran)).toBe(true);
  rmSync(ran);
  expect(run(dir)).toEqual({ code: 0, out: `${root}/.scratchpad` });
  expect(existsSync(ran)).toBe(false);
});

test("a file monitor that the repo sets does not run", () => {
  const dir = repo("monitored", true);
  const ran = join(root, "ran");
  writeFileSync(join(root, "monitor"), `#!/bin/sh\ntouch ${ran}\n`);
  chmodSync(join(root, "monitor"), 0o755);
  git(dir, "config", "core.fsmonitor", join(root, "monitor"));
  git(dir, "ls-files");
  expect(existsSync(ran)).toBe(true);
  rmSync(ran);
  expect(run(dir)).toEqual({ code: 0, out: `${dir}/.scratchpad` });
  expect(existsSync(ran)).toBe(false);
});
