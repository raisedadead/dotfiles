import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dir, "../../exact_dot_bin/executable_chezmoi-claude-bootstrap.sh");
const SERVERS = { srv: { type: "http", url: "u" }, other: { command: "c", args: ["a", "b"] } };
const MARKER = "example-marker";

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "bootstrap-"));
  mkdirSync(join(home, "bin"));
  stub('case "$1" in\ncat) cat "$HOME/want.json" ;;\ndiff) diff "$HOME/.claude.json" "$HOME/want.json"; true ;;\n*) exit 64 ;;\nesac');
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

const stub = (body: string) => {
  const path = join(home, "bin/chezmoi");
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
};

const files = (live: unknown, want: unknown) => {
  writeFileSync(join(home, ".claude.json"), JSON.stringify(live));
  writeFileSync(join(home, "want.json"), JSON.stringify(want));
};

const check = () => {
  const run = Bun.spawnSync(["bash", SCRIPT, "--check", "--only", "mcp"], {
    env: { HOME: home, PATH: `${join(home, "bin")}:${process.env.PATH ?? ""}` },
  });
  const out = `${run.stdout}${run.stderr}`;

  expect(out).not.toContain(MARKER);

  return { code: run.exitCode, out };
};

test("the same servers beside other changed keys are in sync", () => {
  files(
    { numStartups: 2, note: MARKER, mcpServers: { other: { args: ["a", "b"], command: "c" }, srv: SERVERS.srv } },
    { numStartups: 1, mcpServers: SERVERS },
  );

  const run = check();

  expect(run.out).toContain("MCP in sync");
  expect(run.code).toBe(0);
});

test("different servers are drift", () => {
  files({ note: MARKER, mcpServers: { srv: SERVERS.srv } }, { note: MARKER, mcpServers: SERVERS });

  const run = check();

  expect(run.out).toContain("MCP drift");
  expect(run.code).toBe(1);
});

test("a failing chezmoi is a problem, not in sync", () => {
  files({ mcpServers: SERVERS }, { mcpServers: SERVERS });
  stub("exit 1");

  const run = check();

  expect(run.out).not.toContain("MCP in sync");
  expect(run.code).toBe(1);
});

test("empty output from chezmoi is a problem, not in sync", () => {
  files({}, {});
  stub("exit 0");

  const run = check();

  expect(run.out).not.toContain("MCP in sync");
  expect(run.code).toBe(1);
});

test.each(["missing", "empty"])("a %s live file is drift", state => {
  files({}, { mcpServers: SERVERS });
  if (state === "missing") rmSync(join(home, ".claude.json"));
  else writeFileSync(join(home, ".claude.json"), "");
  const run = check();
  expect(run.out).toContain("MCP drift");
  expect(run.code).toBe(1);
});

test("a live file that is not JSON is a problem and is not printed", () => {
  files({}, { mcpServers: SERVERS });
  writeFileSync(join(home, ".claude.json"), `{"note": ${MARKER}`);

  const run = check();

  expect(run.out).not.toContain("MCP in sync");
  expect(run.code).toBe(1);
});
