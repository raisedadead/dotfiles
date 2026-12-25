import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SCRIPT = resolve(import.meta.dir, "../../dot_claude/modify_settings.json");
const LISTS = ["environment", "allow", "soft_deny", "hard_deny"];
const forEachList = (rules: (list: string) => string[]): Record<string, string[]> => Object.fromEntries(LISTS.map(list => [list, rules(list)]));
const NOT_LISTS = [null, "text", 7, { rule: "text" }];
const NOT_OBJECTS = [null, "text", 7, ["rule"]];

let src: string;

beforeEach(() => {
  src = mkdtempSync(join(tmpdir(), "modify-settings-"));
  mkdirSync(join(src, "dot_claude"));
});

afterEach(() => rmSync(src, { recursive: true, force: true }));

type Settings = { n?: number; permissions?: { deny: string[] }; autoMode?: Record<string, string[]> };

const manage = (settings: Settings): void => writeFileSync(join(src, "dot_claude/.settings.managed.json"), JSON.stringify(settings));

const modify = (input: string): string => {
  const run = Bun.spawnSync(["bash", SCRIPT], {
    stdin: new TextEncoder().encode(input),
    env: { PATH: process.env.PATH ?? "", HOME: src, CHEZMOI_SOURCE_DIR: src },
  });

  expect(run.exitCode).toBe(0);

  return run.stdout.toString();
};

test("an operator rule in each list survives two applies, once", () => {
  manage({ autoMode: forEachList(list => ["$defaults", `[rig] ${list}`]) });
  const live = JSON.stringify({ autoMode: forEachList(list => ["$defaults", `operator ${list}`, `operator ${list}`]) });

  const once = modify(live);
  const twice = modify(once);

  expect(JSON.parse(twice).autoMode).toEqual(forEachList(list => ["$defaults", `[rig] ${list}`, `operator ${list}`]));
  expect(twice).toBe(once);
});

test("managed rules come first, then the live rules in their order", () => {
  manage({ autoMode: { soft_deny: ["$defaults", "[rig] managed"] } });

  const out = JSON.parse(modify(JSON.stringify({ autoMode: { soft_deny: ["zulu", "[rig] managed", "alpha", "$defaults"] } })));

  expect(out.autoMode).toEqual({ soft_deny: ["$defaults", "[rig] managed", "zulu", "alpha"] });
});

test("a retired or reworded managed rule leaves each live list", () => {
  manage({ autoMode: forEachList(list => ["$defaults", `[rig] old ${list}`, `[rig] wide ${list}`]) });
  const applied = modify("{}");
  manage({ autoMode: forEachList(list => ["$defaults", `[rig] narrow ${list}`]) });

  expect(JSON.parse(modify(applied)).autoMode).toEqual(forEachList(list => ["$defaults", `[rig] narrow ${list}`]));
});

test("a list that the managed file removes keeps only the other live rules", () => {
  manage({ autoMode: { environment: ["$defaults"] } });

  const out = JSON.parse(modify(JSON.stringify({ autoMode: { allow: ["$defaults", "[rig] retired", "operator"] } })));

  expect(out.autoMode).toEqual({ environment: ["$defaults"], allow: ["$defaults", "operator"] });
});

test("a list with only retired rules is dropped, not left empty", () => {
  manage({ n: 2 });

  const out = JSON.parse(modify(JSON.stringify({ autoMode: forEachList(list => [`[rig] retired ${list}`]) })));

  expect(out.autoMode).toEqual({});
});

test.each(NOT_LISTS)("a live list of %p gives way to the managed list", value => {
  manage({ autoMode: { soft_deny: ["$defaults", "[rig] managed"] } });

  const out = JSON.parse(modify(JSON.stringify({ autoMode: { soft_deny: value, hard_deny: value } })));

  expect(out.autoMode).toEqual({ soft_deny: ["$defaults", "[rig] managed"] });
});

test.each(NOT_OBJECTS)("a live autoMode of %p gets the managed rules and keeps the other settings", value => {
  manage({ autoMode: { soft_deny: ["$defaults"] } });

  const out = JSON.parse(modify(JSON.stringify({ n: 1, autoMode: value })));

  expect(out).toEqual({ n: 1, autoMode: { soft_deny: ["$defaults"] } });
});

test.each(NOT_OBJECTS)("a live autoMode of %p with no managed rules does not fail", value => {
  manage({ n: 2 });

  expect(JSON.parse(modify(JSON.stringify({ m: 1, autoMode: value })))).toEqual({ m: 1, n: 2, autoMode: value });
});

test("a live file with no autoMode gets the managed rules", () => {
  manage({ autoMode: { allow: ["$defaults", "[rig] managed"] } });

  expect(JSON.parse(modify(JSON.stringify({ n: 1 })))).toEqual({ n: 1, autoMode: { allow: ["$defaults", "[rig] managed"] } });
});

test("a managed file with no autoMode keeps the live rules", () => {
  manage({ n: 2 });
  const autoMode = { soft_deny: ["$defaults", "operator"], classifyAllShell: true };

  expect(JSON.parse(modify(JSON.stringify({ autoMode })))).toEqual({ n: 2, autoMode });
});

test("an array outside the autoMode lists is still replaced", () => {
  manage({ permissions: { deny: ["managed"] }, autoMode: { allow: ["$defaults"] } });

  const out = JSON.parse(modify(JSON.stringify({ permissions: { deny: ["live"] } })));

  expect(out.permissions).toEqual({ deny: ["managed"] });
});

test("each managed rule carries the marker that lets an apply retire it", () => {
  const { autoMode } = JSON.parse(readFileSync(join(SCRIPT, "../.settings.managed.json"), "utf8"));

  for (const rules of Object.values<string[]>(autoMode)) {
    expect(rules[0]).toBe("$defaults");
    expect(rules.slice(1).filter(rule => !rule.startsWith("[rig] "))).toEqual([]);
  }
});
