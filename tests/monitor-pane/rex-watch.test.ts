import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = process.env.WATCH_PANE_SCRIPT ?? resolve(import.meta.dir, "../../dot_claude/skills/cmd-watch-pane/scripts/executable_watch-pane.ts");
const BLOCK = "block:22222222-2222-4222-8222-222222222222";

const REX_AS_PROBED_IDLE_ZSH = `#!/bin/sh
while [ "$1" = "-S" ] || [ "$1" = "--autostart=false" ]; do
  if [ "$1" = "-S" ]; then shift; fi
  shift
done
case "$1 $2" in
  "ls --json") echo '{"sessions":[]}' ;;
  "block call") echo '{"foreground":{"name":"zsh","argv0":"-zsh"},"ancestors":[{"name":"login"}]}' ;;
  "capture -b") cat "$STUB/screen" ;;
  "wait --for") sleep 15; echo "rex: timed out" >&2; exit 1 ;;
  *) echo "rex stub: $*" >&2; exit 2 ;;
esac
`;

let root: string;
let stub: string;

const screen = (lines: string[]): void => writeFileSync(join(stub, "screen"), `${lines.join("\n")}\n`);

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "watch-pane-rexw-")));
  stub = join(root, "stub");
  mkdirSync(join(stub, "bin"), { recursive: true });
  writeFileSync(join(stub, "bin/rex"), REX_AS_PROBED_IDLE_ZSH);
  chmodSync(join(stub, "bin/rex"), 0o755);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("end: in Rex, a quick command wakes the watch, also on a full scrollback, and typing with no Enter does not", async () => {
  screen(["/tmp", "❯"]);
  const child = Bun.spawn(["bun", "--no-env-file", "--config=/dev/null", SCRIPT, BLOCK], {
    stdout: "pipe",
    stderr: "pipe",
    env: { PATH: `${stub}/bin:${process.env.PATH ?? ""}`, HOME: root, TMPDIR: root, STUB: stub, REX_SERVER: "unix:///stub.sock" },
  });
  let text = "";
  const reading = (async () => {
    for await (const chunk of child.stdout) text += new TextDecoder().decode(chunk);
  })();
  const heads = (): string[] => text.split("\n").filter((line) => / · /.test(line));
  const until = async (check: () => boolean, ms: number): Promise<boolean> => {
    for (const end = Date.now() + ms; Date.now() < end && !check(); ) await Bun.sleep(200);
    return check();
  };
  try {
    await Bun.sleep(4000);
    screen(["/tmp", "❯ echo typed"]);
    await Bun.sleep(10000);
    expect(heads()).toEqual([]);

    screen(["/tmp", "❯ echo typed", "typed", "", "/tmp", "❯"]);
    expect(await until(() => heads().length === 1, 15000)).toBe(true);
    expect(heads()[0]).toMatch(/^end · .* · the shell prompt returned$/);

    const old = Array.from({ length: 40 }, (_, i) => `line ${i}`);
    screen([...old, "❯"]);
    await Bun.sleep(4000);
    screen([...old.slice(3), "❯", "❯ cd /usr", "/usr", "❯"]);
    const ends = (): string[] => heads().filter((head) => /^(?:\w+,)*end\b.* · the shell prompt returned$/.test(head));
    expect(await until(() => ends().length === 2, 15000)).toBe(true);
  } finally {
    child.kill("SIGTERM");
    await child.exited;
    await reading;
  }
}, 45000);
