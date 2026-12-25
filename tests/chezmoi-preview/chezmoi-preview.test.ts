import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const PREVIEW = resolve(import.meta.dir, "../../exact_dot_bin/executable_chezmoi-preview");
const RIG_RULES = join("src", "dot_claude/mods/rig/src", "secrets.ts");

const CHEZMOI = `#!/bin/sh
echo "$*" >> "$STUB/calls"
cmd="$1"; shift
target=""
for a in "$@"; do target="$a"; done
if [ "$cmd" = source-path ] && [ "$#" -eq 0 ]; then echo "$STUB/src"; exit 0; fi
case "$target" in
  */broken) echo "chezmoi: $target: not in /home" >&2; exit 1 ;;
esac
case "$cmd" in
  managed)
    case "$target" in
      */clean) echo "dot_clean" ;;
      */changed) echo "dot_changed" ;;
      */dotenv) echo "dot_env" ;;
      */colour) echo "dot_colour" ;;
      */spaced) echo "dot_spaced" ;;
      */folder) printf 'dot_folder\\ndot_folder/plain\\ndot_folder/private_key\\n' ;;
      */env) echo "encrypted_private_dot_env.age" ;;
      */loose) ;;
    esac ;;
  source-path) echo "/src/$(basename "$target")" ;;
  status)
    case "$target" in
      */changed) echo " M .changed" ;;
      */dotenv) echo " M .env" ;;
      */folder) echo " M .folder/private_key" ;;
    esac ;;
  diff)
    case "$target" in
      */changed) printf -- 'diff --git a/.changed b/.changed\\n--- a/.changed\\n+++ b/.changed\\n-old\\n+new\\n' ;;
      */dotenv) printf -- 'diff --git a/.env b/.env\\n--- a/.env\\n+++ b/.env\\n-TOKEN=old\\n+TOKEN=new\\n' ;;
      */colour) printf -- '\\033[34m.colour\\033[0m\\n\\033[31m-LINE=old\\033[0m\\n' ;;
      */spaced) printf -- 'diff --git a/My Dir/.env b/My Dir/.env\\n--- a/My Dir/.env\\n+++ b/My Dir/.env\\n-LINE=old\\n+LINE=new\\n' ;;
    esac ;;
esac
`;

let root: string;
let stub: string;

const run = (args: string[]) => {
  const proc = Bun.spawnSync([process.execPath, PREVIEW, ...args], {
    env: { PATH: `${stub}/bin:${process.env.PATH ?? ""}`, STUB: stub, HOME: root },
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

const calls = () => (existsSync(join(stub, "calls")) ? readFileSync(join(stub, "calls"), "utf8") : "");

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "chezmoi-preview-")));
  stub = join(root, "stub");
  mkdirSync(join(stub, "bin"), { recursive: true });
  writeFileSync(join(stub, "bin/chezmoi"), CHEZMOI);
  chmodSync(join(stub, "bin/chezmoi"), 0o755);
  mkdirSync(join(stub, RIG_RULES, ".."), { recursive: true });
  writeFileSync(join(stub, RIG_RULES), "export const secretPath = (path: string): boolean => /(^|\\/)\\.env$/.test(path)\n");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a clean target prints its source and exits 0", () => {
  const { code, out } = run([`${root}/clean`]);
  expect(code).toBe(0);
  expect(out.split("\n")[0]).toBe("clean: 1 target");
  expect(out).toContain(`${root}/clean\n  source: /src/clean\n  status: clean\n  diff: none\n`);
});

test("a changed target prints its status and diff and exits 1", () => {
  const { code, out } = run([`${root}/changed`]);
  expect(code).toBe(1);
  expect(out.split("\n")[0]).toBe(`changed: ${root}/changed`);
  expect(out).toContain("  status:\n     M .changed\n");
  expect(out).toContain("    +new\n");
});

test("a folder with a private source under it shows its status and runs no diff", () => {
  const { code, out } = run([`${root}/folder`]);
  expect(code).toBe(1);
  expect(out).toContain("     M .folder/private_key\n");
  expect(out).toContain("  diff: skipped, a source under it is private or encrypted\n");
  expect(calls()).not.toContain("diff");
});

test("a diff that touches a secret path, as the rig's secret test reads it, is not printed", () => {
  const { code, out } = run([`${root}/dotenv`]);
  expect(code).toBe(1);
  expect(out).toContain("  diff: hidden, it touches a secret path\n");
  expect(out).not.toContain("TOKEN");
});

test("the diff runs with no pager and no colour, and a diff with no file header it can read is hidden", () => {
  const { out } = run([`${root}/colour`]);
  expect(calls()).toMatch(/^diff --no-pager --no-tty --color=false -- /m);
  expect(out).toContain("  diff: hidden, it has no file header to check\n");
  expect(out).not.toContain("LINE=");
});

test("a secret path with a space in it is still hidden", () => {
  const { out } = run([`${root}/spaced`]);
  expect(out).toContain("  diff: hidden, it touches a secret path\n");
  expect(out).not.toContain("LINE=");
});

test("an unmanaged folder names a per-file add", () => {
  mkdirSync(join(root, "loosedir"));
  const { out } = run([`${root}/loosedir`]);
  expect(out).toContain(`  unmanaged: a folder; add each file with chezmoi add <file>, never the folder\n`);
});

test("with no rig secret test to load, no diff is printed", () => {
  rmSync(join(stub, RIG_RULES));
  const { out } = run([`${root}/changed`]);
  expect(out).toContain("  diff: hidden, the rig's secret test did not load\n");
  expect(out).not.toContain("+new");
});

test("the rig's real secret test loads: a plain diff shows and a secret path stays hidden", () => {
  rmSync(join(stub, "src/dot_claude"), { recursive: true });
  symlinkSync(resolve(import.meta.dir, "../../dot_claude"), join(stub, "src/dot_claude"));
  const { out } = run([`${root}/changed`, `${root}/dotenv`]);
  expect(out).toContain("    +new\n");
  expect(out).toContain("  diff: hidden, it touches a secret path\n");
  expect(out).not.toContain("TOKEN");
});

test("an encrypted target runs no diff", () => {
  run([`${root}/env`]);
  expect(calls()).not.toContain("diff");
});

test("an unmanaged target names the add command and exits 1", () => {
  const { code, out } = run([`${root}/loose`]);
  expect(code).toBe(1);
  expect(out.split("\n")[0]).toBe(`unmanaged: ${root}/loose`);
  expect(out).toContain(`  unmanaged: chezmoi add ${root}/loose\n`);
  expect(calls()).not.toContain(`source-path -- ${root}/loose`);
});

test("a chezmoi error exits 2 with its line", () => {
  const { code, out } = run([`${root}/clean`, `${root}/broken`]);
  expect(code).toBe(2);
  expect(out.split("\n")[0]).toBe(`chezmoi: chezmoi: ${root}/broken: not in /home`);
});

test("it never applies", () => {
  run([`${root}/clean`, `${root}/changed`, `${root}/folder`]);
  expect(calls()).not.toMatch(/^(apply|update|add|re-add)/m);
});

test("--help prints usage, exits 0 and calls no chezmoi", () => {
  for (const flag of ["--help", "-h"]) {
    const { code, out } = run([flag]);
    expect([flag, code, out.startsWith("usage: chezmoi-preview")]).toEqual([flag, 0, true]);
  }
  expect(calls()).toBe("");
});

test("no target prints usage and exits 2", () => {
  const { code, out } = run([]);
  expect(code).toBe(2);
  expect(out).toStartWith("usage: chezmoi-preview <target>...");
});
