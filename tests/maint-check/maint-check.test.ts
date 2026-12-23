import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const MAINT_CHECK = resolve(import.meta.dir, "../../exact_dot_bin/executable_maint-check");
const REPO = resolve(import.meta.dir, "../..");
const DOC = readFileSync(join(import.meta.dir, "fixture.md"), "utf8");

let root: string;
let repo: string;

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

const put = (dir: string, path: string, text = "x\n") => {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
};

const commit = (dir: string, message: string) => {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "--no-gpg-sign", "-m", message);
};

const run = (args: string[] = [], cwd = repo) => {
  const proc = Bun.spawnSync([process.execPath, MAINT_CHECK, ...args], { cwd, env: gitEnv() });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "maint-check-")));
  writeFileSync(join(root, "gitconfig"), '[protocol "file"]\n\tallow = always\n');
  repo = join(root, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  put(repo, "docs/MAINTENANCE.md", DOC);
  commit(repo, "base");
  git(repo, "switch", "-q", "-c", "work");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("no changed paths prints so and exits 0", () => {
  const { code, out } = run();
  expect(code).toBe(0);
  expect(out.trim()).toBe("no changed paths");
});

test("--help prints the usage, and an unknown option exits 2", () => {
  for (const flag of ["--help", "-h"]) {
    const help = run([flag]);
    expect([flag, help.code, help.out.startsWith("usage: maint-check")]).toEqual([flag, 0, true]);
  }
  const bad = run(["--bogus"]);
  expect([bad.code, bad.out.includes("unknown option: --bogus")]).toEqual([2, true]);
});

test("a committed docs change prints the by-hand text and runs the backticked command", () => {
  put(repo, "docs/a.md");
  commit(repo, "docs");
  const { code, out } = run();
  expect(code).toBe(0);
  expect(out).toContain("BY HAND Local links");
  expect(out).toContain("PASS test -f docs/MAINTENANCE.md Exit 0.");
});

test("an uncommitted change expands a range, runs from the root, and reads what it cannot judge", () => {
  put(repo, "deploy/a");
  const { code, out } = run();
  expect(code).toBe(0);
  expect(out).toContain("PASS S1 Exit 0.");
  expect(out).toContain("BY HAND S1 Run `chezmoi-preview <target>` for each named path.");
  expect(out).toContain(`READ S2 The root of the checkout.\n  ${repo}\n`);
});

test("a path with no row is printed and exits 0", () => {
  put(repo, "other.txt");
  const { code, out } = run();
  expect(code).toBe(0);
  expect(out.trim()).toBe("no row: other.txt");
});

test("a submodule bump adds the submodule's paths, runs each block, and leaves a writing check by hand", () => {
  const upstream = join(root, "upstream");
  mkdirSync(upstream);
  git(upstream, "init", "-q", "-b", "dot_claude");
  put(upstream, "RIG.md");
  commit(upstream, "one");
  git(repo, "switch", "-q", "main");
  git(repo, "submodule", "add", "-q", "-b", "dot_claude", upstream, "dot_claude");
  commit(repo, "add the submodule");
  git(repo, "switch", "-q", "work");
  git(repo, "merge", "-q", "--ff-only", "main");
  const sub = join(repo, "dot_claude");
  put(sub, "skills/a/SKILL.md");
  commit(sub, "two");
  commit(repo, "bump");
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out).toContain("FAIL G2 An empty status.\n  hi\n");
  expect(out).toContain("PASS G2 Exit 0.");
  expect(out).toContain("BY HAND M1 Exit 0. No WARN line.");
  expect(out).not.toContain("no row:");
  expect(existsSync(join(repo, "written-by-m1"))).toBe(false);
});

test("a gitlink bump in a worktree with no submodule checkout reads the module's git dir", () => {
  const upstream = join(root, "upstream");
  mkdirSync(upstream);
  git(upstream, "init", "-q", "-b", "dot_claude");
  put(upstream, "RIG.md");
  commit(upstream, "one");
  git(repo, "switch", "-q", "main");
  git(repo, "submodule", "add", "-q", "-b", "dot_claude", upstream, "dot_claude");
  commit(repo, "add the submodule");
  const sub = join(repo, "dot_claude");
  put(sub, "skills/b/SKILL.md");
  commit(sub, "two");
  const sha = git(sub, "rev-parse", "HEAD");
  git(sub, "checkout", "-q", "HEAD~1");
  const tree = join(root, "tree");
  git(repo, "worktree", "add", "-q", "-b", "bump", tree, "main");
  git(tree, "update-index", "--cacheinfo", `160000,${sha},dot_claude`);
  git(tree, "commit", "-q", "--no-gpg-sign", "-m", "bump");
  const { code, out } = run([], tree);
  expect(out).not.toContain("no row:");
  expect(out).toContain("PASS G2 Exit 0.");
  expect(code).toBe(1);
});

test("from a linked worktree, ~/.dotfiles in a command is that worktree", () => {
  const tree = join(root, "tree");
  git(repo, "worktree", "add", "-q", "-b", "lane", tree, "work");
  put(tree, "deploy/b");
  const { code, out } = run([], tree);
  expect(code).toBe(0);
  expect(out).toContain(`READ S2 The root of the checkout.\n  ${tree}\n`);
});

test("from a sibling worktree named ~/.dotfiles.<branch>, ~/.dotfiles is replaced once", () => {
  const tree = join(root, ".dotfiles.lane");
  git(repo, "worktree", "add", "-q", "-b", "lane", tree, "work");
  put(tree, "deploy/b");
  const { code, out } = run([], tree);
  expect(code).toBe(0);
  expect(out).toContain(`READ S2 The root of the checkout.\n  ${tree}\n`);
});

test("a base argument picks the base", () => {
  put(repo, "deploy/a");
  commit(repo, "deploy");
  git(repo, "branch", "dev");
  expect(run(["dev"]).out.trim()).toBe("no changed paths");
  expect(run().out).toContain("PASS S1");
});

test.each([
  [".chezmoiignore", "O3", "config", "O4", ["X1"]],
  ["dot_omp/private_agent/.config.managed.yml", "O3", "config", "O4", ["O1", "O2"]],
  ["dot_omp/private_agent/private_extensions/private_supervisor.ts", "O4", "guard", "O3", ["O1", "O2"]],
  ["dot_omp/private_agent/private_extensions/private_todo-reminder.ts", "O4", "guard", "O3", ["O1", "O2"]],
  ["dot_omp/private_agent/private_extensions/private_rex/private_receipt.ts", "O5", "rex-workflow", "O4", ["O1", "O2"]],
] as const)("selects only the relevant source check for %s and reports a missing entrypoint", (path, selected, entrypoint, other, manual) => {
  put(repo, "docs/MAINTENANCE.md", readFileSync(join(REPO, "docs/MAINTENANCE.md"), "utf8"));
  commit(repo, "use real maintenance table");
  put(repo, path);
  const { code, out } = run();
  expect(code).toBe(1);
  expect(out).toContain(`FAIL ${selected} Exit 0.`);
  expect(out).toContain(`Unavailable: dot_omp/test/${entrypoint}.test.ts`);
  expect(out).not.toMatch(new RegExp(`\\b${other}\\b`));
  for (const id of manual) expect(out).toContain(`BY HAND ${id}`);
});

test("the real MAINTENANCE.md parses: each row has paths, each ID exists, and each run-it block passes bash -n", () => {
  const { code, out, err } = run(["--plan"], REPO);
  expect(err).toBe("");
  expect(code).toBe(0);
  const plan = JSON.parse(out) as { rows: { change: string; paths: string[]; ids: string[] }[]; checks: Record<string, { run: boolean; blocks: string[] }>; unknown: string[] };
  expect(plan.unknown).toEqual([]);
  expect(plan.rows.length).toBeGreaterThan(5);
  const box = plan.rows.filter(row => row.paths.some(glob => new Bun.Glob(glob).match("dot_config/testbox/rig/box.json"))).flatMap(row => row.ids);
  expect(box).toContain("M4");
  expect(box).toContain("G2");
  for (const row of plan.rows) {
    expect(row.paths.length).toBeGreaterThan(0);
    for (const id of row.ids) expect(plan.checks[id]).toBeDefined();
  }
  const runs = Object.entries(plan.checks).filter(([, check]) => check.run);
  expect(runs.map(([id]) => id).sort()).toEqual(["G1", "G2", "M2", "O3", "O4", "O5", "S1", "S2", "T1", "T2"]);
  for (const [, check] of runs) {
    for (const block of check.blocks) expect(Bun.spawnSync(["bash", "-n", "-c", block]).exitCode).toBe(0);
  }
});
