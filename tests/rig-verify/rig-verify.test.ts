import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const RIG_VERIFY = resolve(import.meta.dir, "../../exact_dot_bin/executable_rig-verify");

let root: string;
let mod: string;
let stub: string;

const STUB = (name: string) => `#!/bin/sh
step="${name} $*"
if [ "${name}" = "testbox" ]; then
  echo "$*" > "$STUB/testbox"
  while [ "$1" != "--src" ]; do shift; done
  step="testbox $2"
  [ "$2" != "$PWD/dist" ] || step="testbox dist"
fi
echo "$PWD | $step" >> "$STUB/calls"
key=$(echo "$step" | tr ' /' '__')
[ "$step" != "testbox dist" ] || key=claude_plugin_test_dist
if [ "$step" = "bun build.ts" ] && [ -d tests ]; then mkdir -p dist && cp -R tests dist/; fi
if [ "${name}" = "testbox" ] && [ "$step" != "testbox dist" ]; then
  ls "$2/tests" | grep '\\.test\\.ts$' | tr '\\n' ' ' > "$STUB/selected"
  key=claude_plugin_test_copy
fi
if [ "${name}" = "testbox" ] && [ -f "$STUB/note" ]; then cat "$STUB/note" >&2; fi
if [ "${name}" = "testbox" ] && [ -f "$STUB/sleep" ]; then trap 'touch "$STUB/stopped"; exit 143' TERM; touch "$STUB/started"; while :; do sleep 0.05; done; fi
if [ -f "$STUB/out.$key" ]; then cat "$STUB/out.$key"; fi
if [ -f "$STUB/fail.$key" ]; then cat "$STUB/fail.$key" >&2; exit 1; fi
if [ "$step" = "bun record-shfmt.ts" ]; then touch "$STUB/recorded"; fi
if [ -f "$STUB/needs-record.$key" ] && [ ! -f "$STUB/recorded" ]; then echo "no recorded shfmt tree; run bun record-shfmt.ts" >&2; exit 1; fi
exit 0
`;

const put = (name: string, text: string) => writeFileSync(join(stub, name), text);
const key = (step: string) => step.replace(/[ /]/g, "_");

const env = (more = {}) => ({ PATH: `${stub}/bin:${process.env.PATH ?? ""}`, HOME: root, STUB: stub, TMPDIR: join(root, "tmp"), ...more });

const run = (args: string[] = [mod], more = {}) => {
  const proc = Bun.spawnSync([process.execPath, join(root, "bin/rig-verify"), ...args], { cwd: root, env: env(more) });
  return { code: proc.exitCode, lines: proc.stdout.toString().trim().split("\n"), err: proc.stderr.toString() };
};

const steps = () =>
  (existsSync(join(stub, "calls")) ? readFileSync(join(stub, "calls"), "utf8") : "")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map(line => line.split(" | ")[1]);

const CHAIN = ["bun build.ts", "testbox dist","claude plugin validate dist", "bun check-launcher.ts"];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rig-verify-")));
  mod = join(root, "mod");
  stub = join(root, "stub");
  mkdirSync(mod);
  mkdirSync(join(root, "tmp"));
  mkdirSync(join(stub, "bin"), { recursive: true });
  mkdirSync(join(root, "bin"));
  copyFileSync(RIG_VERIFY, join(root, "bin/rig-verify"));
  for (const path of [...["bun", "claude", "git"].map(name => join(stub, "bin", name)), join(root, "bin/testbox")]) {
    writeFileSync(path, STUB(basename(path)));
    chmodSync(path, 0o755);
  }
  put(`out.${key("claude plugin test dist")}`, "(pass) a test\n\n 739 pass\n 0 fail\nRan 739 tests across 44 files. [30.44s]\n");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("all steps pass: exit 0, OK with the test count line first, then one ok line per step, run in the mod dir", () => {
  const { code, lines } = run();
  expect(code).toBe(0);
  expect(lines).toEqual(["OK: Ran 739 tests across 44 files. [30.44s]", "ok bun build.ts", "ok claude plugin test dist", "ok claude plugin validate dist", "ok bun check-launcher.ts"]);
  expect(steps()).toEqual(CHAIN);
  expect(readFileSync(join(stub, "calls"), "utf8")).toStartWith(`${mod} | `);
});

test("the mod dir defaults to the rig mod in ~/.dotfiles", () => {
  const rig = join(root, ".dotfiles/dot_claude/mods/rig");
  mkdirSync(rig, { recursive: true });
  const { code } = run([]);
  expect(code).toBe(0);
  expect(readFileSync(join(stub, "calls"), "utf8")).toStartWith(`${rig} | `);
});

test("a failed step exits 1 with its FAIL line first and stops the chain", () => {
  put(`fail.${key("claude plugin validate dist")}`, "checking\n✘ manifest: name is missing\n");
  const { code, lines } = run();
  expect(code).toBe(1);
  expect(lines[0]).toBe("FAIL claude plugin validate dist: ✘ manifest: name is missing");
  expect(lines.slice(1)).toEqual(["ok bun build.ts", "ok claude plugin test dist", "FAIL claude plugin validate dist: ✘ manifest: name is missing"]);
  expect(steps()).toEqual(CHAIN.slice(0, 3));
});

test("a failed test step names the fail count, not the summary line", () => {
  put(`out.${key("claude plugin test dist")}`, "(fail) a guard denies rm\n\n 738 pass\n 1 fail\nRan 739 tests across 44 files.\n");
  put(`fail.${key("claude plugin test dist")}`, "");
  const { code, lines } = run();
  expect(code).toBe(1);
  expect(lines[0]).toBe("FAIL claude plugin test dist: 1 fail");
});

test("a failed test step prints each failing test with its error lines", () => {
  const out = [
    "Testing the mod in /m/dist",
    "",
    "tests/a.test.ts:",
    "(pass) a works [1.00ms]",
    "(fail) a guard denies rm [12.00ms]",
    "  AssertionError: expect(received).toEqual()",
    "  ",
    "  Expected: [\"rm\"]",
    "  Received: []",
    "(pass) a reads [1.00ms]",
    "",
    "tests/boom.test.ts:",
    "(fail) the file did not load",
    "  top level boom",
    "",
    "tests/c.test.ts:",
    "(fail) c times out [5001.00ms]",
    ...Array.from({ length: 12 }, (_, n) => `  line ${n + 1}`),
    "",
    " 2 pass",
    " 3 fail",
    "Ran 5 tests across 3 files. [5.10s]",
  ].join("\n");

  put(`out.${key("claude plugin test dist")}`, `${out}\n`);
  put(`fail.${key("claude plugin test dist")}`, "");
  const { code, lines } = run();
  expect(code).toBe(1);
  expect(lines[0]).toBe("FAIL claude plugin test dist: 3 fail");
  expect(lines.slice(3)).toEqual([
    "(fail) a guard denies rm [12.00ms]",
    "  AssertionError: expect(received).toEqual()",
    "  Expected: [\"rm\"]",
    "  Received: []",
    "(fail) the file did not load",
    "  top level boom",
    "(fail) c times out [5001.00ms]",
    ...Array.from({ length: 8 }, (_, n) => `  line ${n + 1}`),
    "  … 4 more lines",
  ]);
});

test("a failed test step prints at most 10 failing tests, then a count of the rest", () => {
  const out = Array.from({ length: 12 }, (_, n) => `(fail) test ${n + 1}\n  error ${n + 1}`).join("\n");
  put(`out.${key("claude plugin test dist")}`, `${out}\n 12 fail\nRan 12 tests across 1 file.\n`);
  put(`fail.${key("claude plugin test dist")}`, "");
  const { lines } = run();
  const shown = lines.filter(line => line.startsWith("(fail) "));
  expect(shown).toHaveLength(10);
  expect(lines.at(-1)).toBe("… 2 more failing tests");
});

const BASE = "git merge-base HEAD origin/dot_claude";
const DIFF = "git diff --name-only --relative base1";
const OTHERS = "git ls-files --others --exclude-standard";
const COPY_OUT = "(pass) a [1.00ms]\n\n 3 pass\n 0 fail\nRan 3 tests across 2 files. [1.20s]\n";

const changed = (diff: string, tests = ["ci.test.ts", "ci.more.test.ts", "band.test.ts", "kit.ts"]) => {
  mkdirSync(join(mod, "tests"), { recursive: true });

  for (const file of tests) writeFileSync(join(mod, "tests", file), "");
  put(`out.${key(BASE)}`, "base1\n");
  put(`out.${key(DIFF)}`, diff);
  put("out.claude_plugin_test_copy", COPY_OUT);
};

const selected = () => readFileSync(join(stub, "selected"), "utf8").trim().split(" ").sort();

const FULL = [...CHAIN];

test("with --changed, a changed source runs only its test files", () => {
  changed("src/ci.ts\n");
  const { code, lines } = run([mod, "--changed"]);
  expect(code).toBe(0);
  expect(lines[0]).toBe("PARTIAL: Ran 3 tests across 2 files. [1.20s]; run rig-verify without --changed before review");
  expect(selected()).toEqual(["ci.more.test.ts", "ci.test.ts"]);
  expect(steps().filter(step => !step.startsWith("git "))).toEqual(["bun build.ts", expect.stringMatching(/^testbox \//), "claude plugin validate dist", "bun check-launcher.ts"]);
  expect(readdirSync(join(root, "tmp"))).toEqual([]);
});

test("with --changed, the rebuilt bundle does not force the full suite", () => {
  changed("src/ci.ts\nhooks/register.js\n");
  const { lines } = run([mod, "--changed"]);
  expect(lines[0]).toStartWith("PARTIAL: ");
  expect(selected()).toEqual(["ci.more.test.ts", "ci.test.ts"]);
});

test("with --changed, a changed test file runs itself, and an untracked one too", () => {
  changed("tests/band.test.ts\n");
  put(`out.${key(OTHERS)}`, "tests/ci.more.test.ts\n");
  run([mod, "--changed"]);
  expect(selected()).toEqual(["band.test.ts", "ci.more.test.ts"]);
});

test("with --changed, a change with no mapped test file runs the full suite", () => {
  changed("src/paths.ts\n");
  const { code, lines } = run([mod, "--changed"]);
  expect(code).toBe(0);
  expect(lines[0]).toStartWith("OK: ");
  expect(lines.at(-1)).toBe("changed: src/paths.ts has no test file; ran the full suite");
  expect(steps().filter(step => !step.startsWith("git "))).toEqual(FULL);
});

test("with --changed, a source with no test file does not force the full suite when another file selected tests", () => {
  changed("src/register.ts\nsrc/ci.ts\n");
  const { code, lines } = run([mod, "--changed"]);
  expect(code).toBe(0);
  expect(lines[0]).toStartWith("PARTIAL: ");
  expect(lines.at(-1)).toBe("not covered: src/register.ts");
  expect(selected()).toEqual(["ci.more.test.ts", "ci.test.ts"]);
});

test("the tests run through testbox, with the box of the rig and the whole dist", () => {
  run();
  expect(readFileSync(join(stub, "testbox"), "utf8").trim()).toBe(`--box ${root}/.config/testbox/rig --src ${mod}/dist --all -- claude plugin test .`);
  run([mod, "--fresh"], { RIG_VERIFY_BOX: "/other/box" });
  expect(readFileSync(join(stub, "testbox"), "utf8").trim()).toBe(`--box /other/box --src ${mod}/dist --all --fresh -- claude plugin test .`);
});

test("a saved pass is named on the first line, and a note of testbox goes to stderr", () => {
  put("note", "testbox: left out: x\ntestbox: passed 2026-12-21 14:03; no change since that pass\n");
  const { code, lines, err } = run();
  expect(code).toBe(0);
  expect(lines[0]).toBe("OK: Ran 739 tests across 44 files. [30.44s]; saved: passed 2026-12-21 14:03; no change since that pass");
  expect(err).toBe("testbox: left out: x\n");
});

test("an error of testbox is the FAIL line, and nothing runs on the Mac instead", () => {
  put("note", "testbox: waiting: an error of another run\n");
  put(`fail.${key("claude plugin test dist")}`, "testbox: error: Docker does not answer; run: orb start\n");
  const { code, lines } = run();
  expect(code).toBe(1);
  expect(lines[0]).toBe("FAIL claude plugin test dist: testbox: error: Docker does not answer; run: orb start");
  rmSync(join(root, "bin/testbox"));
  expect(run().lines[0]).toBe(`FAIL claude plugin test dist: no testbox in ${root}/bin`);
  expect(steps()).toEqual(["bun build.ts", "testbox dist", "bun build.ts"]);
});

test("an error of testbox shows its last 40 log lines", () => {
  const log = Array.from({ length: 45 }, (_, n) => `  log ${n + 1}`);
  put(`fail.${key("claude plugin test dist")}`, `${log.join("\n")}\ntestbox: error: the image build failed (exit 1)\n`);
  const { code, lines } = run();
  expect(code).toBe(1);
  expect(lines[0]).toBe("FAIL claude plugin test dist: testbox: error: the image build failed (exit 1)");
  expect(lines.slice(3)).toEqual(log.slice(-40));
});

test("SIGTERM reaches testbox", async () => {
  put("sleep", "");
  const proc = Bun.spawn([process.execPath, join(root, "bin/rig-verify"), mod], { cwd: root, env: env(), stdout: "ignore", stderr: "ignore" });
  for (let i = 0; i < 200 && !existsSync(join(stub, "started")); i++) await Bun.sleep(20);
  proc.kill("SIGTERM");
  expect(await proc.exited).toBe(143);
  expect(existsSync(join(stub, "stopped"))).toBe(true);
});

test("--help and an unknown argument print the usage and run nothing", () => {
  const help = run(["--help"]);
  expect(help.code).toBe(0);
  expect(help.lines[0]).toStartWith("usage: rig-verify ");
  expect(help.lines.join("\n")).toContain("RIG_VERIFY_BOX");
  for (const args of [["--nope"], ["-x", mod], [mod, "other"]]) {
    const { code, lines } = run(args);
    expect(code).toBe(2);
    expect(lines[1]).toStartWith("usage: rig-verify ");
  }
  expect(steps()).toEqual([]);
});

test("with --changed, a changed file that is not a source or test file runs the full suite", () => {
  changed("tests/kit.ts\n");
  const { lines } = run([mod, "--changed"]);
  expect(lines.at(-1)).toBe("changed: tests/kit.ts is not a src or test file; ran the full suite");
});

test("with --changed, no base, no changed file or only deleted test files run the full suite", () => {
  changed("");
  put(`out.${key(BASE)}`, "");
  expect(run([mod, "--changed"]).lines.at(-1)).toBe("changed: no base to diff against; ran the full suite");
  put(`out.${key(BASE)}`, "base1\n");
  expect(run([mod, "--changed"]).lines.at(-1)).toBe("changed: no changed file; ran the full suite");
  put(`out.${key(DIFF)}`, "tests/gone.test.ts\n");
  expect(run([mod, "--changed"]).lines.at(-1)).toBe("changed: no test file left to run; ran the full suite");
});

test("with --changed and --shfmt, the full chain runs", () => {
  changed("src/ci.ts\n");
  const { lines } = run([mod, "--changed", "--shfmt"]);
  expect(lines.at(-1)).toBe("changed: --shfmt can change any test; ran the full suite");
  expect(steps()).toEqual(["bun record-shfmt.ts", "git status --porcelain -- tests/shfmt-corpus-trees*", ...CHAIN]);
});

test("with --changed and no mod dir, the default rig mod is used", () => {
  const rig = join(root, ".dotfiles/dot_claude/mods/rig");
  mkdirSync(rig, { recursive: true });
  const { code } = run(["--changed"]);
  expect(code).toBe(0);
  expect(readFileSync(join(stub, "calls"), "utf8")).toStartWith(`${rig} | `);
});

test("a missing mod dir exits 1", () => {
  const { code, lines } = run([join(root, "nope")]);
  expect(code).toBe(1);
  expect(lines[0]).toStartWith("no mod dir: ");
  expect(steps()).toEqual([]);
});

test("--shfmt records the trees first, then runs the chain once", () => {
  const { code, lines } = run([mod, "--shfmt"]);
  expect(code).toBe(0);
  expect(steps()).toEqual(["bun record-shfmt.ts", "git status --porcelain -- tests/shfmt-corpus-trees*", ...CHAIN]);
  expect(lines.at(-1)).toBe("ok bun check-launcher.ts");
});

test("--shfmt passes when the tests fail until the trees are recorded, and names the trees to commit", () => {
  put(`needs-record.${key("claude plugin test dist")}`, "");
  put(`out.${key("git status --porcelain -- tests/shfmt-corpus-trees*")}`, " M mods/rig/tests/shfmt-corpus-trees-1.ts\n?? mods/rig/tests/shfmt-corpus-trees-4.ts\n");
  const { code, lines } = run([mod, "--shfmt"]);
  expect(code).toBe(0);
  expect(steps()).toEqual(["bun record-shfmt.ts", "git status --porcelain -- tests/shfmt-corpus-trees*", ...CHAIN]);
  expect(lines.at(-1)).toBe("TREES: mods/rig/tests/shfmt-corpus-trees-1.ts mods/rig/tests/shfmt-corpus-trees-4.ts to commit");
});

test("without --shfmt, tests that need new trees fail and name the record step", () => {
  put(`needs-record.${key("claude plugin test dist")}`, "");
  const { code, lines } = run();
  expect(code).toBe(1);
  expect(lines[0]).toBe("FAIL claude plugin test dist: no recorded shfmt tree; run bun record-shfmt.ts");
});

test("--shfmt with a failed record stops before the chain", () => {
  put(`fail.${key("bun record-shfmt.ts")}`, "shfmt: not found\n");
  const { code, lines } = run([mod, "--shfmt"]);
  expect(code).toBe(1);
  expect(lines[0]).toBe("FAIL bun record-shfmt.ts: shfmt: not found");
  expect(steps()).toEqual(["bun record-shfmt.ts"]);
});
