import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = process.env.WATCH_PANE_SCRIPT ?? resolve(import.meta.dir, "../../dot_claude/skills/cmd-watch-pane/scripts/executable_watch-pane.ts");
const SELF = "block:00000000-0000-4000-8000-000000000000";
const STALE = "block:99999999-9999-4999-8999-999999999999";
const AGENT = "block:11111111-1111-4111-8111-111111111111";
const SHELL = "block:22222222-2222-4222-8222-222222222222";
const EDITOR = "block:33333333-3333-4333-8333-333333333333";
const VERSIONED = "block:55555555-5555-4555-8555-555555555555";
const OTHER = "block:44444444-4444-4444-8444-444444444444";

const row = (id: string, label: string) => `{"block_id":"${id}","label":"${label}","creator_name":"com.superlogical.terminal"}`;

const REX = `#!/bin/sh
while [ "$1" = "-S" ] || [ "$1" = "--autostart=false" ]; do
  if [ "$1" = "-S" ]; then shift; fi
  shift
done
[ -f "$STUB/down" ] && { echo "rex: no server" >&2; exit 1; }
case "$1 $2" in
  "ls --json") echo '{"sessions":[{"session_id":"s1"},{"session_id":"s2"}]}' ;;
  "whoami --json")
    [ "$REX_BLOCK" = "${SELF}" ] || { echo "rex: block not found" >&2; exit 1; }
    echo '{"session_id":"s1"}' ;;
  "api call")
    case "$4" in
      s1) printf '{"blocks":[%s]}\\n' '${row(SELF, "me")},${row(AGENT, "agent")},${row(VERSIONED, "v")},${row(SHELL, "shell")},${row(EDITOR, "edit")}' ;;
      s2) printf '{"blocks":[%s]}\\n' '${row(OTHER, "theirs")}' ;;
    esac ;;
  "block call")
    case "$4" in
      ${AGENT}) echo '{"foreground":{"name":"claude","argv0":"claude"}}' ;;
      ${SHELL}|${OTHER}) echo '{"foreground":{"name":"zsh","argv0":"-zsh"}}' ;;
      ${VERSIONED}) echo '{"foreground":{"name":"2.1.346","argv0":"2.1.346"}}' ;;
      ${EDITOR}) echo '{"foreground":{"name":"nvim","argv0":"nvim notes.md"}}' ;;
    esac ;;
  *) echo "rex stub: $*" >&2; exit 2 ;;
esac
`;

let root: string;
let stub: string;

const list = (args: string[], extra: Record<string, string> = {}) => {
  const proc = Bun.spawnSync(["bun", "--no-env-file", "--config=/dev/null", SCRIPT, "--list", ...args], {
    env: { PATH: `${stub}/bin:${process.env.PATH ?? ""}`, HOME: root, TMPDIR: root, STUB: stub, REX_BLOCK: SELF, ...extra },
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

const ids = (out: string) => out.trim().split("\n").map(line => line.split("\t")[0]);

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "watch-pane-rex-")));
  stub = join(root, "stub");
  mkdirSync(join(stub, "bin"), { recursive: true });
  writeFileSync(join(stub, "bin/rex"), REX);
  chmodSync(join(stub, "bin/rex"), 0o755);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a live Rex server is found with no TERM_PROGRAM, and --list shows only its own session, shells first and claude last", () => {
  const { code, out } = list([]);
  expect(code).toBe(0);
  expect(ids(out)).toEqual([SHELL, EDITOR, AGENT, VERSIONED]);
});

test("with a stale REX_BLOCK, --list names the way on, and only --list all reads other sessions", () => {
  const own = list([], { REX_BLOCK: STALE });
  expect(own.code).toBe(1);
  expect(own.out).toBe("");
  expect(own.err).toContain("No own Rex session");
  expect(ids(list(["all"], { REX_BLOCK: STALE }).out)).toContain(OTHER);
});

test("inside tmux, a live Rex server is not used", () => {
  const { out } = list([], { TMUX: "/nonexistent/socket,1,0" });
  expect(out).not.toContain(SHELL);
});

test("with no tmux and no live Rex server, --list says so", () => {
  writeFileSync(join(stub, "down"), "");
  const { code, err } = list([], { TERM_PROGRAM: "rex" });
  expect(code).toBe(1);
  expect(err).toContain("Not inside a tmux or Rex session.");
});
