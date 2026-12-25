import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = process.env.WATCH_PANE_SCRIPT ?? resolve(import.meta.dir, "../../dot_claude/skills/cmd-watch/scripts/executable_watch-pane.ts");
const SELF = "block:00000000-0000-4000-8000-000000000000";
const STALE = "block:99999999-9999-4999-8999-999999999999";
const AGENT = "block:11111111-1111-4111-8111-111111111111";
const SHELL = "block:22222222-2222-4222-8222-222222222222";
const EDITOR = "block:33333333-3333-4333-8333-333333333333";
const VERSIONED = "block:55555555-5555-4555-8555-555555555555";
const OTHER = "block:44444444-4444-4444-8444-444444444444";

const row = (id: string, label: string) => `{"block_id":"${id}","label":"${label}","creator_name":"com.superlogical.terminal"}`;

const FORGED_ROWS = [row(SELF, "me"), row(SHELL, "a\\nblock:forged\\tb\\u001bc"), row(EDITOR, "plain-label")].join(",");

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
    if [ "$5" = session.view ] && [ -n "$VIEW" ]; then
      [ "$VIEW" = silent ] && exit 0
      echo "rex: timed out" >&2; exit 1
    fi
    if [ -f "$STUB/forged" ]; then
      case "$4 $5" in
        "s1 session.view") printf '%s\\n' '{"windows":[{"layers":[{"kind":"tiled","blocks":[${FORGED_ROWS}]}]}]}' ;;
        "s1 session.list_blocks") printf '%s\\n' '{"blocks":[${FORGED_ROWS}]}' ;;
        *) echo '{"blocks":[]}' ;;
      esac
      exit 0
    fi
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

const script = (args: string[], extra: Record<string, string> = {}) => {
  const proc = Bun.spawnSync(["bun", "--no-env-file", "--config=/dev/null", SCRIPT, ...args], {
    env: { PATH: `${stub}/bin:${process.env.PATH ?? ""}`, HOME: root, TMPDIR: root, STUB: stub, REX_BLOCK: SELF, ...extra },
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

const list = (args: string[], extra: Record<string, string> = {}) => script(["--list", ...args], extra);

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

test("with no live Rex server, --list says so", () => {
  writeFileSync(join(stub, "down"), "");
  const { code, err } = list([], { TERM_PROGRAM: "rex" });
  expect(code).toBe(1);
  expect(err).toContain("Not inside a Rex session.");
});

test("a session.view call with no answer is reported, not read as an empty tab", () => {
  for (const view of ["fails", "silent"]) {
    const { code, out, err } = list(["tab"], { VIEW: view });
    expect(code).toBe(1);
    expect(out).toBe("");
    expect(err).toContain("Rex gave no answer");
    expect(err).not.toContain("REX_BLOCK");
  }
});

test("a control character in a label adds no row and no column", () => {
  writeFileSync(join(stub, "forged"), "");
  for (const scope of [["tab"], [], ["all"]]) {
    const rows = list(scope).out.trimEnd().split("\n").map(line => line.split("\t"));
    expect(rows.map(row => [row[0], row[1]])).toEqual([
      [SHELL, "a block:forged b c"],
      [EDITOR, "plain-label"],
    ]);
    expect(rows.every(row => row.length === 3)).toBe(true);
  }
  expect(script(["--resolve", "plain-label"]).out).toBe(`${EDITOR}\n`);
  expect(script(["--resolve", "block:forged"]).code).toBe(1);
});

describe("--list tab, on a sandbox Rex server", () => {
  let sandbox: string;
  let sock: string;
  let server: ReturnType<typeof Bun.spawn>;

  const cleanEnv = () => ({ PATH: process.env.PATH ?? "", HOME: sandbox, TMPDIR: sandbox, SHELL: "/bin/sh" });

  const rex = (...args: string[]) => {
    const proc = Bun.spawnSync(["rex", "-S", sock, "--autostart=false", ...args], { env: cleanEnv() });
    if (proc.exitCode !== 0) throw new Error(`rex ${args.join(" ")}: ${proc.stderr.toString()}`);
    return proc.stdout.toString();
  };

  const session = (label: string) => {
    const made = JSON.parse(rex("new", "--json", label, "--", "sleep", "300"));
    return { id: made.session_id as string, self: made.initial_windows[0].block_ids[0] as string };
  };

  const split = (id: string, ...command: string[]) =>
    JSON.parse(rex("split", "-s", id, "--json", "--", ...command)).block_ids[0] as string;

  const tab = (block: string | undefined, extra: Record<string, string> = {}) => {
    const proc = Bun.spawnSync(["bun", "--no-env-file", "--config=/dev/null", SCRIPT, "--list", "tab"], {
      env: { ...cleanEnv(), REX_SERVER: sock, ...(block === undefined ? {} : { REX_BLOCK: block }), ...extra },
    });
    return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
  };

  beforeAll(async () => {
    sandbox = realpathSync(mkdtempSync("/tmp/watch-tab-"));
    sock = `unix://${sandbox}/server.sock`;
    writeFileSync(join(sandbox, "init.lua"), "");
    server = Bun.spawn(
      ["rex", "server", "run", "--listen", sock, "--state-dir", join(sandbox, "state"), "--config", join(sandbox, "init.lua")],
      { env: cleanEnv(), stdout: "ignore", stderr: "ignore" },
    );
    const up = () =>
      Bun.spawnSync(["rex", "-S", sock, "--autostart=false", "server", "status"], { env: cleanEnv() }).exitCode === 0;
    for (const end = Date.now() + 5000; Date.now() < end && !up(); ) await Bun.sleep(100);
    expect(up()).toBe(true);
  });

  afterAll(async () => {
    server.kill();
    await server.exited;
    rmSync(sandbox, { recursive: true, force: true });
  });

  test("shows only the other tiled panes of the own tab, shells first and claude last", async () => {
    const { id, self } = session("near");
    const claude = split(id, "bash", "-c", "exec -a claude sleep 300");
    const program = split(id, "sleep", "300");
    const shell = split(id, "/bin/sh", "-i");
    const floating = split(id, "sleep", "300");
    rex(
      "api", "call", "-s", id, "session.float_block",
      JSON.stringify({ session_id: id, block_id: floating, bounds: [0.1, 0.1, 0.5, 0.5] }),
    );
    rex("run", "-s", id, "--json", "--", "sleep", "300");
    session("far");
    await Bun.sleep(1000);

    const { code, out, err } = tab(self);
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(ids(out)).toEqual([shell, program, claude]);
    expect(out.split("\n")[0]?.split("\t")).toHaveLength(3);
  });

  test("with no other pane in the tab, prints nothing", () => {
    const { id, self } = session("alone");
    rex("run", "-s", id, "--json", "--", "sleep", "300");
    expect(tab(self)).toEqual({ code: 0, out: "", err: "" });
  });

  test("with a stale or unset REX_BLOCK, gives the same error as --list", () => {
    const { id } = session("stale");
    for (const result of [tab(STALE), tab(undefined), tab(STALE, { REX_SESSION: id })]) {
      expect(result.code).toBe(1);
      expect(result.out).toBe("");
      expect(result.err).toContain("No own Rex session");
    }
  });
});
