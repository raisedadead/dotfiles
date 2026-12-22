import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dir, "../../modify_private_dot_claude.json");
const SERVERS = { srv: { type: "http", url: "u" } };

let src: string;

beforeEach(() => {
  src = mkdtempSync(join(tmpdir(), "modify-claude-json-"));
  mkdirSync(join(src, "dot_claude"));
  writeFileSync(join(src, "dot_claude/.settings.managed.json"), JSON.stringify({ mcpServers: SERVERS }));
});

afterEach(() => rmSync(src, { recursive: true, force: true }));

const modify = (input: string): string => {
  const run = Bun.spawnSync(["bash", SCRIPT], {
    stdin: new TextEncoder().encode(input),
    env: { PATH: process.env.PATH ?? "", HOME: src, CHEZMOI_SOURCE_DIR: src },
  });

  expect(run.exitCode).toBe(0);

  return run.stdout.toString();
};

test("a file whose servers already match comes back byte for byte, escapes and all", () => {
  const input = '{\n  "tip": "a \\u2014 b",\n  "mcpServers": {\n    "srv": {\n      "type": "http",\n      "url": "u"\n    }\n  }\n}';
  expect(modify(input)).toBe(input);
});

test("a matching file keeps its trailing newline", () => {
  const input = `${JSON.stringify({ mcpServers: SERVERS, n: 1 })}\n`;
  expect(modify(input)).toBe(input);
});

test("a file whose servers differ gets the managed servers and keeps its other keys", () => {
  const out = JSON.parse(modify(JSON.stringify({ mcpServers: { old: {} }, projects: { "/p": {} } })));
  expect(out).toEqual({ mcpServers: SERVERS, projects: { "/p": {} } });
});

test("matching servers in another key order still come back byte for byte", () => {
  const input = JSON.stringify({ mcpServers: { srv: { url: "u", type: "http" } } });
  expect(modify(input)).toBe(input);
});

test("an extra server beside the managed ones is replaced", () => {
  const out = JSON.parse(modify(JSON.stringify({ mcpServers: { ...SERVERS, extra: {} } })));
  expect(out).toEqual({ mcpServers: SERVERS });
});

test("two documents in a row are not taken as a match", () => {
  const input = `${JSON.stringify({ mcpServers: { extra: {} } })}${JSON.stringify({ mcpServers: SERVERS })}`;
  expect(modify(input)).not.toContain('"extra"');
});

test("a file with no servers key gets the managed servers", () => {
  expect(JSON.parse(modify(JSON.stringify({ n: 1 })))).toEqual({ n: 1, mcpServers: SERVERS });
});

test("a file that is not JSON comes back unchanged", () => {
  const input = "{not json\n";
  expect(modify(input)).toBe(input);
});

const live = (text: string): void => writeFileSync(join(src, ".claude.json"), text);

test("a file rewritten during the merge comes back as its newest bytes", () => {
  const newer = `${JSON.stringify({ mcpServers: SERVERS, n: 2 })}\n`;
  live(newer);
  expect(modify(JSON.stringify({ mcpServers: SERVERS, n: 1 }))).toBe(newer);
});

test("a file rewritten during the merge with other servers gets the managed ones", () => {
  live(JSON.stringify({ mcpServers: { old: {} }, n: 2 }));
  expect(JSON.parse(modify(JSON.stringify({ mcpServers: SERVERS, n: 1 })))).toEqual({ mcpServers: SERVERS, n: 2 });
});

test.each(["", '{"n": 2, "mcpSer'])("a half-written file %p does not replace the bytes already read", text => {
  const input = JSON.stringify({ mcpServers: SERVERS, n: 1 });
  live(text);
  expect(modify(input)).toBe(input);
});

test("a blank file is seeded with the managed servers", () => {
  expect(JSON.parse(modify(""))).toEqual({ mcpServers: SERVERS });
});
