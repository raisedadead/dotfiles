import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DOT_CLAUDE } from "../plugins/harness";

const home = mkdtempSync(join(tmpdir(), "rig-reboot-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

const thread = (id: string, harness: string, cwd: string) => ({ atuin_id: id, harness, cwd, model: "model-a", title: "made-up title", preview: "made-up preview" });
const row = (role: string, day: string, type = "text") => ({ kind: "message", role, timestamp: `${day}T10:00:00+00:00`, content: [{ type, text: "made-up words" }] });
const lines = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n");

const block = (marker: string) => {
  const skill = readFileSync(join(DOT_CLAUDE, "skills/cmd-rig-reboot/SKILL.md"), "utf8");
  return [...skill.matchAll(/^ *```sh\n([\s\S]*?)^ *```/gm)].map((m) => m[1]).find((c) => c.includes(marker)) ?? "false";
};
const shell = (script: string, env: Record<string, string> = {}) => {
  writeFileSync(join(home, "atuin"), '#!/usr/bin/env bash\ncase "$2" in list) cat "$STUB/list" ;; show) cat "$STUB/$3" ;; esac\n');
  chmodSync(join(home, "atuin"), 0o755);
  const run = Bun.spawnSync(["zsh", "-fc", script], { cwd: home, env: { PATH: `${home}:${process.env.PATH}`, STUB: home, ...env } });
  expect(run.exitCode).toBe(0);
  const out = run.stdout.toString();
  expect(out).not.toContain("made-up");
  return JSON.parse(out);
};
const batches = () => shell(block("atuin threads list --since").replaceAll("<start>", "2001-01-01T00:00:00").replaceAll("<end>", "2001-01-08T00:00:00"));

test("the list command of the skill keeps message text in the pipe and gives the window as message numbers", () => {
  const listed = [thread("t1", "claude-code", "/made/up/app"), thread("t2", "omp", "/private/tmp/x"), thread("t3", "pi", "/made/up/.scratchpad/rig-reboot"), thread("t4", "pi", "/made/up/other")];
  const long = [row("user", "2000-12-30"), row("user", "2001-01-02"), row("assistant", "2001-01-02"), row("user", "2001-01-02", "tool_result"), row("user", "2001-01-03"), row("user", "2001-01-09")];
  writeFileSync(join(home, "list"), lines(listed));
  writeFileSync(join(home, "t1"), lines([{ kind: "session" }, ...long]));
  writeFileSync(join(home, "t4"), lines([{ kind: "session" }, row("user", "2000-12-30")]));
  expect(batches()).toEqual([[{ id: "t1", agent: "claude-code", from: 1, to: 4, rows: 2 }]]);
});

test("a long session is split into ranges of 200 rows, and no batch holds one session twice", () => {
  writeFileSync(join(home, "list"), lines([thread("big", "pi", "/made/up/app"), thread("small", "pi", "/made/up/app")]));
  writeFileSync(join(home, "big"), lines([{ kind: "session" }, ...Array.from({ length: 410 }, () => row("user", "2001-01-02"))]));
  writeFileSync(join(home, "small"), lines([{ kind: "session" }, row("user", "2001-01-02")]));
  const got: { id: string; from: number; to: number; rows: number }[][] = batches();
  expect(got.flat().filter((s) => s.id === "big").map(({ from, to, rows }) => [from, to, rows]).sort((a, b) => a[0] - b[0])).toEqual([[0, 199, 200], [200, 399, 200], [400, 409, 10]]);
  for (const batch of got) expect(new Set(batch.map((s) => s.id)).size).toBe(batch.length);
});

const call = (cwd: string, input: string) => ({ kind: "message", role: "assistant", cwd, content: [{ type: "text", text: "made-up words" }, { type: "tool_call", name: "Bash", input }] });
const answer = (cwd: string, content: string) => ({ kind: "message", role: "user", cwd, content: [{ type: "tool_result", content }] });

test.each<[string, (dir: string) => unknown[], { seen: number; held: number }]>([
  ["names only", (dir) => [call(dir, ""), answer(dir, ""), call("/made/up/elsewhere", "made-up input")], { seen: 2, held: 0 }],
  ["a tool input", (dir) => [call(dir, "made-up input"), answer(dir, "")], { seen: 2, held: 1 }],
  ["a tool output", (dir) => [call(dir, ""), answer(dir, "made-up output")], { seen: 2, held: 1 }],
  ["no tool message of the run folder", () => [call("/made/up/elsewhere", "made-up input")], { seen: 0, held: 0 }],
])("the Atuin check of the skill counts, for %s", (_, rows, counts) => {
  const dir = realpathSync(home);
  writeFileSync(join(home, "me"), lines([{ kind: "session" }, ...rows(dir)]));
  expect(shell(block("CLAUDE_CODE_SESSION_ID"), { CLAUDE_CODE_SESSION_ID: "me" })).toEqual(counts);
});
