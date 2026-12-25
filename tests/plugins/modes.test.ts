import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { CLAUDE_LOG, calls, cleanup, type Fixture, fixture, green, installs, MINE, marketplace, run, SCRIPT, section, stub, version } from "./harness";

setDefaultTimeout(120_000);

let fx: Fixture;

beforeEach(() => {
  fx = fixture();
});

afterEach(() => {
  cleanup(fx);
});

const USAGE_HEAD = `${basename(SCRIPT).replace(/^executable_/, "")} [all|mine|report|check|pin|drop]\n`;
const MODES = ["all", "mine", "report", "check", "pin", "drop"];

const EMPTY_RUN = [
  "UPDATE",
  "FORCE",
  "  forced 0 reinstall(s), 0 rolled back, 0 left uninstalled",
  "REPORT",
  "",
].join("\n");

const NOT_GREEN = (refused: string, sha: string) =>
  `REFUSING ${refused}: CI on ${sha} is not green yet; every run must succeed. See: gh run list --repo raisedadead/claude-code-plugins --commit ${sha}\n`;
const WHOLE = "the whole mine run (no update or report)";
const PART = `the ${MINE} update (${MINE} plugins skipped, others still updated)`;
const SKIPPED = `The ${MINE} plugins were skipped because their CI is not green.\n`;

test.each(["-h", "--help", "help"])("%s prints the usage and exits 0", (flag) => {
  const r = run(fx, flag);
  expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
  expect(r.out).toStartWith(USAGE_HEAD);
  for (const mode of MODES) expect(r.out).toMatch(new RegExp(`^  ${mode}\\b`, "m"));
  expect(calls(fx)).toEqual([]);
});

test.each([["nope"], ["review", "m"], ["check"], ["check", "--out"], ["check", "x/y", "x/z", "--out", "o"], ["check", "--out", "o", "--other", "x"], ["pin"], ["pin", "w", "--out", "o"], ["drop"]])("%p prints the usage and exits 2", (...args) => {
  const r = run(fx, ...args.filter((arg) => typeof arg === "string"));
  expect({ code: r.code, err: r.err }).toEqual({ code: 2, err: "" });
  expect(r.out).toStartWith(USAGE_HEAD);
  expect(calls(fx)).toEqual([]);
});

test.each([[[]], [[""]]])("no mode (%p) runs all: CI check, update, force, report", (args) => {
  green(fx);
  const r = run(fx, ...args);
  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(r.out).toBe(EMPTY_RUN);
  expect(calls(fx)).toEqual([`${fx.home}|plugin marketplace update ${MINE}`]);
});

test("mine refuses the whole run on red CI and prints nothing on stdout", () => {
  const sha = green(fx, "false");
  const r = run(fx, "mine");
  expect(r).toEqual({ code: 1, out: "", err: NOT_GREEN(WHOLE, sha) });
});

test("all on red CI names the skip twice on stderr and exits 1 after the full run", () => {
  const sha = green(fx, "false");
  const r = run(fx, "all");
  expect(r.code).toBe(1);
  expect(r.out).toBe(EMPTY_RUN);
  expect(r.err).toBe(NOT_GREEN(PART, sha) + SKIPPED);
});

test("a missing marketplace clone refuses with the clone path", () => {
  const r = run(fx, "mine");
  const clone = join(fx.plugins, "marketplaces", MINE);
  expect(r).toEqual({ code: 1, out: "", err: `REFUSING ${WHOLE}: no ${MINE} marketplace clone at ${clone} to check against CI\n` });
});

test("a gh failure is quoted in the refusal", () => {
  const sha = green(fx);
  stub(fx, "gh", 'echo "gh: not logged in" >&2; exit 4');
  const r = run(fx, "all");
  expect(r.code).toBe(1);
  expect(r.err).toBe(`REFUSING ${PART}: the CI check for ${sha} could not run: gh: not logged in\n${SKIPPED}`);
});

test("gh output other than true is not green", () => {
  const sha = green(fx);
  stub(fx, "gh", 'echo "true"; echo "warning: something" >&2');
  const r = run(fx, "mine");
  expect(r).toEqual({ code: 1, out: "", err: NOT_GREEN(WHOLE, sha) });
});

test("a failed fetch of the raisedadead-plugins marketplace warns on stderr and goes on", () => {
  green(fx);
  stub(fx, "claude", `${CLAUDE_LOG}\n[[ "$*" == "plugin marketplace update ${MINE}" ]] && exit 1\nexit 0`);
  const r = run(fx, "all");
  expect(r.code).toBe(0);
  expect(r.err).toBe(`  WARN marketplace update failed: ${MINE}\n`);
  expect(r.out).toBe(EMPTY_RUN);
});

test("mine with no raisedadead-plugins install warns that none comes from it", () => {
  green(fx);
  const r = run(fx, "mine");
  expect(r.code).toBe(0);
  expect(section(r.out, "UPDATE", "FORCE")).toBe(`UPDATE\n  WARN no installed plugin comes from ${MINE}\n`);
});

test("mine updates only raisedadead-plugins plugins and deletes no cached version", () => {
  green(fx);
  const mine = version(fx, MINE, "own", "1.0.0");
  const other = version(fx, "m", "other", "2.0.0");
  version(fx, "m", "other", "1.0.0");
  marketplace(fx, MINE, [{ name: "own", source: { sha: "a".repeat(40) } }]);
  installs(fx, {
    [`own@${MINE}`]: [{ installPath: mine, version: "1.0.0", gitCommitSha: "a".repeat(40) }],
    "other@m": [{ installPath: other, version: "2.0.0" }],
  });

  const r = run(fx, "mine");

  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(section(r.out, "UPDATE", "REPORT")).toBe(
    ["UPDATE", `  marketplace: ${MINE}`, `  plugin: own@${MINE} (was 1.0.0)`, "FORCE", "  forced 0 reinstall(s), 0 rolled back, 0 left uninstalled", ""].join("\n"),
  );
  expect(existsSync(join(fx.cache, "m", "other", "1.0.0"))).toBe(true);
  expect(calls(fx)).toEqual([`${fx.home}|plugin marketplace update ${MINE}`, `${fx.home}|plugin update own@${MINE} --scope user`]);
});
