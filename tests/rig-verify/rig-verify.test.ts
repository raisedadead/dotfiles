import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const RIG_VERIFY = resolve(import.meta.dir, "../../exact_dot_bin/executable_rig-verify");

let root: string;
let mod: string;
let stub: string;

const STUB = (name: string) => `#!/bin/sh
step="${name} $*"
echo "$PWD | $step" >> "$STUB/calls"
key=$(echo "$step" | tr ' /' '__')
if [ -f "$STUB/out.$key" ]; then cat "$STUB/out.$key"; fi
if [ -f "$STUB/fail.$key" ]; then cat "$STUB/fail.$key" >&2; exit 1; fi
if [ "$step" = "bun record-shfmt.ts" ]; then touch "$STUB/recorded"; fi
if [ -f "$STUB/needs-record.$key" ] && [ ! -f "$STUB/recorded" ]; then echo "no recorded shfmt tree; run bun record-shfmt.ts" >&2; exit 1; fi
exit 0
`;

const put = (name: string, text: string) => writeFileSync(join(stub, name), text);
const key = (step: string) => step.replace(/[ /]/g, "_");

const run = (args: string[] = [mod]) => {
  const proc = Bun.spawnSync([process.execPath, RIG_VERIFY, ...args], {
    cwd: root,
    env: { PATH: `${stub}/bin:${process.env.PATH ?? ""}`, HOME: root, STUB: stub },
  });
  return { code: proc.exitCode, lines: proc.stdout.toString().trim().split("\n") };
};

const steps = () =>
  (existsSync(join(stub, "calls")) ? readFileSync(join(stub, "calls"), "utf8") : "")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map(line => line.split(" | ")[1]);

const CHAIN = ["bun build.ts", "claude plugin test dist", "claude plugin validate dist", "bun check-launcher.ts"];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "rig-verify-")));
  mod = join(root, "mod");
  stub = join(root, "stub");
  mkdirSync(mod);
  mkdirSync(join(stub, "bin"), { recursive: true });
  for (const name of ["bun", "claude", "git"]) {
    writeFileSync(join(stub, "bin", name), STUB(name));
    chmodSync(join(stub, "bin", name), 0o755);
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
